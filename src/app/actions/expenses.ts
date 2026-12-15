"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import {
  requireAuth,
  requireOperations,
  requireSettings,
  canApproveAsPrincipal,
  canRejectExpenseRequest,
} from "@/lib/context";
import {
  completeExpenseRequestSchema,
  expenseRequestSchema,
  expenseRequestUpdateSchema,
  expenseSchema,
} from "@/lib/validation";
import { ForbiddenError, toErrorMessage } from "@/lib/errors";
import { requireUpload } from "@/server/uploads";
import {
  applyExpenseRequestApproval,
  applyExpenseRequestRejection,
  completeExpenseRequest,
  restoreRejectedExpenseRequest,
} from "@/server/expense-request-approval";
import { editExpenseRequest } from "@/server/expense-request-edit";
import {
  pushFinanceEventToOkul,
  serializeExpenseRequest,
} from "@/server/okul-webhook";
import type { ActionState } from "./types";

export async function createExpenseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = expenseSchema.safeParse({
    categoryId: formData.get("categoryId"),
    amount: formData.get("amount"),
    spentAt: formData.get("spentAt"),
    channel: formData.get("channel") ?? "",
    notes: formData.get("notes") ?? "",
    requestId: formData.get("requestId") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };

  try {
    const ctx = await requireOperations();
    const category = await ctx.db.ledgerCategory.findFirst({
      where: { id: parsed.data.categoryId, type: "EXPENSE" },
    });
    if (!category) return { error: "Gider kalemi bulunamadı." };

    if (parsed.data.requestId) {
      const req = await ctx.db.expenseRequest.findFirst({ where: { id: parsed.data.requestId } });
      if (!req || (req.status !== "APPROVED" && req.status !== "COMPLETED")) {
        return { error: "Yalnızca onaylanmış talepler için gider kaydı açılabilir." };
      }
    }

    const upload = await requireUpload(formData);
    const channel = parsed.data.channel;
    const requestChannel =
      channel === "BANK" ||
      channel === "CHECK" ||
      channel === "CREDIT_CARD" ||
      channel === "CASH" ||
      channel === "PROMISSORY"
        ? channel
        : null;

    await ctx.db.expense.create({
      data: {
        tenantId: ctx.tenantId,
        categoryId: category.id,
        requestId: parsed.data.requestId || null,
        amount: new Prisma.Decimal(parsed.data.amount),
        spentAt: new Date(`${parsed.data.spentAt}T12:00:00`),
        channel: requestChannel,
        notes: parsed.data.notes || null,
        attachments: {
          create: {
            tenantId: ctx.tenantId,
            kind: "RECEIPT",
            filename: upload.filename,
            mimeType: upload.mimeType,
            bytes: upload.bytes,
          },
        },
      },
    });
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
  revalidatePath("/expenses");
  return { success: "Gider kaydedildi." };
}

export async function createExpenseRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = expenseRequestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };
  try {
    const ctx = await requireOperations();
    const created = await ctx.db.expenseRequest.create({
      data: {
        tenantId: ctx.tenantId,
        title: parsed.data.title,
        expenseItem: parsed.data.expenseItem,
        total: parsed.data.total ? new Prisma.Decimal(parsed.data.total) : null,
        requesterName: parsed.data.requesterName,
        channel: parsed.data.channel,
        bankName: parsed.data.bankName?.trim() || null,
        notes: parsed.data.notes || null,
        createdById: ctx.userId,
      },
    });
    await pushFinanceEventToOkul(
      "expense_request.upserted",
      ctx.tenantId,
      serializeExpenseRequest(created),
    );
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
  revalidatePath("/requests");
  revalidatePath("/", "layout");
  return { success: "Talep gönderildi. Kurucu onayı (okul paneli) bekleniyor." };
}

/** Yanlış girilen talep içeriğini düzeltir (okul paneline de bildirir). */
export async function updateExpenseRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = expenseRequestUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };
  const data = parsed.data;
  const usesBank = data.channel !== "CASH" && data.channel !== "PROMISSORY";

  let resetApprovals = false;
  try {
    const ctx = await requireOperations();
    const result = await editExpenseRequest({
      tenantId: ctx.tenantId,
      requestId: data.id,
      version: data.version,
      title: data.title,
      expenseItem: data.expenseItem,
      requesterName: data.requesterName,
      channel: data.channel,
      bankName: usesBank ? data.bankName.trim() || null : null,
      notes: data.notes,
      total: data.total,
    });
    resetApprovals = result.resetApprovals;
  } catch (err) {
    // Sürüm çakışmasında liste de güncel hale gelsin.
    revalidatePath("/requests");
    return { error: toErrorMessage(err) };
  }
  revalidatePath("/requests");
  revalidatePath("/monthly");
  revalidatePath("/", "layout");
  return {
    success: resetApprovals
      ? "Talep güncellendi. İçerik değiştiği için yeniden onay bekleniyor."
      : "Talep güncellendi.",
  };
}

