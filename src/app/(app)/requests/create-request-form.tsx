"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { createExpenseRequestAction } from "@/app/actions/expenses";
import { emptyState } from "@/app/actions/types";
import { useModalClose } from "@/components/form-modal";
import { FormError } from "@/components/ui";
import { requiresDualApproval } from "@/lib/expense-approval-rule";
import { CHANNEL_TR, fmtMoney } from "@/lib/format";

type Summary = { data: FormData; rows: Array<[string, string]>; dual: boolean };

function summarize(data: FormData): Summary {
  const text = (key: string) => String(data.get(key) ?? "").trim();
  const total = text("total");
  const channel = text("channel");
  const rows: Array<[string, string]> = [
    ["Harcama kalemi", text("expenseItem")],
    ["Talep konusu", text("title")],
    ["Talep eden", text("requesterName")],
    ["Harcama kanalı", CHANNEL_TR[channel] ?? channel],
  ];
  if (text("bankName")) {
    rows.push([channel === "CREDIT_CARD" ? "Kredi kartı" : "Banka hesabı", text("bankName")]);
  }
  rows.push(["Tutar", total ? fmtMoney(total) : "Belirtilmedi (muhasebe sonra girecek)"]);
  rows.push(["Açıklama", text("notes")]);
  return { data, rows, dual: requiresDualApproval(total || null) };
}

/**
 * Yeni talep formu: gönderilmeden önce girilenleri özetleyip onay ister.
 * Alanlar özet ekranında gizlenir ama silinmez; "Düzelt" ile aynen geri gelir.
 */
export function CreateRequestForm({ children }: { children: React.ReactNode }) {
  const [state, formAction, pending] = useActionState(createExpenseRequestAction, emptyState);
  const [summary, setSummary] = useState<Summary | null>(null);
  const close = useModalClose();

  useEffect(() => {
    if (state.success) close?.();
    else if (state.error) setSummary(null);
  }, [state, close]);

  return (
    <div className="min-w-0 space-y-4">
      <FormError message={state.error} />
      <form
        className={summary ? "hidden" : "min-w-0 space-y-4"}
        onSubmit={(e) => {
          e.preventDefault();
          setSummary(summarize(new FormData(e.currentTarget)));
        }}
      >
        {children}
        <button type="submit" className="btn-primary">
          Devam et
        </button>
      </form>

      {summary ? (
        <div className="space-y-4">
          <div>
            <p className="text-base font-semibold text-ink-950">Talebi göndermek istediğinize emin misiniz?</p>
            <p className="mt-1 text-sm text-ink-500">
              Gönderdikten sonra talep kurucu ve müdürün onayına düşer. Bilgileri son kez kontrol edin.
            </p>
          </div>
          <dl className="divide-y divide-ink-100 rounded-xl bg-ink-50/70 px-3 ring-1 ring-ink-100">
            {summary.rows.map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-sm text-ink-500">{label}</dt>
                <dd className="min-w-0 break-words text-right text-sm font-medium text-ink-900">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-ink-500">
            {summary.dual
              ? "5.000 ₺ üzeri: kurucu ve müdürün ikisinin de onayı gerekecek."
              : "Kurucu veya müdürden birinin onayı yeterli olacak."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={pending}
              onClick={() => startTransition(() => formAction(summary.data))}
            >
              {pending ? "Gönderiliyor…" : "Evet, talebi gönder"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={pending}
              onClick={() => setSummary(null)}
            >
              Düzelt
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
