"use client";

import { useState } from "react";
import { INCOME_ITEMS } from "@/lib/income-items";

export type NamedOption = { id: string; name: string };

/** Banka/çek kanalında seçilebilecek hesaplar: gelir ekleme formundaki kalemlerle aynı liste. */
const BANK_OPTIONS: NamedOption[] = INCOME_ITEMS.map((i) => ({ id: i.label, name: i.label }));

/** Harcama talebi: kanal + banka hesabı (gelir kalemleri) / harcama kartı seçimi. */
export function RequestChannelFields({
  expenseCards,
  defaultChannel = "BANK",
  defaultBankName = null,
}: {
  expenseCards: NamedOption[];
  defaultChannel?: string;
  defaultBankName?: string | null;
}) {
  // TRANSFER eski kayıtlarda banka anlamına gelir.
  const initialChannel = defaultChannel === "TRANSFER" ? "BANK" : defaultChannel;
  const [channel, setChannel] = useState(initialChannel);
  const needsBank = channel === "BANK" || channel === "CHECK";
  const needsCard = channel === "CREDIT_CARD";
  // Banka/çek kanalında gelir kalemlerinin altında harcama kredi kartları da listelenir.
  const groups: { label: string | null; options: NamedOption[] }[] = needsCard
    ? [{ label: null, options: expenseCards }]
    : needsBank
      ? [
          { label: "Banka hesapları", options: BANK_OPTIONS },
          ...(expenseCards.length ? [{ label: "Kredi kartları", options: expenseCards }] : []),
        ]
      : [];
  const settingsOptions = groups.flatMap((g) => g.options);
  // Kayıtlı hesap/kart, kanal türü aynı kaldıkça seçili gelir (pasife alınmış olsa bile).
  const sameKind = needsCard === (initialChannel === "CREDIT_CARD");
  const currentName = sameKind && defaultBankName ? defaultBankName : "";
  const extra =
    currentName && !settingsOptions.some((o) => o.name === currentName)
      ? { id: `current:${currentName}`, name: currentName }
      : null;
  const hasOptions = settingsOptions.length > 0 || extra !== null;
  const label = needsCard
    ? "Kredi kartı"
    : channel === "CHECK"
      ? "Çek bankası / hesap"
      : "Banka hesabı";
  const emptyHint = "Ayarlar’dan harcama kredi kartı ekleyin.";

  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="channel">Harcama kanalı</label>
        <select
          id="channel"
          name="channel"
          className="input"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          required
        >
          <option value="BANK">Banka</option>
          <option value="CHECK">Çek</option>
          <option value="CREDIT_CARD">Kredi kartı</option>
          <option value="CASH">Nakit</option>
          <option value="PROMISSORY">Senet</option>
        </select>
      </div>

      {needsBank || needsCard ? (
        <div className="space-y-1.5">
          <label className="label" htmlFor="request-bankName">{label}</label>
          <select
            key={needsCard ? "card" : "bank"}
            id="request-bankName"
            name="bankName"
            className="input"
            required
            defaultValue={currentName}
          >
            <option value="" disabled>
              Seçin…
            </option>
            {extra ? <option value={extra.name}>{extra.name}</option> : null}
            {groups.map((g) =>
              g.label ? (
                <optgroup key={g.label} label={g.label}>
                  {g.options.map((o) => (
                    <option key={o.id} value={o.name}>
                      {o.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                g.options.map((o) => (
                  <option key={o.id} value={o.name}>
                    {o.name}
                  </option>
                ))
              ),
            )}
          </select>
          {!hasOptions ? (
            <p className="text-xs text-amber-700">{emptyHint}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
