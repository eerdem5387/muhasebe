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
  /** OTHER kalem kurucu gelir dağılımında yalnızca bu ad verilirse görünür (öğrenci ödemesi değildir). */
  reportLabel?: string;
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
  // Hesap numaralı kalemler: paranın EFT mi POS mu geldiği formdan seçilir.
  { label: "Ziraat Bankası Yemek - 095017", channel: null, bankName: "Ziraat Bankası", category: "FOOD" },
  { label: "Ziraat Bankası Gezi - 095019", channel: null, bankName: "Ziraat Bankası", category: "TRIP" },
  {
    label: "Ziraat Bankası Servis - 095014",
    channel: null,
    bankName: "Ziraat Bankası",
    category: "OTHER",
    reportLabel: "Servis geliri",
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

const OPEN_ITEM_CHANNELS = [
  { value: "CASH", label: "Nakit" },
  { value: "BANK", label: "EFT / Havale" },
  { value: "CREDIT_CARD", label: "POS" },
] as const;

/** Kanalı belirlemeyen kalemde seçilebilen kanallar; banka kaleminde nakit olmaz. */
export function openChannelsFor(item: IncomeItem) {
  return OPEN_ITEM_CHANNELS.filter((c) => !(item.bankName && c.value === "CASH"));
}

export const REPORTED_OTHER_ITEMS = INCOME_ITEMS.filter((i) => i.reportLabel).map((i) => i.label);

/**
 * Harcama talebinde kanal ve banka seçilen kalemden gelir.
 * Kanalı belirlemeyen hesap kalemleri bankadan (EFT/havale), bankasız olanlar nakit sayılır.
 */
export function requestChannelForItem(label: string): {
  channel: "BANK" | "CREDIT_CARD" | "CASH" | "CHECK";
  bankName: string | null;
} {
  const item = findIncomeItem(label);
  if (!item) throw new Error(`Bilinmeyen kalem: ${label}`);
  return {
    channel: item.channel ?? (item.bankName ? "BANK" : "CASH"),
    bankName: item.bankName,
  };
}

export function findIncomeItem(label: string | null | undefined): IncomeItem | null {
  return INCOME_ITEMS.find((i) => i.label === label) ?? null;
}
