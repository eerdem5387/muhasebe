import { z } from "zod";
import { toMoneyCanonical } from "@/lib/money";
import { findIncomeItem, openChannelsFor } from "@/lib/income-items";

const opt = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => (v == null ? "" : String(v).trim()));
/** Tutar: 19350,50 / 19350.50 / 19.350,50 → "19350.50" */
const decimalString = z
  .string()
  .trim()
  .refine((v) => toMoneyCanonical(v) != null, {
    message: "Geçerli bir tutar girin (örn. 19350,50).",
  })
  .transform((v) => toMoneyCanonical(v)!);

export const loginSchema = z.object({
  email: z.string().trim().email("Geçerli bir e-posta girin."),
  password: z.string().min(1, "Şifre gerekli."),
});

export const schoolAdminSchema = z.object({
  schoolName: z.string().trim().min(2, "Okul / şirket adı gerekli."),
  name: z.string().trim().min(2, "Yönetici adı gerekli."),
  email: z.string().trim().email("Geçerli bir e-posta girin."),
  password: z.string().min(6, "Şifre en az 6 karakter olmalı."),
});

export const userSchema = z.object({
  name: z.string().trim().min(2, "Ad soyad gerekli."),
  email: z.string().trim().email("Geçerli bir e-posta girin."),
  password: z.string().min(6, "Şifre en az 6 karakter olmalı."),
  role: z.enum(["ADMIN", "ACCOUNTANT", "PRINCIPAL", "FOUNDER"]),
});

export const categorySchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  name: z.string().trim().min(2, "Kalem adı gerekli."),
});

export const cardBankSchema = z.object({
  bankName: z.string().trim().min(2, "POS adı gerekli."),
  blockDays: z.coerce.number().int().min(0).max(365),
});

export const bankAccountSchema = z.object({
  name: z.string().trim().min(2, "Hesap adı gerekli."),
});

export const expenseCardSchema = z.object({
  name: z.string().trim().min(2, "Kredi kartı adı gerekli."),
});

export const studentSchema = z.object({
  fullName: z.string().trim().min(2, "Öğrenci adı gerekli."),
  classroom: opt,
  parentPhone: opt,
  notes: opt,
});

export const enrollmentSchema = z.object({
  studentId: z.string().trim().min(1, "Öğrenci seçin."),
  academicYear: z.string().trim().min(4, "Eğitim yılı gerekli."),
  annualFee: decimalString,
  paymentChannel: z.enum(["EFT", "CREDIT_CARD", "CHECK", "CASH"]),
  installmentCount: z.coerce.number().int().min(1).max(24).default(1),
  cardBankId: opt,
  enrolledAt: z.string().trim().min(1, "Kayıt tarihi gerekli."),
  notes: opt,
});

export const collectionSchema = z.object({
  enrollmentId: z.string().trim().min(1, "Kayıt seçin."),
  amount: decimalString,
  collectedAt: z.string().trim().min(1, "Tarih gerekli."),
  paymentChannel: z.enum(["EFT", "CREDIT_CARD", "CHECK", "CASH"]),
  notes: opt,
});