export async function completeExpenseRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = completeExpenseRequestSchema.safeParse({
    id: formData.get("id"),
    amount: formData.get("amount"),
    occurredAt: formData.get("occurredAt"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz veri." };

  try {
    const ctx = await requireOperations();
    const result = await completeExpenseRequest({
      tenantId: ctx.tenantId,
      requestId: parsed.data.id,
      actorId: ctx.userId,
      amount: Number(parsed.data.amount),
      occurredAt: new Date(`${parsed.data.occurredAt}T12:00:00`),
    });
    if (!result.ok) return { error: result.error };
  } catch (err) {
    return { error: toErrorMessage(err) };
  }
  revalidatePath("/requests");
  revalidatePath("/monthly");
  revalidatePath("/", "layout");
  return { success: "Harcama tutarı kaydedildi ve talep tamamlandı." };
}

/** Müdür kaydı (opsiyonel; kurucu onayı asıl karardır). */
export async function approveRequestAction(formData: FormData): Promise<void> {
  const ctx = await requireAuth();
  const id = String(formData.get("id") ?? "");
  const as = String(formData.get("as") ?? "");
  if (as !== "principal") return;
  if (!canApproveAsPrincipal(ctx.role, ctx.isSuperAdmin)) throw new ForbiddenError();

  const result = await applyExpenseRequestApproval({
    tenantId: ctx.tenantId,
    requestId: id,
    as: "principal",
    actorId: ctx.userId,
    actorName: ctx.name,
  });
  if (!result.ok) return;
  revalidatePath("/requests");
}

export async function rejectRequestAction(formData: FormData): Promise<void> {
  const ctx = await requireAuth();
  const id = String(formData.get("id") ?? "");
  if (!canRejectExpenseRequest(ctx.role, ctx.isSuperAdmin)) {
    throw new ForbiddenError("Talebi yalnızca kurucu, müdür veya yönetici reddedebilir.");
  }
  await applyExpenseRequestRejection({
    tenantId: ctx.tenantId,
    requestId: id,
    actorId: ctx.userId,
    actorName: ctx.name,
    reason: String(formData.get("reason") ?? "") || null,
  });
  revalidatePath("/requests");
  revalidatePath("/", "layout");
}

/**
 * Yanlış oluşturulan talebi siler (okul paneline de bildirir).
 * Muhasebe yalnızca hiç onay almamış talebi silebilir; yönetici her talebi silebilir.
 * Hata mesajı döner, başarıda null.
 */
export async function deleteExpenseRequestAction(formData: FormData): Promise<string | null> {
  try {
    const ctx = await requireOperations();
    const id = String(formData.get("id") ?? "");
    if (!id) return "Talep bulunamadı.";
    const isAdmin = ctx.isSuperAdmin || ctx.role === "ADMIN";

    // Koşul silme sorgusunun içinde: kontrol ile silme arasında onay gelirse silinmez.
    const deleted = await ctx.db.expenseRequest.deleteMany({
      where: isAdmin
        ? { id }
        : {
            id,
            status: { in: ["PENDING", "REJECTED"] },
            founderApprovedAt: null,
            principalApprovedAt: null,
          },
    });
    revalidatePath("/requests");
    revalidatePath("/", "layout");
    if (deleted.count === 0) {
      const exists = await ctx.db.expenseRequest.count({ where: { id } });
      return exists
        ? "Onay almış bir talep silinemez. Gerekiyorsa yöneticiye başvurun."
        : "Talep bulunamadı.";
    }
    await pushFinanceEventToOkul("expense_request.deleted", ctx.tenantId, { id });
    return null;
  } catch (err) {
    return toErrorMessage(err);
  }
}

/** Yönetici: reddedilmiş talebi onay durumuyla birlikte geri açar (okul paneline de bildirir). */
export async function restoreRejectedRequestAction(formData: FormData): Promise<string | null> {
  try {
    const ctx = await requireSettings();
    const result = await restoreRejectedExpenseRequest({
      tenantId: ctx.tenantId,
      requestId: String(formData.get("id") ?? ""),
    });
    revalidatePath("/requests");
    revalidatePath("/", "layout");
    return result.ok ? null : result.error;
  } catch (err) {
    return toErrorMessage(err);
  }
}
