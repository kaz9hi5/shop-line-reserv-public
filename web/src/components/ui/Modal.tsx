"use client";

import { useEffect } from "react";

export function Modal({
  title,
  children,
  onClose,
  footer,
  disableEscape,
  hideCloseButton,
  size = "md",
  fill = false,
  scrollBody = true
}: {
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  disableEscape?: boolean;
  hideCloseButton?: boolean;
  /** md: 従来幅。lg: 予約作成のように横に広げるダイアログ */
  size?: "md" | "lg";
  /** 高さを画面の 90% に固定し、中の段が残り高さを使えるようにする */
  fill?: boolean;
  /** false のとき本文はスクロールせず、子がスクロール領域を持つ */
  scrollBody?: boolean;
}) {
  useEffect(() => {
    if (disableEscape) return;
    
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, disableEscape]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <button
        type="button"
        aria-label="閉じる"
        onClick={onClose}
        className="absolute inset-0 bg-black/40"
      />

      <div
        className={[
          "relative flex w-full flex-col overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/10",
          size === "lg" ? "max-w-4xl" : "max-w-xl",
          fill ? "h-[90vh] max-h-[90vh]" : "max-h-[90vh]"
        ].join(" ")}
      >
        {title ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-4">
            <div className="text-sm font-semibold text-slate-900">{title}</div>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            )}
          </div>
        ) : null}

        <div
          className={
            scrollBody
              ? "min-h-0 flex-1 overflow-y-auto px-5 py-4"
              : "flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4"
          }
        >
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 border-t border-slate-200/70 bg-slate-50/60 px-5 py-4">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}


