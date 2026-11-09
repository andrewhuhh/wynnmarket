import { unstable_cache } from "next/cache";
import { supabase } from "@/lib/supabase";

const WYNN_VERSION_NAMES = [
  "2.0.1.1",
  "2.0.1.2",
  "2.0.2.1",
  "2.0.2.3",
  "2.0.3.1",
  "2.0.4.1",
  "2.0.4.3",
  "2.0.4.4",
  "2.1.0.0",
  "2.1.0.1",
  "2.1.1.0",
  "2.1.1.1",
  "2.1.1.2",
  "2.1.1.3",
  "2.1.1.4",
  "2.1.1.5",
  "2.1.1.6",
  "2.1.1.7",
  "2.1.2.0",
  "2.1.3.0",
  "2.1.3.4",
  "2.1.4.0",
  "2.1.5.0",
  "2.1.6.0",
  "2.2.0.0",
  "2.2.0.7",
  "2.2.0.12",
  "2.2.0.14",
  "2.2.0.19",
  "2.2.0.21",
  "2.2.0.31",
  "2.2.1.0",
  "2.2.2.0",
  "2.2.3.0",
  "2.2.4.0",
] as const;

export const WYNNBUILDER_DATA_BASE =
  "https://raw.githubusercontent.com/wynnbuilder/wynnbuilder.github.io/master/data";
export const WYNNBUILDER_BETA_DATA_BASE = "https://wynnbuilder-beta.github.io/data";
const WYNNBUILDER_DATA_BASES = [WYNNBUILDER_DATA_BASE, WYNNBUILDER_BETA_DATA_BASE] as const;
const LAST_PERSISTED_WYNN_VERSION_ID = 23;
const WYNNBUILDER_FETCH_CHUNK_SIZE = 1000;
const WYNNBUILDER_UPSERT_CHUNK_SIZE = 500;

export type WynnbuilderItem = {
  id: number;
  name: string;
  displayName?: string;
  remapID?: number;
};

export type WynnbuilderRecipe = {
  id: number;
  type?: string;
  materials?: Array<{
    item: string;
    amount: number;
  }>;
};

export type WynnbuilderIngredient = {
  id: number;
  name: string;
  displayName?: string;
  tier?: number | null;
};

export type WynnbuilderEncoding = Record<string, unknown>;

export type WynnbuilderData = {
  versionId: number;
  versionName: string;
  items: WynnbuilderItem[];
  recipes: WynnbuilderRecipe[];
  encoding: WynnbuilderEncoding;
};

type ItemsPayload = {
  items?: WynnbuilderItem[];
};

type RecipesPayload = {
  recipes?: WynnbuilderRecipe[];
};

type IngredsPayload = {
  ingreds?: WynnbuilderIngredient[];
};

type WynnbuilderItemRow = {
  id: number;
  name: string;
  display_name: string | null;
  remap_id: number | null;
};

type WynnbuilderRecipeRow = {
  id: number;
  type: string | null;
};

type WynnbuilderIngredientRow = {
  id: number;
  name: string;
  display_name: string | null;
  tier: number | null;
};

function chunkArray<T>(values: T[], size: number): T[][] {
  if (values.length <= size) return [values];
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) {
    chunks.push(values.slice(i, i + size));
  }
  return chunks;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}`);
  }
  return (await response.json()) as T;
}

export async function fetchWynnbuilderJson<T>(
  versionName: string,
  fileName: string,
  init?: RequestInit
): Promise<T> {
  const urls = WYNNBUILDER_DATA_BASES.map((base) => `${base}/${versionName}/${fileName}`);
  let lastError: unknown = null;

  for (const url of urls) {
    try {
      return await fetchJson<T>(url, init);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to fetch Wynnbuilder data file: ${fileName}`);
}

export function getWynnbuilderVersionName(versionId: number) {
  return WYNN_VERSION_NAMES[versionId] ?? null;
}

async function fetchWynnbuilderDataRemote(versionId: number): Promise<{
  versionName: string;
  items: WynnbuilderItem[];
  recipes: WynnbuilderRecipe[];
  ingreds: WynnbuilderIngredient[];
  encoding: WynnbuilderEncoding;
}> {
  const versionName = getWynnbuilderVersionName(versionId);
  if (!versionName) {
    throw new Error(`Unsupported WynnBuilder version id: ${versionId}`);
  }

  const [itemsPayload, recipesPayload, ingredsPayload, encoding] = await Promise.all([
    fetchWynnbuilderJson<ItemsPayload>(versionName, "items.json", { cache: "no-store" }),
    fetchWynnbuilderJson<RecipesPayload>(versionName, "recipes.json", { cache: "no-store" }),
    fetchWynnbuilderJson<IngredsPayload | WynnbuilderIngredient[]>(
      versionName,
      "ingreds.json",
      { cache: "no-store" }
    ),
    fetchWynnbuilderEncoding(versionId),
  ]);

  return {
    versionName,
    items: itemsPayload.items ?? [],
    recipes: recipesPayload.recipes ?? [],
    ingreds: Array.isArray(ingredsPayload) ? ingredsPayload : ingredsPayload.ingreds ?? [],
    encoding,
  };
}

async function fetchAllRows<T>(
  table: string,
  columns: string,
  versionId: number
): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq("version_id", versionId)
      .order("id", { ascending: true })
      .range(from, from + WYNNBUILDER_FETCH_CHUNK_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...(data as T[]));
    if (data.length < WYNNBUILDER_FETCH_CHUNK_SIZE) break;
    from += WYNNBUILDER_FETCH_CHUNK_SIZE;
  }
  return rows;
}

