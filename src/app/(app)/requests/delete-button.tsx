"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  deleteExpenseRequestAction,
  restoreRejectedRequestAction,
} from "@/app/actions/expenses";

function useConfirmedAction(
  action: (fd: FormData) => Promise<string | null>,
  id: string,
  confirmText: string,
) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  function run() {
    if (pending || !window.confirm(confirmText)) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", id);
      const error = await action(fd);
      if (error) window.alert(error);
      router.refresh();
    });
  }
  return { pending, run };
}

export function DeleteRequestButton({ id }: { id: string }) {
  const { pending, run } = useConfirmedAction(
    deleteExpenseRequestAction,
    id,
    "Bu talebi silmek istediğinize emin misiniz?",
  );
  return (
    <button
      type="button"
      onClick={run}
      disabled={pending}
      className="text-xs text-red-600 hover:underline disabled:opacity-50"
    >
      {pending ? "Siliniyor…" : "Sil"}
    </button>
  );
}

export function RestoreRequestButton({ id }: { id: string }) {
  const { pending, run } = useConfirmedAction(
    restoreRejectedRequestAction,
    id,
    "Red geri alınsın mı? Talep, mevcut onaylarıyla birlikte yeniden onay sürecine döner.",
  );
  return (
    <button type="button" onClick={run} disabled={pending} className="btn-secondary !py-1 text-xs">
      {pending ? "Geri alınıyor…" : "Reddi geri al"}
    </button>
  );
}