export const incomePlanCategorySchema = z.object({
  name: z.string().trim().min(2, "Kalem adı gerekli."),
  requiresStudent: z
    .union([z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
    .optional()
    .transform((v) => v === "true" || v === "on"),
});

export const incomePlanChannelSchema = z.enum([
  "EFT",
  "CREDIT_CARD",
  "CHECK",
  "CASH",
  "ECOM_ZIRAAT",
  "ECOM_ZIRAAT_2X",
  "ECOM_OTHER_BANKS",
]);

export const incomePlanPaymentLineSchema = z
  .object({
    paymentChannel: incomePlanChannelSchema,
    amount: decimalString,
    installmentCount: z.coerce.number().int().min(1).max(48).default(1),
    blockDays: z.coerce.number().int().min(0).max(365).default(0),
    bankName: z.string().trim().optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.paymentChannel === "EFT" && (!data.bankName || data.bankName.trim().length < 2)) {
      ctx.addIssue({
        code: "custom",
        path: ["bankName"],
        message: "EFT / Havale için banka hesabı gerekli.",
      });
    }
  });

export const incomePlanSchema = z
  .object({
    categoryId: z.string().trim().min(1, "Gelir kalemi seçin."),
    enrollmentId: opt,
    /** Hedef toplam (öğrenci sözleşmesi / süper admin tutarı). Ödeme satırları buna eşit olmalı. */
    amount: decimalString,
    planDate: z.string().trim().min(1, "Tarih gerekli."),
    notes: opt,
    /** JSON: incomePlanPaymentLineSchema[] — birden fazla kanal/tutar */
    paymentsJson: z.string().trim().min(2, "En az bir ödeme yöntemi ekleyin."),
    /** Geriye dönük tek kanal alanları (opsiyonel; paymentsJson yoksa kullanılmaz) */
    paymentChannel: incomePlanChannelSchema.optional(),
    installmentCount: z.coerce.number().int().min(1).max(48).optional(),
    blockDays: z.coerce.number().int().min(0).max(365).optional(),
    bankName: opt,
  })
  .superRefine((data, ctx) => {
    let payments: unknown;
    try {
      payments = JSON.parse(data.paymentsJson);
    } catch {
      ctx.addIssue({ code: "custom", path: ["paymentsJson"], message: "Ödeme listesi geçersiz." });
      return;
    }
    if (!Array.isArray(payments) || payments.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["paymentsJson"],
        message: "En az bir ödeme yöntemi ekleyin.",
      });
      return;
    }
    if (payments.length > 12) {
      ctx.addIssue({
        code: "custom",
        path: ["paymentsJson"],
        message: "En fazla 12 ödeme yöntemi eklenebilir.",
      });
      return;
    }
    let sum = 0;
    for (let i = 0; i < payments.length; i++) {
      const line = incomePlanPaymentLineSchema.safeParse(payments[i]);
      if (!line.success) {
        ctx.addIssue({
          code: "custom",
          path: ["paymentsJson"],
          message: `Ödeme #${i + 1}: ${line.error.issues[0]?.message ?? "geçersiz"}`,
        });
        continue;
      }
      const n = Number(line.data.amount);
      if (!(n > 0)) {
        ctx.addIssue({
          code: "custom",
          path: ["paymentsJson"],
          message: `Ödeme #${i + 1}: tutar 0’dan büyük olmalı.`,
        });
      }
      sum += n;
    }
    const target = Number(data.amount);
    if (!Number.isNaN(target) && Math.abs(sum - target) > 0.05) {
      ctx.addIssue({
        code: "custom",
        path: ["paymentsJson"],
        message: `Ödeme tutarları toplamı (${sum.toFixed(2)}) plan tutarına (${target.toFixed(2)}) eşit olmalı.`,
      });
    }
  });

export const requestChannelSchema = z.enum(["BANK", "CHECK", "CREDIT_CARD", "CASH", "PROMISSORY"]);

export const expenseSchema = z.object({
  categoryId: z.string().trim().min(1, "Gider kalemi seçin."),
  amount: decimalString,
  spentAt: z.string().trim().min(1, "Tarih gerekli."),
  channel: requestChannelSchema.optional().or(z.literal("")),
  notes: opt,
  requestId: opt,
});

export const expenseRequestSchema = z
  .object({
    title: z.string().trim().min(3, "Talep konusu gerekli."),
    expenseItem: z
      .string()
      .trim()
      .refine((v) => findIncomeItem(v) != null, "Harcama kalemi seçin."),
    requesterName: z.string().trim().min(2, "Talep eden adı gerekli."),
    channel: requestChannelSchema,
    bankName: opt,
    notes: z.string().trim().min(2, "Açıklama gerekli."),
    /** Checkbox işaretliyse gönderilir; boşsa tutarsız talep. */
    total: z
      .string()
      .trim()
      .optional()
      .or(z.literal(""))
      .superRefine((v, ctx) => {
        if (!v) return;
        if (toMoneyCanonical(v) == null) {
          ctx.addIssue({
            code: "custom",
            message: "Geçerli bir tutar girin (örn. 19350,50).",
          });
        }
      })
      .transform((v) => (v ? toMoneyCanonical(v)! : null)),
  })
  .superRefine((data, ctx) => {
    if (
      (data.channel === "CREDIT_CARD" || data.channel === "BANK" || data.channel === "CHECK") &&
      !data.bankName?.trim()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["bankName"],
        message:
          data.channel === "CREDIT_CARD"
            ? "Harcama kredi kartı seçin."
            : "Banka hesabı seçin.",
      });
    }
  });

export const expenseRequestUpdateSchema = expenseRequestSchema
  .and(
    z.object({
      id: z.string().trim().min(1, "Talep gerekli."),
      version: z.string().trim().min(1, "Talep sürümü gerekli."),
    }),
  )
  .superRefine((data, ctx) => {
    if (data.total != null && Number(data.total) <= 0) {
      ctx.addIssue({ code: "custom", path: ["total"], message: "Tutar sıfırdan büyük olmalı." });
    }
  });

export const completeExpenseRequestSchema = z.object({
  id: z.string().trim().min(1),
  amount: decimalString,
  occurredAt: z.string().trim().min(1, "Harcama tarihi gerekli."),
});

export const reportEntrySchema = z.object({
  side: z.enum(["INCOME", "EXPENSE"]),
  yearMonth: z.string().regex(/^\d{4}-\d{2}$/),
  groupId: opt,
  groupName: opt,
  itemId: opt,
  itemName: opt,
  amount: decimalString,
  occurredAt: z.string().trim().min(1, "Tarih gerekli."),
  payKind: z.enum(["CASH", "CARD"]).default("CASH"),
  notes: opt,
});

