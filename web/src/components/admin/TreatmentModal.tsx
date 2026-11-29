"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { formatTreatmentDescription } from "@/lib/treatments";
import { INPUT_MAX_LENGTH } from "@/lib/input-validation";
import {
  formatAdminIntegerField,
  parseAdminNonNegativeInteger,
  sanitizeAdminIntegerInput
} from "@/lib/admin-integer-input";
import {
  maxAdditionalGuestsFromSettings,
  validateGuestCountSiblingUnit,
  type HeadcountLimitSettings
} from "@/lib/headcount-reservation";
import {
  type QuantityUnit,
  parseQuantityUnit,
  buildTreatmentDbFields
} from "@/lib/treatment-slot-duration";
import {
  type CustomerSlotIntervalMinutes,
  buildDurationMinuteOptions,
  snapDurationToSlotInterval
} from "@/lib/business-hours-time";

export type TreatmentFormValues = {
  id?: string;
  name: string;
  description: string;
  quantityUnit: QuantityUnit;
  quantityValue: number | null;
  slotDurationMinutes: number | null;
  priceYen: number;
  parentId?: string | null;
  parentName?: string;
  allowsGuestCountInput?: boolean;
};

export type TreatmentModalParentMenu = {
  quantity_unit: string;
  quantity_value: number | null;
};

export type TreatmentModalSibling = {
  allows_guest_count_input?: boolean | null;
  quantity_unit?: string | null;
};

