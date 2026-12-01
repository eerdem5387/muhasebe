"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireOperations } from "@/lib/context";
import {
  cashbookExpenseSchema,
  cashbookExpenseUpdateSchema,
  cashbookChannelSchema,
  cashbookIncomeSchema,
} from "@/lib/validation";
import { toErrorMessage } from "@/lib/errors";
import { pushFinanceEventToOkul, serializeCashbookEntry } from "@/server/okul-webhook";
import { findIncomeItem } from "@/lib/income-items";
import type { ActionState } from "./types";

function revalidateMonth(yearMonth: string) {
  revalidatePath("/monthly");
  revalidatePath(`/monthly?month=${yearMonth}`);
}

function yearMonthFromDate(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export async function createCashbookIncomeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = cashbookIncomeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };
  const data = parsed.data;

  const payments = data.paymentsJson;
  const item = findIncomeItem(data.incomeItem);
  const channel = cashbookChannelSchema.safeParse(item?.channel ?? data.channel);
  if (!item || !channel.success) return { error: "Gelir kalemi seçin." };

  try {
    const ctx = await requireOperations();

    const months = new Set<string>();
    for (const pay of payments) {
      // Ay her zaman işlem tarihinden — geçmiş kayıtlar doğru aya düşer.
      const yearMonth = yearMonthFromDate(pay.occurredAt);
      months.add(yearMonth);
      const created = await ctx.db.cashbookEntry.create({
        data: {
          tenantId: ctx.tenantId,
          side: "INCOME",
          yearMonth,
          amount: new Prisma.Decimal(pay.amount),
          occurredAt: new Date(`${pay.occurredAt}T12:00:00`),
          channel: channel.data,
          bankName: item.bankName,
          checkInstallments:
            channel.data === "CHECK" ? Number(pay.checkInstallments) : null,
          incomeCategory: item.category,
          incomeItem: item.label,
          notes: data.notes || null,
        },
      });
      await pushFinanceEventToOkul(
        "cashbook_entry.upserted",
        ctx.tenantId,
        serializeCashbookEntry(created),
      );
    }
    for (const ym of months) revalidateMonth(ym);
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
  return {
    success:
      payments.length > 1
        ? `${payments.length} ödeme satırı kaydedildi.`
        : "Gelir kaydı eklendi.",
  };
}

export async function createCashbookExpenseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = cashbookExpenseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };
  const data = parsed.data;

  try {
    const ctx = await requireOperations();
    const yearMonth = yearMonthFromDate(data.occurredAt);
    const noteParts = [
      data.requesterName ? `Talep eden: ${data.requesterName.trim()}` : null,
      data.notes?.trim() || null,
    ].filter(Boolean);

    const created = await ctx.db.cashbookEntry.create({
      data: {
        tenantId: ctx.tenantId,
        side: "EXPENSE",
        yearMonth,
        amount: new Prisma.Decimal(data.amount),
        occurredAt: new Date(`${data.occurredAt}T12:00:00`),
        channel: data.channel,
        bankName: data.bankName?.trim() || null,
        checkInstallments:
          data.channel === "CHECK" ? Number(data.checkInstallments) : null,
        expenseTitle: data.expenseTitle,
        payeeIdentityNo: data.payeeIdentityNo?.trim() || null,
        invoiceNo: data.invoiceNo?.trim() || null,
        notes: noteParts.length ? noteParts.join(" · ") : null,
      },
    });
    await pushFinanceEventToOkul(
      "cashbook_entry.upserted",
      ctx.tenantId,
      serializeCashbookEntry(created),
    );
    revalidateMonth(yearMonth);
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
  return { success: "Gider kaydı eklendi." };
}

export async function updateCashbookExpenseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = cashbookExpenseUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };
  const data = parsed.data;
  if (data.id.includes(":")) return { error: "Bu kayıt düzenlenemez." };

  try {
    const ctx = await requireOperations();
    const existing = await ctx.db.cashbookEntry.findFirst({
      where: { id: data.id, side: "EXPENSE" },
      select: { id: true, yearMonth: true },
    });
    if (!existing) return { error: "Gider kaydı bulunamadı." };

    const yearMonth = yearMonthFromDate(data.occurredAt);
    const noteParts = [
      data.requesterName ? `Talep eden: ${data.requesterName.trim()}` : null,
      data.notes?.trim() || null,
    ].filter(Boolean);

    const updated = await ctx.db.cashbookEntry.update({
      where: { id: existing.id },
      data: {
        yearMonth,
        amount: new Prisma.Decimal(data.amount),
        occurredAt: new Date(`${data.occurredAt}T12:00:00`),
        channel: data.channel,
        bankName: data.bankName?.trim() || null,
        checkInstallments:
          data.channel === "CHECK" ? Number(data.checkInstallments) : null,
        expenseTitle: data.expenseTitle,
        payeeIdentityNo: data.payeeIdentityNo?.trim() || null,
        invoiceNo: data.invoiceNo?.trim() || null,
        notes: noteParts.length ? noteParts.join(" · ") : null,
      },
    });

    await pushFinanceEventToOkul(
      "cashbook_entry.upserted",
      ctx.tenantId,
      serializeCashbookEntry(updated),
    );
    revalidateMonth(existing.yearMonth);
    if (yearMonth !== existing.yearMonth) revalidateMonth(yearMonth);
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
  return { success: "Gider kaydı güncellendi." };
}

export async function deleteCashbookEntryAction(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "").trim();
  const yearMonth = String(formData.get("yearMonth") ?? "").trim();
  if (!id || id.includes(":")) return; // plan:… gibi sanal satırlar silinmez

  const ctx = await requireOperations();
  const deleted = await ctx.db.cashbookEntry.deleteMany({ where: { id } });
  if (deleted.count === 0) return;

  await pushFinanceEventToOkul("cashbook_entry.deleted", ctx.tenantId, { id });
  revalidatePath("/monthly");
  if (yearMonth) revalidateMonth(yearMonth);
}
