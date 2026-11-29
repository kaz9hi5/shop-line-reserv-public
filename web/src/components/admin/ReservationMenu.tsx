"use client";

import { useEffect, useRef, useState } from "react";
import type { AdminReservation } from "@/components/admin/reservationTypes";

export function ReservationMenu({
  reservation,
  onViewDetail
}: {
  reservation: AdminReservation;
  onViewDetail: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<"bottom" | "top">("bottom");
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      
      // Calculate menu position based on available space
      if (buttonRef.current) {
        const buttonRect = buttonRef.current.getBoundingClientRect();
        const viewportHeight = window.innerHeight;
        const spaceBelow = viewportHeight - buttonRect.bottom;
        const spaceAbove = buttonRect.top;
        const menuHeight = 50; // Approximate menu height (1 item * ~50px each)
        
        // If there's not enough space below but enough space above, show menu above
        if (spaceBelow < menuHeight && spaceAbove > menuHeight) {
          setMenuPosition("top");
        } else {
          setMenuPosition("bottom");
        }
      }
      
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }
  }, [isOpen]);

  const handleViewDetail = () => {
    setIsOpen(false);
    onViewDetail();
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(!isOpen);
        }}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400/50"
        aria-label="メニューを開く"
        aria-expanded={isOpen}
      >
        <IconMenu className="h-5 w-5" />
      </button>

      {isOpen && (
        <div className={[
          "absolute right-0 z-50 min-w-[160px] rounded-xl bg-white shadow-lg ring-1 ring-slate-200/70",
          menuPosition === "top" ? "bottom-9" : "top-9"
        ].join(" ")}>
          <div className="py-1">
            <button
              type="button"
              onClick={handleViewDetail}
              className="w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
            >
              詳細を見る
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function IconMenu({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="6" r="1.5" fill="currentColor" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <circle cx="12" cy="18" r="1.5" fill="currentColor" />
    </svg>
  );
}
