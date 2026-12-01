"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { FormModal } from "@/components/form-modal";
import {
  createCashbookExpenseAction,
  createCashbookIncomeAction,
  updateCashbookExpenseAction,
} from "@/app/actions/cashbook";
import { CASHBOOK_CHANNEL_TR } from "@/lib/cashbook";
import { findIncomeItem, INCOME_ITEMS, openChannelsFor } from "@/lib/income-items";
import { todayISO } from "@/lib/format";
import { MoneyInput } from "@/components/money-input";
import type { MonthlyLedgerRow } from "@/server/monthly-ledger";

export type NamedAccountOption = {
  id: string;
  name: string;
};

type PaymentLine = {
  key: string;
  checkInstallments: string;
  amount: string;
  occurredAt: string;
};

/** Gider: CREDIT_CARD = okul harcama kartı. */
const EXPENSE_CHANNEL_OPTIONS = [
  { value: "BANK", label: CASHBOOK_CHANNEL_TR.BANK },
  { value: "CHECK", label: CASHBOOK_CHANNEL_TR.CHECK },
  { value: "CREDIT_CARD", label: "Kredi kartı" },
  { value: "CASH", label: CASHBOOK_CHANNEL_TR.CASH },
  { value: "PROMISSORY", label: CASHBOOK_CHANNEL_TR.PROMISSORY },
] as const;

function newPaymentLine(defaultDay: string): PaymentLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    checkInstallments: "",
    amount: "",
    occurredAt: defaultDay,
  };
}

/** Yalnızca listeden seçim yapılan açılır menü. */
function DropdownSelect({
  id,
  name,
  options,
  value,
  onChange,
}: {
  id: string;
  name: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      id={id}
      name={name}
      className="input"
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="" disabled>
        Seçin…
      </option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function AccountSelect({
  id,
  name,
  label,
  options,
  defaultValue,
  emptyHint,
}: {
  id: string;
  name: string;
  label: string;
  options: NamedAccountOption[];
  defaultValue?: string;
  emptyHint: string;
}) {
  return (
    <div className="space-y-1.5">
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} name={name} className="input" required defaultValue={defaultValue || ""}>
        <option value="" disabled>
          Seçin…
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.name}>
            {o.name}
          </option>
        ))}
        {defaultValue && !options.some((o) => o.name === defaultValue) ? (
          <option value={defaultValue}>{defaultValue}</option>
        ) : null}
      </select>
      {options.length === 0 ? (
        <p className="text-xs text-amber-700">{emptyHint}</p>
      ) : null}
    </div>
  );
}

