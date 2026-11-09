"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UnidIcon } from "@/components/shared/unid-icon";

type GlossaryEntry = {
  term: string;
  definition: string;
  unid?: boolean;
};

type GlossaryCategory = {
  category: string;
  entries: GlossaryEntry[];
};

const GLOSSARY: GlossaryCategory[] = [
  {
    category: "Pricing",
    entries: [
      {
        term: "Daily Avg",
        definition:
          "The average listing price for the current day, calculated using the middle 80% of listings (the top and bottom 10% are trimmed to remove outliers). This is the primary price benchmark for gear items.",
      },
      {
        term: "30d Avg",
        definition:
          "The 30-day rolling average price, also using the mid-80% trimmed method. Used as a longer-term reference point.",
      },
      {
        term: "Recent Lowest",
        definition: "The lowest price among currently active listings.",
      },
      {
        term: "Rec. (Recommended)",
        definition:
          "An estimated fair price for a specific listing, calculated from a statistical model based on the item's individual stat rolls. Compares the listing price to what similar rolls have sold for.",
      },
      {
        term: "Unid Avg / Unid Avg 80%",
        unid: true,
        definition:
          "Average price specifically for unidentified versions of items. Since unidentified items have unknown stats, they typically trade at a discount compared to identified items.",
      },
    ],
  },
  {
    category: "Item Stats",
    entries: [
      {
        term: "Roll %",
        definition:
          "How well an item's stats rolled compared to the possible range, from 0% (worst) to 100% (best). Each stat on gear is randomly rolled when identified — higher rolls mean better stats and usually higher prices.",
      },
      {
        term: "Overall Roll",
        definition:
          "The weighted average of all stat roll percentages on an item. A single number summarizing the item's overall quality.",
      },
      {
        term: "Reroll Count (×N)",
        definition:
          'How many times an item has been re-identified. Each reroll randomizes the stats again. Shown as "×1", "×2", etc. next to the roll percentage.',
      },
      {
        term: "Unidentified",
        unid: true,
        definition:
          "An item that hasn't been identified yet. Its stats are unknown, so it trades at a flat rate rather than being priced by roll quality.",
      },
      {
        term: "Shiny",
        definition:
          "A rare variant of an item with a unique bonus stat. Shiny items usually command a significant price premium.",
      },
    ],
  },
  {
    category: "Market Metrics",
    entries: [
      {
        term: "Volatility Index",
        definition:
          "A 0–100 scale measuring how much an item's price fluctuates. Low (<25) means stable prices, moderate (25–75) means some movement, and high (>75) means prices swing widely. Based on day-to-day changes in the lowest listed price.",
      },
      {
        term: "Trend (Rising / Falling / Stable)",
        definition:
          "The price direction over the past 30 days. Rising means recent prices are more than 10% above the older average; falling means more than 10% below.",
      },
      {
        term: "Roll Correlation (R / R²)",
        definition:
          "A statistical measure of how strongly an item's roll quality predicts its price. R² closer to 1.0 means rolls are a very reliable predictor; closer to 0 means price depends on other factors.",
      },
      {
        term: "Price Model",
        definition:
          'The statistical model tier used for price predictions. "Per-Item" means the model is trained on this specific item\'s listing data. "Category" means it uses data from similar items in the same category. "Global Fallback" is a general model used when not enough data exists.',
      },
    ],
  },
  {
    category: "Currency",
    entries: [
      {
        term: "E (Emerald)",
        definition: "The base currency unit in Wynncraft.",
      },
      {
        term: "EB (Emerald Block)",
        definition: "Worth 64 Emeralds.",
      },
      {
        term: "LE (Liquid Emerald)",
        definition: "Worth 64 Emerald Blocks, or 4,096 Emeralds.",
      },
      {
        term: "STK (Stack of LE)",
        definition: "Worth 64 Liquid Emeralds, or 262,144 Emeralds.",
      },
      {
        term: "Composite",
        definition:
          "Displays prices broken down into STK + LE + EB + E components, like a mixed-unit representation.",
      },
      {
        term: "USD Conversion",
        definition:
          "All USD values are estimates based on the market price of Silverbull Share, a tradeable in-game item. The conversion rate is approximate and for reference only.",
      },
    ],
  },
];

interface GlossaryDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function GlossaryDialog(props: GlossaryDialogProps = {}) {
  const isControlled = props.open !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const open = isControlled ? props.open! : internalOpen;
  const setOpen = isControlled
    ? (props.onOpenChange ?? (() => undefined))
    : setInternalOpen;
  const [search, setSearch] = useState("");

  const normalizedSearch = search.trim().toLowerCase();

  const filteredGlossary = useMemo(() => {
    if (!normalizedSearch) {
      return GLOSSARY;
    }

    return GLOSSARY.flatMap((group) => {
      const entries = group.entries.filter(
        (entry) =>
          entry.term.toLowerCase().includes(normalizedSearch) ||
          entry.definition.toLowerCase().includes(normalizedSearch),
      );
      return entries.length > 0 ? [{ ...group, entries }] : [];
    });
  }, [normalizedSearch]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled && (
        <DialogTrigger asChild>
          <Button variant="secondary" size="icon" className="size-9 border" aria-label="Glossary">
            <Image
              src="/category-icons/glossary.png"
              alt=""
              width={20}
              height={20}
              className="size-5 object-contain [image-rendering:pixelated]"
              aria-hidden="true"
            />
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Glossary</DialogTitle>
          <DialogDescription>Common terms and metrics used across the site.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search terms..."
            aria-label="Search glossary terms"
          />
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            {filteredGlossary.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matching terms</p>
            ) : (
              <div className="space-y-6">
                {filteredGlossary.map((group) => (
                  <section key={group.category} className="space-y-3">
                    <h3 className="border-b pb-2 text-sm font-semibold text-foreground">
                      <Badge variant="secondary">{group.category}</Badge>
                    </h3>
                    <div className="space-y-3">
                      {group.entries.map((entry) => (
                        <p key={entry.term} className="text-sm text-muted-foreground">
                          <strong className="inline-flex items-center gap-1 font-medium text-foreground">
                            {entry.unid ? <UnidIcon /> : null}
                            {entry.term}
                          </strong>{" "}
                          —{" "}
                          {entry.definition}
                        </p>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