async function fetchWynnbuilderItemsFromDb(versionId: number): Promise<WynnbuilderItem[]> {
  const rows = await fetchAllRows<WynnbuilderItemRow>(
    "wynnbuilder_items",
    "id,name,display_name,remap_id",
    versionId
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    displayName: row.display_name ?? undefined,
    remapID: row.remap_id ?? undefined,
  }));
}

async function fetchWynnbuilderRecipesFromDb(versionId: number): Promise<WynnbuilderRecipe[]> {
  const rows = await fetchAllRows<WynnbuilderRecipeRow>(
    "wynnbuilder_recipes",
    "id,type",
    versionId
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type ?? undefined,
  }));
}

async function fetchWynnbuilderIngredsFromDb(
  versionId: number
): Promise<WynnbuilderIngredient[]> {
  const rows = await fetchAllRows<WynnbuilderIngredientRow>(
    "wynnbuilder_ingredients",
    "id,name,display_name,tier",
    versionId
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    displayName: row.display_name ?? undefined,
    tier: row.tier ?? null,
  }));
}

async function upsertWynnbuilderItems(versionId: number, items: WynnbuilderItem[]) {
  const rows = items.map((item) => ({
    version_id: versionId,
    id: item.id,
    name: item.name,
    display_name: item.displayName ?? null,
    remap_id: item.remapID ?? null,
  }));
  await Promise.all(chunkArray(rows, WYNNBUILDER_UPSERT_CHUNK_SIZE).map(async (chunk) => {
    const { error } = await supabase
      .from("wynnbuilder_items")
      .upsert(chunk, { onConflict: "version_id,id" });
    if (error) throw error;
  }));
}

async function upsertWynnbuilderRecipes(versionId: number, recipes: WynnbuilderRecipe[]) {
  const rows = recipes.map((recipe) => ({
    version_id: versionId,
    id: recipe.id,
    type: recipe.type ?? null,
  }));
  await Promise.all(chunkArray(rows, WYNNBUILDER_UPSERT_CHUNK_SIZE).map(async (chunk) => {
    const { error } = await supabase
      .from("wynnbuilder_recipes")
      .upsert(chunk, { onConflict: "version_id,id" });
    if (error) throw error;
  }));
}

async function upsertWynnbuilderIngreds(
  versionId: number,
  ingreds: WynnbuilderIngredient[]
) {
  const rows = ingreds.map((ingredient) => ({
    version_id: versionId,
    id: ingredient.id,
    name: ingredient.name,
    display_name: ingredient.displayName ?? null,
    tier: ingredient.tier ?? null,
  }));
  await Promise.all(chunkArray(rows, WYNNBUILDER_UPSERT_CHUNK_SIZE).map(async (chunk) => {
    const { error } = await supabase
      .from("wynnbuilder_ingredients")
      .upsert(chunk, { onConflict: "version_id,id" });
    if (error) throw error;
  }));
}

async function seedWynnbuilderData(versionId: number) {
  const remote = await fetchWynnbuilderDataRemote(versionId);
  await Promise.all([
    upsertWynnbuilderItems(versionId, remote.items),
    upsertWynnbuilderRecipes(versionId, remote.recipes),
    upsertWynnbuilderIngreds(versionId, remote.ingreds),
  ]);
  return remote;
}

export const fetchWynnbuilderEncoding = unstable_cache(
  async (versionId: number): Promise<WynnbuilderEncoding> => {
    const versionName = getWynnbuilderVersionName(versionId);
    if (!versionName) {
      throw new Error(`Unsupported WynnBuilder version id: ${versionId}`);
    }
    return fetchWynnbuilderJson<WynnbuilderEncoding>(
      versionName,
      "encoding_consts.json",
      { next: { revalidate: 86_400 } }
    );
  },
  ["wynnbuilder-encoding"],
  { revalidate: 86_400 }
);

export async function fetchWynnbuilderData(versionId: number): Promise<WynnbuilderData> {
  const versionName = getWynnbuilderVersionName(versionId);
  if (!versionName) {
    throw new Error(`Unsupported WynnBuilder version id: ${versionId}`);
  }

  if (versionId > LAST_PERSISTED_WYNN_VERSION_ID) {
    const remote = await fetchWynnbuilderDataRemote(versionId);
    return {
      versionId,
      versionName,
      items: remote.items,
      recipes: remote.recipes,
      encoding: remote.encoding,
    };
  }

  const [items, recipes, encoding] = await Promise.all([
    fetchWynnbuilderItemsFromDb(versionId),
    fetchWynnbuilderRecipesFromDb(versionId),
    fetchWynnbuilderEncoding(versionId),
  ]);

  if (items.length === 0 || recipes.length === 0) {
    const remote = await seedWynnbuilderData(versionId);
    return {
      versionId,
      versionName,
      items: remote.items,
      recipes: remote.recipes,
      encoding: remote.encoding,
    };
  }

  return {
    versionId,
    versionName,
    items,
    recipes,
    encoding,
  };
}

export async function fetchWynnbuilderIngreds(
  versionId: number
): Promise<WynnbuilderIngredient[]> {
  if (versionId > LAST_PERSISTED_WYNN_VERSION_ID) {
    const remote = await fetchWynnbuilderDataRemote(versionId);
    return remote.ingreds;
  }

  const ingreds = await fetchWynnbuilderIngredsFromDb(versionId);
  if (ingreds.length > 0) {
    return ingreds;
  }

  const remote = await seedWynnbuilderData(versionId);
  return remote.ingreds;
}
