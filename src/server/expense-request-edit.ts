import "server-only";
import { Prisma } from "@prisma/client";
import { getTenantDb } from "@/lib/prisma";
import { ValidationError } from "@/lib/errors";
import { composeCashbookNotes, toCashbookChannel } from "@/server/expense-request-approval";
import {
  pushFinanceEventToOkul,
  serializeCashbookEntry,
  serializeExpenseRequest,
} from "@/server/okul-webhook";

const CONFLICT =
  "Talep siz düzenlerken değişti. Pencereyi kapatıp güncel haliyle yeniden düzenleyin.";

/** Kasa kaydı tamamlamanın hemen ardından yazılır; eşleştirme bu aralıkla sınırlıdır. */
const CASHBOOK_MATCH_BEFORE_MS = 5_000;
const CASHBOOK_MATCH_AFTER_MS = 60_000;

/**
 * Talebin içeriğini günceller.
 *
 * - Onay almış (henüz tamamlanmamış) talepte herhangi bir alan değişirse onaylar
 *   sıfırlanır; onaylayan her zaman talebin son halini onaylamış olur.
 * - Tamamlanmış talepte kasaya yazılan gider de birlikte güncellenir.
 * - Reddedilmiş talebin durumu değişmez.
 */
export async function editExpenseRequest(input: {
  tenantId: string;
  requestId: string;
  /** Form açıldığındaki updatedAt; arada değişen kaydın üzerine yazmayı önler. */
  version: string;
  title: string;
  expenseItem: string;
  requesterName: string;
  channel: "BANK" | "CHECK" | "CREDIT_CARD" | "CASH" | "PROMISSORY";
  bankName: string | null;
  notes: string;
  total: string | null;
}) {
  const db = getTenantDb(input.tenantId);

  const result = await db.$transaction(async (tx) => {
    const req = await tx.expenseRequest.findFirst({ where: { id: input.requestId } });
    if (!req) throw new ValidationError("Talep bulunamadı.");
    if (req.updatedAt.toISOString() !== input.version) throw new ValidationError(CONFLICT);

    const total = input.total == null ? null : new Prisma.Decimal(input.total);
    const completed = req.status === "COMPLETED";
    if (completed && total == null) {
      throw new ValidationError("Tamamlanmış talepte tutar boş bırakılamaz.");
    }

    const amountChanged =
      req.total == null || total == null ? req.total !== total : !req.total.equals(total);
    const oldChannel = toCashbookChannel(req.channel);
    const oldBank = req.bankName?.trim() || null;
    const contentChanged =
      amountChanged ||
      req.title.trim() !== input.title ||
      (req.expenseItem ?? "") !== input.expenseItem ||
      req.requesterName.trim() !== input.requesterName ||
      oldChannel !== input.channel ||
      oldBank !== input.bankName ||
      (req.notes?.trim() || "") !== input.notes;
    const resetApprovals =
      contentChanged &&
      (req.status === "PENDING" || req.status === "APPROVED") &&
      (req.founderApprovedAt != null || req.principalApprovedAt != null);

    const written = await tx.expenseRequest.updateMany({
      where: { id: req.id, status: req.status, updatedAt: req.updatedAt },
      data: {
        title: input.title,
        expenseItem: input.expenseItem,
        requesterName: input.requesterName,
        channel: input.channel,
        bankName: input.bankName,
        notes: input.notes,
        total,
        ...(resetApprovals
          ? {
              status: "PENDING" as const,
              founderApprovedAt: null,
              founderApprovedBy: null,
              founderApprovedByName: null,
              principalApprovedAt: null,
              principalApprovedBy: null,
              principalApprovedByName: null,
            }
          : {}),
      },
    });
    if (written.count !== 1) throw new ValidationError(CONFLICT);

    let cashbook = null;
    if (completed && req.completedAt && req.total && total) {
      const doneAt = req.completedAt.getTime();
      const matches = await tx.cashbookEntry.findMany({
        where: {
          side: "EXPENSE",
          expenseTitle: req.title,
          amount: req.total,
          channel: oldChannel,
          bankName: oldBank,
          createdAt: {
            gte: new Date(doneAt - CASHBOOK_MATCH_BEFORE_MS),
            lte: new Date(doneAt + CASHBOOK_MATCH_AFTER_MS),
          },
        },
      });
      const entry = matches.length === 1 ? matches[0] : null;

      if (entry) {
        const notesUntouched = entry.notes === composeCashbookNotes(req);
        const updated = await tx.cashbookEntry.updateMany({
          where: { id: entry.id, updatedAt: entry.updatedAt },
          data: {
            expenseTitle: input.title,
            amount: total,
            channel: input.channel,
            bankName: input.bankName,
            checkInstallments: input.channel === "CHECK" ? entry.checkInstallments : null,
            // Aylık tablodan elle değiştirilmiş notun üzerine yazma.
            ...(notesUntouched ? { notes: composeCashbookNotes(input) } : {}),
          },
        });
        if (updated.count !== 1) throw new ValidationError(CONFLICT);
        cashbook = await tx.cashbookEntry.findFirst({ where: { id: entry.id } });
      } else if (amountChanged || oldChannel !== input.channel || oldBank !== input.bankName) {
        throw new ValidationError(
          "Bu talebin kasa kaydı kesin olarak bulunamadı (değiştirilmiş veya silinmiş olabilir). Tutar ve kanalı aylık tablodan düzeltin; burada yalnızca metin alanlarını değiştirebilirsiniz.",
        );
      }
    }

    const request = await tx.expenseRequest.findFirst({ where: { id: req.id } });
    return { request, cashbook, resetApprovals };
  });

  if (result.request) {
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      input.tenantId,
      serializeExpenseRequest(result.request),
    );
  }
  if (result.cashbook) {
    await pushFinanceEventToOkul(
      "cashbook_entry.upserted",
      input.tenantId,
      serializeCashbookEntry(result.cashbook),
    );
  }
  return result;
}
