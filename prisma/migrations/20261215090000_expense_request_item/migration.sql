-- Talep formunda seçilen harcama kalemi (eski taleplerde boş)
ALTER TABLE "ExpenseRequest" ADD COLUMN IF NOT EXISTS "expenseItem" TEXT;
