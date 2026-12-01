/**
 * Gelir ekleme formundaki sabit gelir kalemleri.
 * Ödeme kanalı ve banka kalemden türetilir; kullanıcı ayrıca girmez.
 */
export type IncomeItem = {
  label: string;
  /** null: kalem kanalı belirlemez, formdan seçilir. */
  channel: "BANK" | "CREDIT_CARD" | "CASH" | "CHECK" | null;
  bankName: string | null;
  category: "TRIP" | "FOOD" | "OTHER";
};

const pos = (bankName: string): IncomeItem => ({
  label: `${bankName} - Pos Geliri`,
  channel: "CREDIT_CARD",
  bankName,
  category: "OTHER",
});
const eft = (bankName: string): IncomeItem => ({
  label: `${bankName} - EFT/Havale`,
  channel: "BANK",
  bankName,
  category: "OTHER",
});

export const INCOME_ITEMS: IncomeItem[] = [
  pos("Ziraat Bankası"),
  eft("Ziraat Bankası"),
  {
    label: "Ziraat Bankası - Yemek/Kart",
    channel: "CREDIT_CARD",
    bankName: "Ziraat Bankası",
    category: "FOOD",
  },
  pos("İş Bankası"),
  eft("İş Bankası"),
  pos("Akbank"),
  eft("Akbank"),
  pos("Garanti"),
  pos("Yapı Kredi"),
  pos("Vakıfbank"),
  pos("Denizbank"),
  { label: "Nakit", channel: "CASH", bankName: null, category: "OTHER" },
  { label: "Çek", channel: "CHECK", bankName: null, category: "OTHER" },
  { label: "Gezi Gelirleri", channel: null, bankName: null, category: "TRIP" },
];

/** Kanalı belirlemeyen kalemler için seçilebilen kanallar. */
export const OPEN_ITEM_CHANNELS = [
  { value: "CASH", label: "Nakit" },
  { value: "BANK", label: "EFT / Havale" },
  { value: "CREDIT_CARD", label: "POS" },
] as const;

export function findIncomeItem(label: string | null | undefined): IncomeItem | null {
  return INCOME_ITEMS.find((i) => i.label === label) ?? null;
}
