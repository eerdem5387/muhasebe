-- Gelir ekleme formunda seçilen gelir kalemi (eski kayıtlarda boş)
ALTER TABLE "CashbookEntry" ADD COLUMN IF NOT EXISTS "incomeItem" TEXT;
