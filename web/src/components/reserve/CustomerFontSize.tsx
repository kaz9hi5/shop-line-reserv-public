"use client";

import { createContext, useContext, useState } from "react";

export type CustomerFontSize = "standard" | "large";

type CustomerFontSizeContextValue = {
  fontSize: CustomerFontSize;
  setFontSize: (fontSize: CustomerFontSize) => void;
};

const CustomerFontSizeContext = createContext<CustomerFontSizeContextValue | null>(null);

/** 予約操作中のメモリだけ。セッションストレージや DB には書かない。 */
export function CustomerFontSizeProvider({ children }: { children: React.ReactNode }) {
  const [fontSize, setFontSize] = useState<CustomerFontSize>("standard");

  return (
    <CustomerFontSizeContext.Provider value={{ fontSize, setFontSize }}>
      <div className={fontSize === "large" ? "customer-font-large" : undefined}>{children}</div>
    </CustomerFontSizeContext.Provider>
  );
}

function useCustomerFontSize(): CustomerFontSizeContextValue {
  const value = useContext(CustomerFontSizeContext);
  if (!value) {
    throw new Error("useCustomerFontSize must be used within CustomerFontSizeProvider");
  }
  return value;
}

const OPTIONS: { value: CustomerFontSize; label: string }[] = [
  { value: "standard", label: "標準" },
  { value: "large", label: "大きめ" }
];

export function CustomerFontSizePicker() {
  const { fontSize, setFontSize } = useCustomerFontSize();

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <p id="customer-font-size-label" className="text-sm font-semibold text-slate-900">
        文字の大きさ
      </p>
      <p className="mt-1 text-xs text-slate-500">この予約のあいだだけ変わります。</p>
      <div
        role="radiogroup"
        aria-labelledby="customer-font-size-label"
        className="mt-3 grid grid-cols-2 gap-2"
      >
        {OPTIONS.map((option) => {
          const selected = fontSize === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setFontSize(option.value)}
              className={[
                "rounded-xl px-3 py-3 font-semibold transition",
                option.value === "large" ? "text-base" : "text-sm",
                selected
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              ].join(" ")}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
