"use client";

import { createContext, use, useCallback, useMemo, useSyncExternalStore, ReactNode } from "react";
import {
  FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
  usdPerEmeraldFromSharePrice,
} from "@/lib/silverbull-rates";
import type { CurrencyType, EmeraldUnit } from "@/lib/currency-utils";

export type { CurrencyType, EmeraldUnit } from "@/lib/currency-utils";

interface CurrencyContextType {
  currency: CurrencyType;
  emeraldUnit: EmeraldUnit;
  emeraldsPerSilverbullShare: number;
  silverbullSharePriceUpdatedAt: string | null;
  usdPerEmerald: number;
  setCurrency: (currency: CurrencyType) => void;
  setEmeraldUnit: (unit: EmeraldUnit) => void;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

// Custom storage event system for same-window updates
const storageListeners = new Set<() => void>();

function subscribeToStorage(callback: () => void) {
  storageListeners.add(callback);
  // Also listen to cross-tab storage events
  if (typeof window !== "undefined") {
    window.addEventListener("storage", callback);
  }
  return () => {
    storageListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", callback);
    }
  };
}

function notifyStorageListeners() {
  storageListeners.forEach((callback) => callback());
}

function getCurrencySnapshot(): CurrencyType {
  if (typeof window === "undefined") return "emeralds";
  return (localStorage.getItem("currency") as CurrencyType) || "emeralds";
}

function getEmeraldUnitSnapshot(): EmeraldUnit {
  if (typeof window === "undefined") return "COMP";
  return (localStorage.getItem("emeraldUnit") as EmeraldUnit) || "COMP";
}

export function CurrencyProvider({
  children,
  emeraldsPerSilverbullShare = FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
  silverbullSharePriceUpdatedAt = null,
}: {
  children: ReactNode;
  emeraldsPerSilverbullShare?: number;
  silverbullSharePriceUpdatedAt?: string | null;
}) {
  // Use useSyncExternalStore for proper SSR hydration with localStorage
  const currency = useSyncExternalStore<CurrencyType>(
    subscribeToStorage,
    getCurrencySnapshot,
    () => "emeralds" as CurrencyType // Server snapshot
  );

  const emeraldUnit = useSyncExternalStore<EmeraldUnit>(
    subscribeToStorage,
    getEmeraldUnitSnapshot,
    () => "COMP" as EmeraldUnit // Server snapshot
  );

  // Wrap setters to persist to localStorage
  const setCurrency = useCallback((value: CurrencyType) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("currency", value);
    }
    // Notify listeners for same-window updates
    notifyStorageListeners();
  }, []);

  const setEmeraldUnit = useCallback((value: EmeraldUnit) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("emeraldUnit", value);
    }
    // Notify listeners for same-window updates
    notifyStorageListeners();
  }, []);

  const usdPerEmerald = usdPerEmeraldFromSharePrice(emeraldsPerSilverbullShare);
  const contextValue = useMemo(
    () => ({
      currency,
      emeraldUnit,
      emeraldsPerSilverbullShare,
      silverbullSharePriceUpdatedAt,
      usdPerEmerald,
      setCurrency,
      setEmeraldUnit,
    }),
    [
      currency,
      emeraldUnit,
      emeraldsPerSilverbullShare,
      setCurrency,
      setEmeraldUnit,
      silverbullSharePriceUpdatedAt,
      usdPerEmerald,
    ]
  );

  return (
    <CurrencyContext.Provider value={contextValue}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = use(CurrencyContext);
  if (!context) {
    throw new Error("useCurrency must be used within CurrencyProvider");
  }
  return context;
}
