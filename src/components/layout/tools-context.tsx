"use client";

import {
  createContext,
  use,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/lib/use-media-query";
import { SilverbullPriceDialog } from "@/components/tools/silverbull-price-dialog";
import { WynnbuilderImportDialogContent } from "@/components/wynnbuilder/wynnbuilder-import";

interface ToolsContextValue {
  openWynnbuilder: () => void;
  openSilverbull: () => void;
}

const ToolsContext = createContext<ToolsContextValue | null>(null);

/**
 * Provides shared tool-dialog state so tool buttons rendered anywhere in the
 * tree (sidebar, hamburger menu, etc.) can open the same dialog instances.
 * The dialogs live at the provider level so they survive when their trigger's
 * parent (e.g. a closing menu drawer) unmounts.
 */
export function ToolsProvider({ children }: { children: ReactNode }) {
  const [wynnbuilderOpen, setWynnbuilderOpen] = useState(false);
  const [silverbullOpen, setSilverbullOpen] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const openWynnbuilder = useCallback(() => setWynnbuilderOpen(true), []);
  const openSilverbull = useCallback(() => setSilverbullOpen(true), []);

  const value = useMemo<ToolsContextValue>(
    () => ({ openWynnbuilder, openSilverbull }),
    [openWynnbuilder, openSilverbull]
  );

  return (
    <ToolsContext.Provider value={value}>
      {children}
      {isDesktop ? (
        <Dialog open={wynnbuilderOpen} onOpenChange={setWynnbuilderOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Wynnbuilder Import</DialogTitle>
              <DialogDescription>
                Decode a build and map items to market prices.
              </DialogDescription>
            </DialogHeader>
            {wynnbuilderOpen && <WynnbuilderImportDialogContent />}
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer open={wynnbuilderOpen} onOpenChange={setWynnbuilderOpen}>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Wynnbuilder Import</DrawerTitle>
              <DrawerDescription>
                Decode a build link and map items to market prices without leaving the
                page.
              </DrawerDescription>
            </DrawerHeader>
            <div className="max-h-[70vh] overflow-y-auto px-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]">
              {wynnbuilderOpen && <WynnbuilderImportDialogContent />}
            </div>
          </DrawerContent>
        </Drawer>
      )}
      <SilverbullPriceDialog
        open={silverbullOpen}
        onOpenChange={setSilverbullOpen}
      />
    </ToolsContext.Provider>
  );
}

export function useTools(): ToolsContextValue {
  const ctx = use(ToolsContext);
  if (!ctx) {
    // Soft-fallback noop so the buttons don't throw if rendered outside the
    // provider during partial-render edge cases. Should never hit in normal use.
    return {
      openWynnbuilder: () => undefined,
      openSilverbull: () => undefined,
    };
  }
  return ctx;
}
