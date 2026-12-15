import { INCOME_ITEMS } from "@/lib/income-items";

/** Harcama kanalı: gelir ekleme formundaki sabit kalem listesinden seçilir, elle yazılamaz. */
export function RequestItemField({ id, defaultValue }: { id: string; defaultValue?: string | null }) {
  return (
    <div>
      <label className="label" htmlFor={id}>Harcama kanalı</label>
      <select id={id} name="expenseItem" className="input" required defaultValue={defaultValue ?? ""}>
        <option value="" disabled>
          Seçin…
        </option>
        {INCOME_ITEMS.map((i) => (
          <option key={i.label} value={i.label}>
            {i.label}
          </option>
        ))}
      </select>
    </div>
  );
}
