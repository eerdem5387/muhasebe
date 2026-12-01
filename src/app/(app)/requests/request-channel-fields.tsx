"use client";

import { useState } from "react";

export type NamedOption = { id: string; name: string };

/** Harcama talebi: kanal + banka hesabı / harcama kartı seçimi. */
export function RequestChannelFields({
  bankAccounts,
  expenseCards,
  defaultChannel = "BANK",
  defaultBankName = null,
}: {
  bankAccounts: NamedOption[];
  expenseCards: NamedOption[];
  defaultChannel?: string;
  defaultBankName?: string | null;
}) {
  // TRANSFER eski kayıtlarda banka anlamına gelir.
  const initialChannel = defaultChannel === "TRANSFER" ? "BANK" : defaultChannel;
  const [channel, setChannel] = useState(initialChannel);
  const needsBank = channel === "BANK" || channel === "CHECK";
  const needsCard = channel === "CREDIT_CARD";
  const settingsOptions = needsCard ? expenseCards : needsBank ? bankAccounts : [];
  // Kayıtlı hesap/kart, kanal türü aynı kaldıkça seçili gelir (pasife alınmış olsa bile).
  const sameKind = needsCard === (initialChannel === "CREDIT_CARD");
  const currentName = sameKind && defaultBankName ? defaultBankName : "";
  const options =
    currentName && !settingsOptions.some((o) => o.name === currentName)
      ? [{ id: `current:${currentName}`, name: currentName }, ...settingsOptions]
      : settingsOptions;
  const label = needsCard
    ? "Kredi kartı"
    : channel === "CHECK"
      ? "Çek bankası / hesap"
      : "Banka hesabı";
  const emptyHint = needsCard
    ? "Ayarlar’dan harcama kredi kartı ekleyin."
    : "Ayarlar’dan banka hesabı ekleyin.";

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
            {options.map((o) => (
              <option key={o.id} value={o.name}>
                {o.name}
              </option>
            ))}
          </select>
          {options.length === 0 ? (
            <p className="text-xs text-amber-700">{emptyHint}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