/** Ödeme yapılan kişi/kurum/tedarikçi — serbest metin, zorunlu */
const payeeIdentityRequired = z
  .string()
  .trim()
  .min(2, "Ödeme yapılan kişi / kurum gerekli.")
  .max(200, "En fazla 200 karakter.");

export const cashbookChannelSchema = z.enum(["BANK", "CHECK", "CREDIT_CARD", "CASH", "PROMISSORY"]);

const cashbookIncomeLineSchema = z.object({
  amount: decimalString.refine((v) => Number(v) > 0, { message: "Tutar sıfırdan büyük olmalı." }),
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih gerekli."),
  checkInstallments: opt,
});

export const cashbookIncomeSchema = z
  .object({
    /** Kanal ve banka bu kalemden türetilir; listede olmayan değer kabul edilmez. */
    incomeItem: z
      .string({ message: "Gelir kalemi seçin." })
      .refine((v) => findIncomeItem(v) != null, { message: "Gelir kalemi seçin." }),
    /** Yalnızca kanalı belirlemeyen kalemlerde (ör. Gezi) kullanılır. */
    channel: z.string().optional(),
    paymentsJson: z.string().transform((raw, ctx) => {
      let lines: unknown;
      try {
        lines = JSON.parse(raw);
      } catch {
        lines = null;
      }
      const parsed = z.array(cashbookIncomeLineSchema).min(1).safeParse(lines);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const index = typeof issue?.path[0] === "number" ? `Ödeme #${issue.path[0] + 1}: ` : "";
        ctx.addIssue({
          code: "custom",
          message: index ? `${index}${issue.message}` : "En az bir ödeme satırı ekleyin.",
        });
        return z.NEVER;
      }
      return parsed.data;
    }),
    notes: z.string().trim().min(2, "Açıklama gerekli."),
  })
  .superRefine((data, ctx) => {
    const item = findIncomeItem(data.incomeItem);
    if (
      item &&
      item.channel == null &&
      !openChannelsFor(item).some((c) => c.value === data.channel)
    ) {
      ctx.addIssue({ code: "custom", path: ["channel"], message: "Ödeme kanalı seçin." });
    }
    if (item?.channel === "CHECK") {
      data.paymentsJson.forEach((line, i) => {
        const n = Number(line.checkInstallments);
        if (!Number.isInteger(n) || n < 1 || n > 48) {
          ctx.addIssue({
            code: "custom",
            path: ["paymentsJson"],
            message: `Ödeme #${i + 1}: Çek için vade sayısı (1–48) girin.`,
          });
        }
      });
    }
  });

const cashbookExpenseFields = {
  /** Opsiyonel; kayıt ayı işlem tarihinden türetilir. */
  yearMonth: z
    .string()
    .trim()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || /^\d{4}-\d{2}$/.test(v), { message: "Geçersiz ay." }),
  requesterName: z.string().trim().min(2, "Talep eden adı gerekli."),
  expenseTitle: z.string().trim().min(2, "Harcama türü gerekli."),
  payeeIdentityNo: payeeIdentityRequired,
  channel: cashbookChannelSchema,
  bankName: opt,
  checkInstallments: opt,
  amount: decimalString,
  occurredAt: z.string().trim().min(1, "Tarih gerekli."),
  /** UI etiketi: Açıklama — zorunlu */
  invoiceNo: z.string().trim().min(2, "Açıklama gerekli."),
  notes: opt,
};

function refineCashbookExpense(
  data: {
    requesterName?: string | null;
    channel: string;
    checkInstallments?: string | null;
    bankName?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (!data.requesterName?.trim() || data.requesterName.trim().length < 2) {
    ctx.addIssue({
      code: "custom",
      path: ["requesterName"],
      message: "Talep eden adı gerekli.",
    });
  }
  if (data.channel === "CHECK") {
    const n = Number(data.checkInstallments);
    if (!data.checkInstallments || Number.isNaN(n) || n < 1 || n > 48) {
      ctx.addIssue({
        code: "custom",
        path: ["checkInstallments"],
        message: "Çek için vade sayısı (1–48) girin.",
      });
    }
    if (!data.bankName?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["bankName"],
        message: "Çek için banka adı gerekli.",
      });
    }
  }
  if (data.channel === "CREDIT_CARD" && !data.bankName?.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["bankName"],
      message: "Harcama kredi kartı seçin.",
    });
  }
}

export const cashbookExpenseSchema = z.object(cashbookExpenseFields).superRefine(refineCashbookExpense);

export const cashbookExpenseUpdateSchema = z
  .object({
    id: z.string().trim().min(1, "Kayıt gerekli."),
    ...cashbookExpenseFields,
  })
  .superRefine(refineCashbookExpense);
