"use client";

import type { AdminReservation } from "@/components/admin/reservationTypes";
import { Modal } from "@/components/ui/Modal";

function isPastDate(dateYmd: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = dateYmd.split("-").map(Number);
  const targetDate = new Date(y, m - 1, d);
  targetDate.setHours(0, 0, 0, 0);
  return targetDate < today;
}

export function ReservationDetailModal({
  reservation,
  onClose,
  onEdit,
  onCancel,
  onResendSms
}: {
  reservation: AdminReservation;
  onClose: () => void;
  onEdit: () => void;
  onCancel?: () => void;
  onResendSms: () => void;
}) {
  const isPast = isPastDate(reservation.dateYmd);
  
  return (
    <Modal
      title="予約詳細"
      onClose={onClose}
      hideCloseButton={true}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!isPast && onCancel && (
            <button
              type="button"
              onClick={() => {
                if (confirm("この予約をキャンセルしますか？")) onCancel();
              }}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100"
            >
              ❌ キャンセル
            </button>
          )}
          {!isPast && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              ✏️ 変更
            </button>
          )}
          {!isPast && (
            <button
              type="button"
              onClick={onResendSms}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              📩 LINEメッセージ再送
            </button>
          )}
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="お名前" value={reservation.name} />
        <Field label="LINE表示名" value={reservation.lineDisplayName || "—"} />
        <Field label="日時" value={`${reservation.dateYmd} ${reservation.time}`} />
        <Field label="施術" value={reservation.menu} />
        <Field label="施術時間" value={`${reservation.durationMinutes}分`} />
        <Field label="価格" value={`¥${reservation.priceYen.toLocaleString("ja-JP")}`} />
      </div>
    </Modal>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs font-semibold text-slate-600">{label}</div>
      <div className="mt-1 text-sm font-medium text-slate-900">{value}</div>
    </div>
  );
}


