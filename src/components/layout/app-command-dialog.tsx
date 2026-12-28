"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type { ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTools } from "@/components/layout/tools-context";
import { ItemIcon } from "@/components/item/item-icon";
import { getItemCategory } from "@/lib/item-categories";
import { trackEvent } from "@/lib/analytics";
import { signInEnabled } from "@/lib/auth-dialog-events";
import { useRecentItemVisits, type RecentItemVisit } from "@/lib/recent-item-visits";
import { cn, getItemImageUrl, getRarityBorderClass, getRarityTextClass } from "@/lib/utils";

type SearchItem = {
  id: number | string;
  name: string;
  rarity: string | null;
  type: string | null;
  icon_format: string | null;
  icon_value: string | null;
};

type CommandItemSummary = Pick<
  SearchItem,
  "name" | "rarity" | "type" | "icon_format" | "icon_value"
>;

type CommandAction = {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: ReactNode;
  run: () => void;
};

interface CommandSearchState {
  query: string;
  items: SearchItem[];
  isSearchingItems: boolean;
}

type CommandSearchAction =
  | { type: "query"; value: string }
  | { type: "search-reset" }
  | { type: "search-loading"; value: boolean }
  | { type: "search-results"; items: SearchItem[] }
  | { type: "search-error" };

const initialCommandSearchState: CommandSearchState = {
  query: "",
  items: [],
  isSearchingItems: false,
};

function commandSearchReducer(
  state: CommandSearchState,
  action: CommandSearchAction
): CommandSearchState {
  if (action.type === "query") return { ...state, query: action.value };
  if (action.type === "search-reset") return { ...state, items: [], isSearchingItems: false };
  if (action.type === "search-loading") {
    return { ...state, isSearchingItems: action.value };
  }
  if (action.type === "search-results") return { ...state, items: action.items };
  if (action.type === "search-error") return { ...state, items: [] };
  return state;
}

interface AppCommandDialogProps {
  open: boolean;
  openSource?: string;
  onOpenChange: (open: boolean, source?: string) => void;
}

const MIN_ITEM_SEARCH_CHARS = 2;
const MAX_VISIBLE_ITEMS = 4;