export function TreatmentModal({
  treatment,
  mode,
  defaultSlotMinutes,
  slotIntervalMinutes,
  headcountEnabled,
  headcountMax,
  headcountLimitSettings,
  parentMenu,
  siblingChildren,
  onClose,
  onSubmit
}: {
  treatment?: TreatmentFormValues | null;
  mode: "create" | "edit";
  defaultSlotMinutes: number;
  slotIntervalMinutes: CustomerSlotIntervalMinutes;
  headcountEnabled: boolean;
  headcountMax: number;
  headcountLimitSettings: HeadcountLimitSettings;
  parentMenu?: TreatmentModalParentMenu | null;
  siblingChildren?: TreatmentModalSibling[];
  onClose: () => void;
  onSubmit: (treatment: TreatmentFormValues) => void | Promise<void>;
}) {
  const durationOptions = useMemo(
    () => buildDurationMinuteOptions(slotIntervalMinutes),
    [slotIntervalMinutes]
  );
  const headcountOptions = useMemo(
    () => Array.from({ length: headcountMax }, (_, i) => i + 1),
    [headcountMax]
  );
  const initialDuration = snapDurationToSlotInterval(
    treatment?.quantityUnit === "minute"
      ? treatment.quantityValue
      : defaultSlotMinutes,
    slotIntervalMinutes
  );

  const isChild = Boolean(treatment?.parentId);
  const guestCountInputAvailable =
    isChild &&
    parentMenu != null &&
    parseQuantityUnit(parentMenu.quantity_unit) === "headcount" &&
    (parentMenu.quantity_value ?? 1) === 1;
  const maxAdditionalGuests = maxAdditionalGuestsFromSettings(headcountLimitSettings);

  const [name, setName] = useState<string>(treatment?.name || "");
  const [description, setDescription] = useState<string>(treatment?.description || "");
  const [allowsGuestCountInput, setAllowsGuestCountInput] = useState<boolean>(
    treatment?.allowsGuestCountInput ?? false
  );
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>(() => {
    if (treatment?.allowsGuestCountInput) return "none";
    return treatment ? parseQuantityUnit(treatment.quantityUnit) : isChild ? "none" : "minute";
  });
  const [quantityValue, setQuantityValue] = useState<number>(
    treatment?.quantityUnit === "headcount" && !treatment?.allowsGuestCountInput
      ? Math.min(Math.max(treatment.quantityValue ?? 1, 1), headcountMax)
      : initialDuration
  );
  const [priceYenInput, setPriceYenInput] = useState(() =>
    formatAdminIntegerField(mode, treatment?.priceYen)
  );

  const guestCountMode = isChild && allowsGuestCountInput;
  const parsedPriceYen = parseAdminNonNegativeInteger(priceYenInput);
  const siblings = siblingChildren ?? [];
  const siblingHasGuestCount = siblings.some((sibling) => sibling.allows_guest_count_input);
  const siblingHasMinute = siblings.some(
    (sibling) => parseQuantityUnit(sibling.quantity_unit) === "minute"
  );
  const minuteUnitBlocked = isChild && siblingHasGuestCount;
  const guestCountBlockedByMinuteSibling = isChild && siblingHasMinute && !allowsGuestCountInput;
  const siblingUnitError = isChild
    ? validateGuestCountSiblingUnit(
        allowsGuestCountInput,
        guestCountMode ? "none" : quantityUnit,
        siblings
      )
    : null;

  const isValid = (() => {
    if (!name.trim()) return false;
    if (name.trim().length > INPUT_MAX_LENGTH.treatment.name) return false;
    if (description.length > INPUT_MAX_LENGTH.treatment.description) return false;
    if (parsedPriceYen == null) return false;
    if (siblingUnitError) return false;
    if (guestCountMode) return guestCountInputAvailable;
    if (quantityUnit === "minute" && quantityValue < 1) return false;
    if (quantityUnit === "headcount" && (quantityValue < 1 || quantityValue > headcountMax)) return false;
    return true;
  })();

  const handleGuestCountInputToggle = (enabled: boolean) => {
    if (enabled && (!guestCountInputAvailable || siblingHasMinute)) return;
    setAllowsGuestCountInput(enabled);
    if (enabled) {
      setQuantityUnit("none");
    }
  };

  const handleUnitChange = (next: QuantityUnit) => {
    if (guestCountMode) return;
    if (next === "headcount" && !headcountEnabled) return;
    if (next === "minute" && minuteUnitBlocked) return;
    setQuantityUnit(next);
    if (next === "minute") {
      setQuantityValue(snapDurationToSlotInterval(quantityValue, slotIntervalMinutes));
    }
    if (next === "headcount") {
      if (quantityValue < 1) setQuantityValue(1);
      if (quantityValue > headcountMax) setQuantityValue(headcountMax);
    }
  };

  const handleSubmit = async () => {
    if (!isValid || parsedPriceYen == null) return;

    onClose();

    const formattedDescription = formatTreatmentDescription(description);
    const effectiveUnit = guestCountMode ? "none" : quantityUnit;
    await onSubmit({
      id: treatment?.id,
      name: name.trim(),
      description: formattedDescription,
      quantityUnit: effectiveUnit,
      quantityValue: effectiveUnit === "none" ? null : quantityValue,
      slotDurationMinutes: null,
      priceYen: parsedPriceYen,
      parentId: treatment?.parentId ?? null,
      parentName: treatment?.parentName,
      allowsGuestCountInput: isChild ? allowsGuestCountInput : false
    });
  };

  return (
    <Modal
      title={
        mode === "create"
          ? treatment?.parentId
            ? "子オプション追加"
            : "メニュー追加"
          : treatment?.parentId
            ? "子オプション編集"
            : "メニュー編集"
      }
      onClose={onClose}
      disableEscape={false}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            ❌ キャンセル
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!isValid}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            💾 保存
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        {treatment?.parentId ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
            親メニュー: <span className="font-semibold text-slate-800">{treatment.parentName || "—"}</span>
            {parentMenu ? (
              <p className="mt-1 text-xs text-slate-500">
                {guestCountInputAvailable
                  ? "親は人数1人です。下の「追加人数」オプションで、予約時に合計人数を入力できます。"
                  : "追加人数を予約時に聞くには、親メニューを単位「人数」かつ1人に設定してください。"}
              </p>
            ) : null}
          </div>
        ) : null}
        <Field label="商品名（必須）">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={INPUT_MAX_LENGTH.treatment.name}
            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
        </Field>
        <Field label="商品の概要（必須）">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={INPUT_MAX_LENGTH.treatment.description}
            rows={4}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
        </Field>

        {isChild ? (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
              <label
              className={[
                "flex items-start gap-3",
                guestCountInputAvailable && !guestCountBlockedByMinuteSibling
                  ? "cursor-pointer"
                  : "cursor-not-allowed opacity-60"
              ].join(" ")}
            >
              <input
                type="checkbox"
                checked={allowsGuestCountInput}
                disabled={!guestCountInputAvailable || guestCountBlockedByMinuteSibling}
                onChange={(e) => handleGuestCountInputToggle(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              <span className="text-sm text-slate-800">
                <span className="font-semibold">予約時に追加来店人数を入力させる</span>
                <span className="mt-1 block text-xs font-normal text-slate-600">
                  親1人分に加え、顧客が 0〜{maxAdditionalGuests} 人を選びます（合計 = 1 + 追加）。
                  このモードでは子の単位は「無」で、人数をメニューに固定しません。
                </span>
              </span>
            </label>
            {guestCountBlockedByMinuteSibling ? (
              <p className="text-xs text-slate-600">
                単位「分」の子があるため、追加人数入力は使えません。一緒に付けられる子は単位「無」だけです。
              </p>
            ) : null}
            {siblingUnitError && allowsGuestCountInput ? (
              <p className="text-xs text-red-600" role="alert">
                {siblingUnitError}
              </p>
            ) : null}
          </div>
        ) : null}

        {!guestCountMode ? (
          <>
            <Field label="単位">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { value: "minute" as const, label: "分", disabled: minuteUnitBlocked },
                    {
                      value: "headcount" as const,
                      label: "人数",
                      disabled: !headcountEnabled || isChild
                    },
                    { value: "none" as const, label: "無" }
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleUnitChange(option.value)}
                    disabled={"disabled" in option && option.disabled}
                    className={[
                      "inline-flex h-9 items-center justify-center rounded-xl border px-4 text-sm font-medium shadow-sm",
                      quantityUnit === option.value
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                      "disabled" in option && option.disabled
                        ? "cursor-not-allowed opacity-40 hover:bg-white"
                        : ""
                    ].join(" ")}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {minuteUnitBlocked ? (
                <p className="mt-2 text-xs text-slate-600">
                  追加人数入力の子があるため、単位「分」は選べません。別の子は単位「無」で追加できます。
                </p>
              ) : null}
              {siblingUnitError && quantityUnit === "minute" ? (
                <p className="mt-2 text-xs text-red-600" role="alert">
                  {siblingUnitError}
                </p>
              ) : null}
              {isChild ? (
                <p className="mt-2 text-xs text-slate-500">
                  子オプションで固定の人数ラベル（2人メニューなど）を付けたい場合は親メニュー側で人数を設定してください。子では「追加人数」チェックを使うか、分・無を選びます。
                </p>
              ) : null}
              {!headcountEnabled && !isChild ? (
                <p className="mt-2 text-xs text-slate-500">
                  単位「人数」を使うには、店の営業情報で「時間毎」の上限数を設定してください。
                </p>
              ) : null}
            </Field>

            {quantityUnit === "minute" ? (
              <Field label="施術時間（分）">
                <select
                  value={snapDurationToSlotInterval(quantityValue, slotIntervalMinutes)}
                  onChange={(e) => setQuantityValue(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                >
                  {durationOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}分
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  店の営業情報の予約枠の刻み（{slotIntervalMinutes}分）に合わせた選択肢です。
                </p>
              </Field>
            ) : null}

            {quantityUnit === "headcount" && !isChild ? (
              <Field label="人数">
                <select
                  value={quantityValue}
                  onChange={(e) => setQuantityValue(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                >
                  {headcountOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}人
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  1〜{headcountMax}人（時間毎の予約上限に連動）。所要時間は店舗デフォルト（{defaultSlotMinutes}分）を使用します。
                </p>
              </Field>
            ) : null}

            {quantityUnit === "none" ? (
              <p className="text-xs text-slate-500">
                所要時間は店舗デフォルト（{defaultSlotMinutes}分）を使用します。「店の営業情報」の「予約の数上限」内で変更できます。
              </p>
            ) : null}
          </>
        ) : (
          <>
            <Field label="単位">
              <div
                className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm font-medium text-slate-600"
                aria-readonly
              >
                無（追加人数入力）
              </div>
              <p className="mt-1 text-xs text-slate-500">
                「予約時に追加来店人数を入力させる」が有効のため、単位は変更できません。顧客予約画面で追加人数を選択します。
              </p>
            </Field>
          </>
        )}

        <Field label="価格（円）">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={priceYenInput}
            onChange={(e) => setPriceYenInput(sanitizeAdminIntegerInput(e.target.value))}
            placeholder="例: 2000"
            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
        </Field>
      </div>
    </Modal>
  );
}

export function treatmentFormToDbPayload(
  treatment: TreatmentFormValues,
  defaultSlotMinutes: number
) {
  return buildTreatmentDbFields({
    quantityUnit: treatment.quantityUnit,
    quantityValue: treatment.quantityValue,
    slotDurationMinutes: treatment.slotDurationMinutes,
    defaultSlotMinutes
  });
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block">
      <div className="mb-1 text-xs font-semibold text-slate-600">{label}</div>
      {children}
    </div>
  );
}
