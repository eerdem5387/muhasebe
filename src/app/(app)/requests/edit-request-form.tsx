"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { updateExpenseRequestAction } from "@/app/actions/expenses";
import { emptyState } from "@/app/actions/types";
import { FormModal, useModalClose } from "@/components/form-modal";
import { FormError } from "@/components/ui";
import { RequestAmountFields } from "./request-amount-fields";
import { RequestChannelFields, type NamedOption } from "./request-channel-fields";
import { RequestItemField } from "./request-item-field";

export type EditableRequest = {
  id: string;
  version: string;
  status: "PENDING" | "APPROVED" | "COMPLETED" | "REJECTED";
  hasApproval: boolean;
  title: string;
  expenseItem: string | null;
  requesterName: string;
  channel: string;
  bankName: string | null;
  notes: string | null;
  total: string | null;
};

type Props = {
  request: EditableRequest;
  bankAccounts: NamedOption[];
  expenseCards: NamedOption[];
};

export function EditRequestButton(props: Props) {
  return (
    <FormModal
      buttonLabel="Düzenle"
      title="Talebi düzenle"
      buttonClassName="text-xs text-brand-700 hover:underline"
    >
      <EditRequestForm {...props} />
    </FormModal>
  );
}

function EditRequestForm({ request, bankAccounts, expenseCards }: Props) {
  // Form açıkken liste yenilense de kullanıcının gördüğü sürüm korunur.
  const [initial] = useState(request);
  const [state, formAction, pending] = useActionState(updateExpenseRequestAction, emptyState);
  const close = useModalClose();
  const fid = (name: string) => `edit-${initial.id}-${name}`;

  useEffect(() => {
    if (state.success) close?.();
  }, [state.success, close]);

  return (
    <form
      className="min-w-0 space-y-4"
      onSubmit={(e) => {
        // `action` prop'u hata sonrası formu sıfırlar; düzeltmeler kaybolmasın.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <FormError message={state.error} />
      {initial.status === "COMPLETED" ? (
        <Notice>Bu talep tamamlandı. Değişiklikler kasadaki gider kaydına da yansıtılır.</Notice>
      ) : initial.hasApproval && initial.status !== "REJECTED" ? (
        <Notice>
          Bu talep onay almış. Herhangi bir bilgiyi değiştirirseniz onaylar sıfırlanır ve talep yeniden onaya gider.
        </Notice>
      ) : null}
      <input type="hidden" name="id" value={initial.id} />
      <input type="hidden" name="version" value={initial.version} />
      <RequestItemField id={fid("expenseItem")} defaultValue={initial.expenseItem} />
      <div>
        <label className="label" htmlFor={fid("title")}>Talep konusu</label>
        <input
          id={fid("title")}
          name="title"
          className="input"
          defaultValue={initial.title}
          required
          minLength={3}
        />
      </div>
      <div>
        <label className="label" htmlFor={fid("requesterName")}>Talep eden</label>
        <input
          id={fid("requesterName")}
          name="requesterName"
          className="input"
          defaultValue={initial.requesterName}
          required
          minLength={2}
        />
      </div>
      <RequestChannelFields
        bankAccounts={bankAccounts}
        expenseCards={expenseCards}
        defaultChannel={initial.channel}
        defaultBankName={initial.bankName}
      />
      <RequestAmountFields
        defaultTotal={initial.total}
        alwaysKnown={initial.status === "COMPLETED"}
      />
      <div>
        <label className="label" htmlFor={fid("notes")}>Açıklama</label>
        <input
          id={fid("notes")}
          name="notes"
          className="input"
          defaultValue={initial.notes ?? ""}
          required
          minLength={2}
        />
      </div>
      <button type="submit" className="btn-primary" disabled={pending}>
        {pending ? "Kaydediliyor…" : "Değişiklikleri kaydet"}
      </button>
    </form>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      {children}
    </div>
  );
}