export function AppCommandDialog({
  open,
  openSource = "unknown",
  onOpenChange,
}: AppCommandDialogProps) {
  const router = useRouter();
  const { openWynnbuilder, openSilverbull } = useTools();
  const recentItemVisits = useRecentItemVisits(5);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemSearchControllerRef = useRef<AbortController | null>(null);
  const itemSearchTimeoutRef = useRef<number | null>(null);
  const [searchState, dispatchSearch] = useReducer(
    commandSearchReducer,
    initialCommandSearchState
  );
  const { query, items, isSearchingItems } = searchState;

  const close = () => onOpenChange(false);

  const cancelItemSearch = useCallback(() => {
    if (itemSearchTimeoutRef.current !== null) {
      window.clearTimeout(itemSearchTimeoutRef.current);
      itemSearchTimeoutRef.current = null;
    }

    itemSearchControllerRef.current?.abort();
    itemSearchControllerRef.current = null;
  }, []);

  const searchItems = useCallback(
    (nextQuery: string) => {
      const trimmed = nextQuery.trim();
      cancelItemSearch();

      if (trimmed.length < MIN_ITEM_SEARCH_CHARS) {
        dispatchSearch({ type: "search-reset" });
        return;
      }

      const controller = new AbortController();
      itemSearchControllerRef.current = controller;

      itemSearchTimeoutRef.current = window.setTimeout(async () => {
        dispatchSearch({ type: "search-loading", value: true });

        try {
          const response = await fetch(`/api/items?search=${encodeURIComponent(trimmed)}`, {
            signal: controller.signal,
          });

          if (!response.ok) {
            throw new Error("Item search failed");
          }

          const data = (await response.json()) as SearchItem[];
          dispatchSearch({ type: "search-results", items: data.slice(0, MAX_VISIBLE_ITEMS) });
        } catch (error) {
          if (!controller.signal.aborted) {
            console.error("Failed to search command items:", error);
            dispatchSearch({ type: "search-error" });
          }
        } finally {
          if (!controller.signal.aborted) {
            dispatchSearch({ type: "search-loading", value: false });
          }
        }
      }, 160);
    },
    [cancelItemSearch]
  );

  const handleQueryChange = useCallback(
    (nextQuery: string) => {
      dispatchSearch({ type: "query", value: nextQuery });
      searchItems(nextQuery);
    },
    [searchItems]
  );

  const actions = useMemo<CommandAction[]>(
    () => [
      {
        id: "page-market",
        label: "Market",
        description: "Browse live trade market listings",
        keywords: ["home", "items", "trade", "search"],
        icon: (
          <Image
            src="/category-icons/market.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        ),
        run: () => router.push("/"),
      },
      {
        id: "page-lootpools",
        label: "Loot Run Pools",
        description: "View the current loot run pool rotation",
        keywords: ["loot", "pool", "mythic"],
        icon: (
          <Image
            src="/category-icons/lootrun.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        ),
        run: () => router.push("/lootpools"),
      },
      {
        id: "page-raidpools",
        label: "Raid Pools",
        description: "View the current raid pool rotation",
        keywords: ["raid", "pool"],
        icon: (
          <Image
            src="/category-icons/raid.webp"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        ),
        run: () => router.push("/raidpools"),
      },
      {
        id: "tool-wynnbuilder",
        label: "Wynnbuilder",
        description: "Decode and price a Wynnbuilder build",
        keywords: ["build", "import", "decoder", "tool"],
        icon: (
          <Image
            src="/category-icons/wynnbuilder.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        ),
        run: openWynnbuilder,
      },
      {
        id: "page-wynnbuilder-builds",
        label: "My Wynnbuilder builds",
        description: "View and reprice imported builds",
        keywords: ["build", "history", "saved", "imported"],
        icon: (
          <Image
            src="/category-icons/wynnbuilder.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        ),
        run: () => router.push("/wynnbuilder/builds"),
      },
      {
        id: "tool-silverbull",
        label: "Silverbull price",
        description: "Open the Silverbull share price tool",
        keywords: ["currency", "emerald", "conversion", "tool"],
        icon: (
          <Image
            src="/emerald/silverbull_share.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        ),
        run: openSilverbull,
      },
      ...(signInEnabled
        ? [
            {
              id: "settings-profile",
              label: "Profile settings",
              description: "Open account and Wynncraft profile settings",
              keywords: ["account", "auth", "login", "settings"],
              icon: (
                <Image
                  src="/category-icons/user.png"
                  alt=""
                  width={20}
                  height={20}
                  className="size-5 object-contain [image-rendering:pixelated]"
                  aria-hidden="true"
                />
              ),
              run: () => router.push("/?profile=1"),
            },
          ]
        : []),
    ],
    [openSilverbull, openWynnbuilder, router]
  );

  const normalizedQuery = query.trim().toLowerCase();
  const filteredRecentItemVisits = useMemo(() => {
    if (!normalizedQuery) return recentItemVisits;

    return recentItemVisits.filter((item) =>
      [item.name, item.rarity, item.type]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [normalizedQuery, recentItemVisits]);

  const filteredActions = useMemo(() => {
    if (!normalizedQuery) {
      return actions;
    }

    return actions.filter((action) => {
      const haystack = [
        action.label,
        action.description,
        ...action.keywords,
      ].join(" ").toLowerCase();

      return haystack.includes(normalizedQuery);
    });
  }, [actions, normalizedQuery]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(true, "keyboard");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onOpenChange]);

  useEffect(() => {
    if (!open) {
      cancelItemSearch();
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- Closing the dialog aborts any hidden item search and clears its loading flag.
      dispatchSearch({ type: "search-loading", value: false });
      return;
    }

    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [cancelItemSearch, open]);

  useEffect(() => cancelItemSearch, [cancelItemSearch]);

  const runAction = (action: CommandAction) => {
    trackEvent(
      "command_menu_action_selected",
      {
        action_id: action.id,
        action_type: action.id.split("-")[0] ?? "unknown",
        has_query: query.trim().length > 0,
        source: openSource,
      }
    );
    close();
    action.run();
  };

  const openItem = (item: CommandItemSummary) => {
    trackEvent(
      "command_menu_item_selected",
      {
        item_name: item.name,
        item_rarity: item.rarity ?? null,
        item_type: item.type ?? null,
        has_query: query.trim().length > 0,
        source: openSource,
      }
    );
    close();
    router.push(`/items/${encodeURIComponent(item.name)}`);
  };

  const submitFirstResult = () => {
    if (query.trim().length >= MIN_ITEM_SEARCH_CHARS && items.length > 0) {
      openItem(items[0]);
      return;
    }

    if (filteredActions.length > 0) {
      runAction(filteredActions[0]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(36rem,calc(100vh-2rem))] flex-col gap-0 space-y-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">Command search</DialogTitle>
        <div className="flex h-12 items-center gap-2 border-b px-3">
          <Image
            src="/category-icons/search.png"
            alt=""
            width={20}
            height={20}
            className="size-5 shrink-0 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submitFirstResult();
              }
            }}
            placeholder="Search items, pages, and tools..."
            className="h-10 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
          <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            Esc
          </kbd>
        </div>

        <CommandResults
          query={query}
          recentItemVisits={filteredRecentItemVisits}
          items={items}
          isSearchingItems={isSearchingItems}
          filteredActions={filteredActions}
          onOpenItem={openItem}
          onRunAction={runAction}
        />
      </DialogContent>
    </Dialog>
  );
}

interface CommandResultsProps {
  query: string;
  recentItemVisits: RecentItemVisit[];
  items: SearchItem[];
  isSearchingItems: boolean;
  filteredActions: CommandAction[];
  onOpenItem: (item: CommandItemSummary) => void;
  onRunAction: (action: CommandAction) => void;
}

function CommandResults({
  query,
  recentItemVisits,
  items,
  isSearchingItems,
  filteredActions,
  onOpenItem,
  onRunAction,
}: CommandResultsProps) {
  const showSeedItems = query.trim().length < MIN_ITEM_SEARCH_CHARS;
  const showRecentItemsSection = recentItemVisits.length > 0;
  const showItemsSection = !showSeedItems && (isSearchingItems || items.length > 0);
  const showActionsSection = filteredActions.length > 0;
  const showEmptyState = !showRecentItemsSection && !showItemsSection && !showActionsSection;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
      {showRecentItemsSection ? (
        <CommandSection title="Recent items">
          {recentItemVisits.map((item) => (
            <CommandRow
              key={item.name}
              icon={<CommandItemIcon item={item} />}
              title={item.name}
              description={formatCommandItemDescription(item)}
              descriptionClassName={getRarityTextClass(item.rarity, "text-muted-foreground")}
              onClick={() => onOpenItem(item)}
            />
          ))}
        </CommandSection>
      ) : null}

      {showItemsSection ? (
        <CommandSection title="Items">
          {isSearchingItems ? (
            <EmptyCommandRow text="Searching items..." />
          ) : (
            items.slice(0, MAX_VISIBLE_ITEMS).map((item) => (
              <CommandRow
                key={item.id}
                icon={<CommandItemIcon item={item} />}
                title={item.name}
                description={formatCommandItemDescription(item)}
                descriptionClassName={getRarityTextClass(item.rarity, "text-muted-foreground")}
                onClick={() => onOpenItem(item)}
              />
            ))
          )}
        </CommandSection>
      ) : null}

      {showActionsSection ? (
        <CommandSection title="Pages and tools">
          {filteredActions.map((action) => (
            <CommandRow
              key={action.id}
              icon={action.icon}
              title={action.label}
              description={action.description}
              onClick={() => onRunAction(action)}
            />
          ))}
        </CommandSection>
      ) : null}

      {showEmptyState ? <EmptyCommandRow text="No matching results." /> : null}
    </div>
  );
}

function formatCommandItemType(item: CommandItemSummary): string | null {
  const category = getItemCategory({ name: item.name, type: item.type ?? "" });

  if (category === "enhancer") return "Enhancer";
  if (category === "mount") return "Mount";
  if (category === "key") return "Dungeon Key";
  if (!item.type) return null;

  const cleaned = item.type
    .replace(/[\[\]]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim();

  return cleaned
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
    : null;
}

function formatCommandItemDescription(item: CommandItemSummary): string {
  const rarityLabel =
    item.rarity && item.rarity.toLowerCase() !== "normal" ? item.rarity : null;
  const typeLabel = formatCommandItemType(item);

  return [rarityLabel, typeLabel].filter(Boolean).join(" ") || "Item page";
}

function CommandItemIcon({ item }: { item: CommandItemSummary }) {
  const icon =
    item.icon_format && item.icon_value
      ? { format: item.icon_format, value: item.icon_value }
      : null;
  const imageUrl = getItemImageUrl(icon, item.name);

  return (
    <ItemIcon
      src={imageUrl}
      alt={item.name}
      size="size-8"
      className={cn(
        "rounded-sm border bg-muted/40 p-1",
        getRarityBorderClass(item.rarity)
      )}
    />
  );
}

function CommandSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-1">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}

function CommandRow({
  icon,
  title,
  description,
  descriptionClassName,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  descriptionClassName?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors",
        "hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      )}
      onClick={onClick}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className={cn("block truncate text-xs", descriptionClassName ?? "text-muted-foreground")}>
          {description}
        </span>
      </span>
    </button>
  );
}

function EmptyCommandRow({ text }: { text: string }) {
  return <div className="px-2 py-2 text-xs text-muted-foreground">{text}</div>;
}
