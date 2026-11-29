"use client";

import { createContext, useContext, useState, useCallback, useEffect } from "react";
import {
  isTreatmentSelectionComplete,
  migrateLegacyTreatmentId,
  type TreatmentSelectionEntry
} from "@/lib/treatment-selection";

export type { TreatmentSelectionEntry };

export interface ReservationState {
  lineUserId: string;
  customerToken?: string;
  /** @deprecated 互換用。新規は treatmentSelection を使用 */
  treatmentId?: string;
  treatmentSelection?: TreatmentSelectionEntry[];
  date?: string; // YYYY-MM-DD
  time?: string; // HH:mm
  userName?: string;
  /** 名前確認で取得した LINE 表示名。セッション互換用 */
  lineDisplayName?: string;
  /** 予約変更中の予約 ID。未設定のときは新規予約 */
  changingReservationId?: string;
  /** 変更リンクの cancel_token */
  changeCancelToken?: string;
  timestamp: number;
}

interface ReservationContextType {
  state: ReservationState;
  updateState: (updates: Partial<ReservationState>) => void;
  clearState: () => void;
  isComplete: boolean;
}

const ReservationContext = createContext<ReservationContextType | undefined>(undefined);

const STORAGE_KEY = "reservation_state";
const STATE_EXPIRY_MS = 30 * 60 * 1000;

function normalizeReservationState(parsed: ReservationState): ReservationState {
  if (!parsed.treatmentSelection && parsed.treatmentId) {
    return {
      ...parsed,
      treatmentSelection: migrateLegacyTreatmentId(parsed.treatmentId)
    };
  }
  return parsed;
}

export function ReservationProvider({
  children,
  initialLineUserId,
  initialCustomerToken
}: {
  children: React.ReactNode;
  initialLineUserId: string;
  initialCustomerToken?: string;
}) {
  const [state, setState] = useState<ReservationState>(() => {
    if (typeof window !== "undefined") {
      const stored = sessionStorage.getItem(STORAGE_KEY);
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as ReservationState;
          const now = Date.now();
          if (parsed.timestamp && now - parsed.timestamp < STATE_EXPIRY_MS) {
            if (parsed.lineUserId === initialLineUserId) {
              return normalizeReservationState(parsed);
            }
          }
        } catch {
          // ignore parse errors
        }
      }
    }
    return {
      lineUserId: initialLineUserId,
      customerToken: initialCustomerToken,
      timestamp: Date.now()
    };
  });

  const saveToStorage = useCallback((newState: ReservationState) => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(newState));
    }
  }, []);

  const updateState = useCallback(
    (updates: Partial<ReservationState>) => {
      setState((prev) => {
        const newState = normalizeReservationState({
          ...prev,
          ...updates,
          timestamp: Date.now()
        });
        if (updates.treatmentSelection) {
          newState.treatmentId = updates.treatmentSelection[0]?.parentId;
        }
        saveToStorage(newState);
        return newState;
      });
    },
    [saveToStorage]
  );

  const clearState = useCallback(() => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(STORAGE_KEY);
    }
    setState({
      lineUserId: initialLineUserId,
      customerToken: initialCustomerToken,
      timestamp: Date.now()
    });
  }, [initialLineUserId, initialCustomerToken]);

  const isComplete = Boolean(
    isTreatmentSelectionComplete(state.treatmentSelection) && state.date && state.time
  );

  return (
    <ReservationContext.Provider
      value={{
        state,
        updateState,
        clearState,
        isComplete
      }}
    >
      {children}
    </ReservationContext.Provider>
  );
}

export function useReservation() {
  const context = useContext(ReservationContext);
  if (!context) {
    throw new Error("useReservation must be used within ReservationProvider");
  }
  return context;
}