function ChannelFields({
  idPrefix,
  defaultChannel = "CASH",
  defaultBankName = "",
  defaultCheckInstallments = "",
  bankAccounts = [],
  expenseCards = [],
}: {
  idPrefix: string;
  defaultChannel?: string;
  defaultBankName?: string;
  defaultCheckInstallments?: string;
  bankAccounts?: NamedAccountOption[];
  /** Okulun harcama kredi kartları */
  expenseCards?: NamedAccountOption[];
}) {
  const [channel, setChannel] = useState(defaultChannel);
  return (
    <>
      <div>
        <label className="label" htmlFor={`${idPrefix}-channel`}>Ödeme kanalı</label>
        <select
          id={`${idPrefix}-channel`}
          name="channel"
          className="input"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          required
        >
          {EXPENSE_CHANNEL_OPTIONS.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </div>
      {(channel === "BANK" || channel === "CHECK") && (
        <AccountSelect
          key={`${idPrefix}-${channel}-bank`}
          id={`${idPrefix}-bank`}
          name="bankName"
          label={channel === "BANK" ? "Banka hesabı" : "Çek bankası / hesap"}
          options={bankAccounts}
          defaultValue={defaultBankName}
          emptyHint="Ayarlar’dan banka hesabı ekleyin."
        />
      )}
      {channel === "CREDIT_CARD" && (
        <AccountSelect
          key={`${idPrefix}-card`}
          id={`${idPrefix}-bank`}
          name="bankName"
          label="Kredi kartı"
          options={expenseCards}
          defaultValue={defaultBankName}
          emptyHint="Ayarlar’dan harcama kredi kartı ekleyin."
        />
      )}
      {channel === "CHECK" && (
        <div>
          <label className="label" htmlFor={`${idPrefix}-installments`}>Çek vade sayısı</label>
          <input
            id={`${idPrefix}-installments`}
            name="checkInstallments"
            type="number"
            min={1}
            max={48}
            className="input"
            defaultValue={defaultCheckInstallments}
            required
          />
        </div>
      )}
    </>
  );
}

function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return todayISO();
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function parseRequester(notes: string | null | undefined): string {
  if (!notes) return "";
  const m = notes.match(/Talep eden:\s*([^·]+)/i);
  return m?.[1]?.trim() || "";
}

export function CashbookIncomeForm({
  defaultDay,
  idPrefix = "income",
  submitLabel = "Kaydet",
}: {
  defaultDay: string;
  idPrefix?: string;
  submitLabel?: string;
}) {
  const [itemLabel, setItemLabel] = useState("");
  const [channel, setChannel] = useState("");
  const [notes, setNotes] = useState("");
  const [payments, setPayments] = useState<PaymentLine[]>(() => [newPaymentLine(defaultDay)]);

  const item = findIncomeItem(itemLabel);
  const paymentsJson = JSON.stringify(
    payments.map(({ amount, occurredAt, checkInstallments }) => ({
      amount,
      occurredAt,
      checkInstallments,
    })),
  );

  function updatePayment(key: string, patch: Partial<PaymentLine>) {
    setPayments((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  return (
    <ActionForm action={createCashbookIncomeAction} submitLabel={submitLabel} keepValues>
      <input type="hidden" name="paymentsJson" value={paymentsJson} />
      <div>
        <label className="label" htmlFor={`${idPrefix}-item`}>Gelir kalemi</label>
        <DropdownSelect
          id={`${idPrefix}-item`}
          name="incomeItem"
          options={INCOME_ITEMS.map((i) => ({ value: i.label, label: i.label }))}
          value={itemLabel}
          onChange={(label) => {
            setItemLabel(label);
            setChannel("");
          }}
        />
      </div>

      {item && !item.channel ? (
        <div>
          <label className="label" htmlFor={`${idPrefix}-channel`}>Ödeme kanalı</label>
          <DropdownSelect
            id={`${idPrefix}-channel`}
            name="channel"
            options={openChannelsFor(item)}
            value={channel}
            onChange={setChannel}
          />
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ödemeler</p>
          <button
            type="button"
            className="btn-secondary !py-1 text-xs"
            onClick={() => setPayments((rows) => [...rows, newPaymentLine(defaultDay)])}
          >
            + Ödeme ekle
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Aynı kalem için farklı tarihlerde birden fazla ödeme girebilirsiniz. Geçmiş bir tarih
          seçerseniz kayıt o aya düşer.
        </p>

        {payments.map((pay, index) => (
          <div key={pay.key} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-700">Ödeme #{index + 1}</p>
              {payments.length > 1 ? (
                <button
                  type="button"
                  className="text-xs text-red-600 hover:underline"
                  onClick={() => setPayments((rows) => rows.filter((r) => r.key !== pay.key))}
                >
                  Sil
                </button>
              ) : null}
            </div>
            {item?.channel === "CHECK" ? (
              <div>
                <label className="label" htmlFor={`${idPrefix}-inst-${pay.key}`}>Çek vade sayısı</label>
                <input
                  id={`${idPrefix}-inst-${pay.key}`}
                  type="number"
                  min={1}
                  max={48}
                  className="input"
                  value={pay.checkInstallments}
                  onChange={(e) => updatePayment(pay.key, { checkInstallments: e.target.value })}
                  required
                />
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <MoneyInput
                id={`${idPrefix}-amt-${pay.key}`}
                label="Tutar"
                value={pay.amount}
                onValueChange={(c) => updatePayment(pay.key, { amount: c })}
                required
              />
              <div>
                <label className="label" htmlFor={`${idPrefix}-date-${pay.key}`}>Tarih</label>
                <input
                  id={`${idPrefix}-date-${pay.key}`}
                  type="date"
                  className="input"
                  value={pay.occurredAt}
                  onChange={(e) => updatePayment(pay.key, { occurredAt: e.target.value })}
                  required
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div>
        <label className="label" htmlFor={`${idPrefix}-notes`}>Açıklama</label>
        <input
          id={`${idPrefix}-notes`}
          name="notes"
          className="input"
          placeholder="Gelir açıklaması"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          required
          minLength={2}
        />
      </div>
    </ActionForm>
  );
}

export function IncomeAddModal({ month }: { month: string }) {
  const defaultDay = todayISO().startsWith(month) ? todayISO() : `${month}-01`;
  return (
    <FormModal buttonLabel="Gelir ekle" title="Gelir ekle" buttonClassName="btn-secondary !py-1.5 text-xs" size="lg">
      <CashbookIncomeForm defaultDay={defaultDay} />
    </FormModal>
  );
}

export function CashbookExpenseForm({
  defaultDay,
  yearMonth,
  idPrefix = "expense",
  submitLabel = "Kaydet",
  bankAccounts = [],
  expenseCards = [],
}: {
  defaultDay: string;
  yearMonth?: string;
  idPrefix?: string;
  submitLabel?: string;
  bankAccounts?: NamedAccountOption[];
  expenseCards?: NamedAccountOption[];
}) {
  const [expenseTitle, setExpenseTitle] = useState("");
  const [requesterName, setRequesterName] = useState("");

  return (
    <ActionForm action={createCashbookExpenseAction} submitLabel={submitLabel}>
      {yearMonth ? <input type="hidden" name="yearMonth" value={yearMonth} /> : null}
      <input type="hidden" name="expenseTitle" value={expenseTitle} />
      <input type="hidden" name="requesterName" value={requesterName} />

      <div>
        <label className="label" htmlFor={`${idPrefix}-kind`}>Harcama yapılan</label>
        <input
          id={`${idPrefix}-kind`}
          className="input"
          value={expenseTitle}
          onChange={(e) => setExpenseTitle(e.target.value)}
          placeholder="Örn. mikrofon, kira, kırtasiye"
          required
          minLength={2}
        />
      </div>

      <div>
        <label className="label" htmlFor={`${idPrefix}-payee`}>
          Ödeme Yapılan Kişi yada Kurum / Tedarikçi / Harcamanın Adı
        </label>
        <input
          id={`${idPrefix}-payee`}
          name="payeeIdentityNo"
          className="input"
          maxLength={200}
          placeholder="Örn. ABC Ltd. · muhasebe yazılımı aboneliği"
          autoComplete="off"
          required
          minLength={2}
        />
      </div>

      <div>
        <label className="label" htmlFor={`${idPrefix}-requester`}>Talep eden</label>
        <input
          id={`${idPrefix}-requester`}
          className="input"
          value={requesterName}
          onChange={(e) => setRequesterName(e.target.value)}
          placeholder="Ad soyad"
          required
          minLength={2}
        />
      </div>

      <ChannelFields
        idPrefix={idPrefix}
        bankAccounts={bankAccounts}
        expenseCards={expenseCards}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <MoneyInput id={`${idPrefix}-amount`} name="amount" label="Tutar" required />
        <div>
          <label className="label" htmlFor={`${idPrefix}-date`}>Tarih</label>
          <input
            id={`${idPrefix}-date`}
            name="occurredAt"
            type="date"
            className="input"
            defaultValue={defaultDay}
            required
          />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-invoice`}>Açıklama</label>
        <input
          id={`${idPrefix}-invoice`}
          name="invoiceNo"
          className="input"
          placeholder="Harcama açıklaması"
          required
          minLength={2}
        />
      </div>
    </ActionForm>
  );
}

export function ExpenseAddModal({
  month,
  bankAccounts = [],
  expenseCards = [],
}: {
  month: string;
  bankAccounts?: NamedAccountOption[];
  expenseCards?: NamedAccountOption[];
}) {
  const defaultDay = todayISO().startsWith(month) ? todayISO() : `${month}-01`;
  return (
    <FormModal buttonLabel="Gider ekle" title="Gider ekle" buttonClassName="btn-secondary !py-1.5 text-xs" size="lg">
      <CashbookExpenseForm
        defaultDay={defaultDay}
        yearMonth={month}
        bankAccounts={bankAccounts}
        expenseCards={expenseCards}
      />
    </FormModal>
  );
}

/** Detay modalından gider düzenleme formu. */
export function ExpenseEditForm({
  entry,
  month,
  onDone,
  bankAccounts = [],
  expenseCards = [],
}: {
  entry: MonthlyLedgerRow;
  month: string;
  onDone?: () => void;
  bankAccounts?: NamedAccountOption[];
  expenseCards?: NamedAccountOption[];
}) {
  const initialRequester = parseRequester(entry.notes);
  const [expenseTitle, setExpenseTitle] = useState(entry.expenseTitle?.trim() || "");
  const [requesterName, setRequesterName] = useState(initialRequester);

  return (
    <ActionForm action={updateCashbookExpenseAction} submitLabel="Değişiklikleri kaydet" onSuccess={onDone}>
      <input type="hidden" name="id" value={entry.id} />
      <input type="hidden" name="yearMonth" value={month} />
      <input type="hidden" name="expenseTitle" value={expenseTitle} />
      <input type="hidden" name="requesterName" value={requesterName} />

      <div>
        <label className="label" htmlFor="edit-expense-kind">Harcama yapılan</label>
        <input
          id="edit-expense-kind"
          className="input"
          value={expenseTitle}
          onChange={(e) => setExpenseTitle(e.target.value)}
          placeholder="Örn. mikrofon, kira, kırtasiye"
          required
          minLength={2}
        />
      </div>

      <div>
        <label className="label" htmlFor="edit-payee-id">
          Ödeme Yapılan Kişi yada Kurum / Tedarikçi / Harcamanın Adı
        </label>
        <input
          id="edit-payee-id"
          name="payeeIdentityNo"
          className="input"
          maxLength={200}
          defaultValue={entry.payeeIdentityNo ?? ""}
          placeholder="Örn. ABC Ltd. · muhasebe yazılımı aboneliği"
          autoComplete="off"
          required
          minLength={2}
        />
      </div>

      <div>
        <label className="label" htmlFor="edit-expense-requester">Talep eden</label>
        <input
          id="edit-expense-requester"
          className="input"
          value={requesterName}
          onChange={(e) => setRequesterName(e.target.value)}
          placeholder="Ad soyad"
          required
          minLength={2}
        />
      </div>

      <ChannelFields
        idPrefix="edit-expense"
        defaultChannel={entry.channel ?? "CASH"}
        defaultBankName={entry.bankName ?? ""}
        defaultCheckInstallments={
          entry.checkInstallments != null ? String(entry.checkInstallments) : ""
        }
        bankAccounts={bankAccounts}
        expenseCards={expenseCards}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <MoneyInput
          id="edit-expense-amount"
          name="amount"
          label="Tutar"
          defaultValue={entry.amount}
          required
        />
        <div>
          <label className="label" htmlFor="edit-expense-date">Tarih</label>
          <input
            id="edit-expense-date"
            name="occurredAt"
            type="date"
            className="input"
            defaultValue={toDateInputValue(entry.occurredAt)}
            required
          />
        </div>
      </div>

      <div>
        <label className="label" htmlFor="edit-invoice-no">Açıklama</label>
        <input
          id="edit-invoice-no"
          name="invoiceNo"
          className="input"
          defaultValue={entry.invoiceNo ?? ""}
          placeholder="Harcama açıklaması"
          required
          minLength={2}
        />
      </div>
    </ActionForm>
  );
}
