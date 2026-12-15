import "server-only";
import { Prisma } from "@prisma/client";
import { prisma, getTenantDb } from "@/lib/prisma";
import { CHANNEL_TR, toYearMonth } from "@/lib/format";
import { isApprovalSatisfied, type ApprovalSlot } from "@/lib/expense-approval-rule";
import {
  pushFinanceEventToOkul,
  serializeCashbookEntry,
  serializeExpenseRequest,
} from "@/server/okul-webhook";

/** RequestChannel → CashbookChannel */
export function toCashbookChannel(
  channel: string,
): "BANK" | "CHECK" | "CREDIT_CARD" | "CASH" | "PROMISSORY" {
  if (channel === "CREDIT_CARD") return "CREDIT_CARD";
  if (channel === "CHECK") return "CHECK";
  if (channel === "PROMISSORY") return "PROMISSORY";
  if (channel === "BANK" || channel === "TRANSFER") return "BANK";
  return "CASH";
}

/** Talepten kasaya yazılan gider notu. */
export function composeCashbookNotes(req: { notes: string | null; requesterName: string }) {
  return (
    [req.notes?.trim() || null, req.requesterName ? `Talep eden: ${req.requesterName}` : null]
      .filter(Boolean)
      .join(" · ") || null
  );
}

export async function applyExpenseRequestApproval(input: {
  tenantId: string;
  requestId: string;
  as: ApprovalSlot;
  actorId: string;
  actorName?: string | null;
  approvedAt?: Date;
}) {
  const db = getTenantDb(input.tenantId);
  const req = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (!req) return { ok: false as const, error: "Talep bulunamadı.", status: 404 };
  if (req.status !== "PENDING") {
    return { ok: false as const, error: "Talep onay bekleyen durumda değil.", status: 409 };
  }

  const now = input.approvedAt ?? new Date();
  const actorName = input.actorName?.trim() || null;

  // 1) Rolün kendi onay alanını doldur (aynı rol ikinci kez onaylayamaz).
  const slotWrite =
    input.as === "founder"
      ? await db.expenseRequest.updateMany({
          where: { id: input.requestId, status: "PENDING", founderApprovedAt: null },
          data: {
            founderApprovedAt: now,
            founderApprovedBy: input.actorId,
            founderApprovedByName: actorName,
          },
        })
      : await db.expenseRequest.updateMany({
          where: { id: input.requestId, status: "PENDING", principalApprovedAt: null },
          data: {
            principalApprovedAt: now,
            principalApprovedBy: input.actorId,
            principalApprovedByName: actorName,
          },
        });

  if (slotWrite.count === 0) {
    const roleTr = input.as === "founder" ? "Kurucu" : "Müdür";
    return {
      ok: false as const,
      error: `${roleTr} onayı bu talep için zaten verilmiş.`,
      status: 409,
    };
  }

  // 2) Kural sağlanıyorsa talebi onayla (5.000 ₺ üzeri: kurucu + müdür, altı: biri yeterli).
  const afterSlot = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (afterSlot && afterSlot.status === "PENDING" && isApprovalSatisfied(afterSlot)) {
    await db.expenseRequest.updateMany({
      where: { id: input.requestId, status: "PENDING" },
      data: { status: "APPROVED" },
    });
  }

  const updated = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (updated) {
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      input.tenantId,
      serializeExpenseRequest(updated),
    );
  }
  return { ok: true as const, request: updated };
}

export async function applyExpenseRequestRejection(input: {
  tenantId: string;
  requestId: string;
  actorId: string;
  actorName?: string | null;
  reason?: string | null;
  rejectedAt?: Date;
}) {
  const db = getTenantDb(input.tenantId);
  const req = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (!req) return { ok: false as const, error: "Talep bulunamadı.", status: 404 };
  if (req.status !== "PENDING") {
    return { ok: false as const, error: "Talep onay bekleyen durumda değil.", status: 409 };
  }

  await db.expenseRequest.updateMany({
    where: { id: input.requestId, status: "PENDING" },
    data: {
      status: "REJECTED",
      rejectedAt: input.rejectedAt ?? new Date(),
      rejectedById: input.actorId,
      rejectedByName: input.actorName?.trim() || null,
      rejectReason: input.reason?.trim() || null,
    },
  });

  const updated = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (updated) {
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      input.tenantId,
      serializeExpenseRequest(updated),
    );
  }
  return { ok: true as const, request: updated };
}

/**
 * Kurucu / müdür onaydan önce talebin başlığını ve açıklamasını düzeltir (okul paneli).
 *
 * Yalnızca onay bekleyen talepte çalışır. Çift onaylı talepte diğer rol zaten onay vermişse
 * ve içerik değişiyorsa o onay sıfırlanır: onaylayan her zaman talebin son halini onaylamış olur.
 */
export async function applyExpenseRequestTextEdit(input: {
  tenantId: string;
  requestId: string;
  title: string;
  notes: string;
  /** Okul panelindeki kopyanın updatedAt değeri; arada değişen kaydın üzerine yazmayı önler. */
  version?: string | null;
}) {
  const title = input.title.trim();
  const notes = input.notes.trim();
  if (title.length < 3) {
    return { ok: false as const, error: "Harcama kalemi en az 3 karakter olmalı.", status: 400 };
  }
  if (notes.length < 2) {
    return { ok: false as const, error: "Açıklama en az 2 karakter olmalı.", status: 400 };
  }

  const db = getTenantDb(input.tenantId);
  const req = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (!req) return { ok: false as const, error: "Talep bulunamadı.", status: 404 };
  if (req.status !== "PENDING") {
    return { ok: false as const, error: "Yalnızca onay bekleyen talep düzenlenebilir.", status: 409 };
  }
  if (input.version && new Date(input.version).getTime() !== req.updatedAt.getTime()) {
    return {
      ok: false as const,
      error: "Talep bu arada değişti. Sayfayı yenileyip güncel haliyle düzenleyin.",
      status: 409,
    };
  }

  const changed = req.title.trim() !== title || (req.notes?.trim() || "") !== notes;
  if (!changed) return { ok: true as const, request: req, resetApprovals: false };

  const resetApprovals = req.founderApprovedAt != null || req.principalApprovedAt != null;
  const written = await db.expenseRequest.updateMany({
    where: { id: req.id, status: "PENDING", updatedAt: req.updatedAt },
    data: {
      title,
      notes,
      ...(resetApprovals
        ? {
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
  if (written.count !== 1) {
    return {
      ok: false as const,
      error: "Talep bu arada değişti. Sayfayı yenileyip güncel haliyle düzenleyin.",
      status: 409,
    };
  }

  const updated = await db.expenseRequest.findFirst({ where: { id: req.id } });
  if (updated) {
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      input.tenantId,
      serializeExpenseRequest(updated),
    );
  }
  return { ok: true as const, request: updated, resetApprovals };
}

/**
 * Reddi geri alır: red bilgileri silinir, mevcut onaylar korunur. Onay kuralı zaten
 * sağlanıyorsa talep onaylı olur, değilse eksik onayı bekler.
 */
export async function restoreRejectedExpenseRequest(input: { tenantId: string; requestId: string }) {
  const db = getTenantDb(input.tenantId);
  const req = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (!req) return { ok: false as const, error: "Talep bulunamadı.", status: 404 };
  if (req.status !== "REJECTED") {
    return { ok: false as const, error: "Yalnızca reddedilmiş talep geri alınabilir.", status: 409 };
  }

  const restored = await db.expenseRequest.updateMany({
    where: { id: req.id, status: "REJECTED" },
    data: {
      status: isApprovalSatisfied(req) ? "APPROVED" : "PENDING",
      rejectedAt: null,
      rejectedById: null,
      rejectedByName: null,
      rejectReason: null,
    },
  });
  if (restored.count !== 1) {
    return { ok: false as const, error: "Talep bu arada değişti, sayfayı yenileyin.", status: 409 };
  }

  const updated = await db.expenseRequest.findFirst({ where: { id: req.id } });
  if (updated) {
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      input.tenantId,
      serializeExpenseRequest(updated),
    );
  }
  return { ok: true as const, request: updated };
}

/** Muhasebeci tutarı girip harcamayı tamamlar; aylık kasaya gider yazar. */
export async function completeExpenseRequest(input: {
  tenantId: string;
  requestId: string;
  actorId: string;
  amount: number;
  occurredAt: Date;
}) {
  const db = getTenantDb(input.tenantId);
  const req = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (!req) return { ok: false as const, error: "Talep bulunamadı.", status: 404 };
  if (req.status !== "APPROVED") {
    return { ok: false as const, error: "Yalnızca onaylanmış talepler tamamlanabilir.", status: 409 };
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false as const, error: "Geçerli bir tutar girin.", status: 400 };
  }

  const now = new Date();
  const yearMonth = toYearMonth(input.occurredAt);
  const amount = new Prisma.Decimal(input.amount.toFixed(2));

  await db.expenseRequest.updateMany({
    where: { id: input.requestId, status: "APPROVED" },
    data: {
      total: amount,
      status: "COMPLETED",
      completedAt: now,
      completedById: input.actorId,
    },
  });

  const cashbook = await db.cashbookEntry.create({
    data: {
      tenantId: input.tenantId,
      side: "EXPENSE",
      yearMonth,
      amount,
      occurredAt: input.occurredAt,
      channel: toCashbookChannel(req.channel),
      bankName: req.bankName?.trim() || null,
      expenseTitle: req.title,
      notes: composeCashbookNotes(req),
    },
  });

  const updated = await db.expenseRequest.findFirst({ where: { id: input.requestId } });
  if (updated) {
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      input.tenantId,
      serializeExpenseRequest(updated),
    );
  }
  await pushFinanceEventToOkul(
    "cashbook_entry.upserted",
    input.tenantId,
    serializeCashbookEntry(cashbook),
  );

  return { ok: true as const, request: updated, cashbook };
}

/** Full snapshot for okul backfill / reconcile. */
export async function exportFinanceSnapshot(tenantId: string) {
  const db = getTenantDb(tenantId);
  const [requests, cashbook] = await Promise.all([
    db.expenseRequest.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
    db.cashbookEntry.findMany({ orderBy: { occurredAt: "desc" }, take: 1000 }),
  ]);
  return {
    tenantId,
    exportedAt: new Date().toISOString(),
    expenseRequests: requests.map(serializeExpenseRequest),
    cashbookEntries: cashbook.map(serializeCashbookEntry),
  };
}

export async function resolveDefaultTenantId(explicit?: string | null) {
  if (explicit?.trim()) return explicit.trim();
  if (process.env.SCHOOL_SYNC_TENANT_ID?.trim()) return process.env.SCHOOL_SYNC_TENANT_ID.trim();
  const first = await prisma.tenant.findFirst({ orderBy: { createdAt: "asc" } });
  return first?.id ?? null;
}
