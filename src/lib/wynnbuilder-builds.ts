export interface WynnbuilderBuildSlot {
  slot: string;
  name: string | null;
  kind: "normal" | "crafted" | "custom" | "empty";
  rarity: string | null;
}

export interface WynnbuilderBuild {
  hash: string;
  customName?: string;
  versionName: string | null;
  slots: WynnbuilderBuildSlot[];
  totalMinPrice: number | null;
  totalAvg80: number | null;
  firstImportedAt: string;
  lastOpenedAt: string;
}

interface DecodedBuild {
  hash: string;
  versionName: string | null;
  slots: Array<{
    slot: string;
    name: string | null;
    kind: WynnbuilderBuildSlot["kind"];
    item?: { rarity: string | null } | null;
    listingSummary?: { minPrice: number | null } | null;
    avg80?: number | null;
    craftedPrice?: number | null;
  }>;
}

const STORAGE_KEY = "wynnmarket:wynnbuilder-builds:v1";
const STORAGE_EVENT = "wynnmarket:wynnbuilder-builds-changed";
const MAX_BUILDS = 50;

function isNullableString(value: unknown): value is string | null {
  return typeof value === "string" || value === null;
}

function isNullableNumber(value: unknown): value is number | null {
  return typeof value === "number" || value === null;
}

function isBuildSlot(value: unknown): value is WynnbuilderBuildSlot {
  if (!value || typeof value !== "object") return false;
  const slot = value as Partial<WynnbuilderBuildSlot>;
  return (
    typeof slot.slot === "string" &&
    isNullableString(slot.name) &&
    ["normal", "crafted", "custom", "empty"].includes(slot.kind ?? "") &&
    isNullableString(slot.rarity)
  );
}

function isBuild(value: unknown): value is WynnbuilderBuild {
  if (!value || typeof value !== "object") return false;
  const build = value as Partial<WynnbuilderBuild>;
  return (
    typeof build.hash === "string" &&
    (build.customName === undefined || typeof build.customName === "string") &&
    isNullableString(build.versionName) &&
    Array.isArray(build.slots) &&
    build.slots.every(isBuildSlot) &&
    isNullableNumber(build.totalMinPrice) &&
    isNullableNumber(build.totalAvg80) &&
    typeof build.firstImportedAt === "string" &&
    typeof build.lastOpenedAt === "string"
  );
}

function sortAndCap(builds: WynnbuilderBuild[]): WynnbuilderBuild[] {
  return builds
    .toSorted(
      (a, b) => new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime()
    )
    .slice(0, MAX_BUILDS);
}

export function readWynnbuilderBuilds(): WynnbuilderBuild[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortAndCap(parsed.filter(isBuild));
  } catch {
    return [];
  }
}

function writeWynnbuilderBuilds(builds: WynnbuilderBuild[]): boolean {
  if (typeof window === "undefined") return false;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sortAndCap(builds)));
    window.dispatchEvent(new Event(STORAGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

function sumPrices(build: DecodedBuild) {
  let totalMinPrice = 0;
  let totalAvg80 = 0;
  let hasMinPrice = false;
  let hasAvg80 = false;

  build.slots.forEach((slot) => {
    const minPrice =
      slot.kind === "crafted" ? slot.craftedPrice ?? null : slot.listingSummary?.minPrice ?? null;
    const avg80 = slot.avg80 ?? null;

    if (minPrice !== null) {
      totalMinPrice += minPrice;
      hasMinPrice = true;
    }
    if (avg80 !== null) {
      totalAvg80 += avg80;
      hasAvg80 = true;
    }
  });

  return {
    totalMinPrice: hasMinPrice ? totalMinPrice : null,
    totalAvg80: hasAvg80 ? totalAvg80 : null,
  };
}

export function upsertWynnbuilderBuild(
  decodedBuild: DecodedBuild,
  customName?: string
): boolean {
  const now = new Date().toISOString();
  const builds = readWynnbuilderBuilds();
  const existing = builds.find((build) => build.hash === decodedBuild.hash);
  const trimmedName = customName?.trim();
  const totals = sumPrices(decodedBuild);
  const nextBuild: WynnbuilderBuild = {
    hash: decodedBuild.hash,
    ...(trimmedName
      ? { customName: trimmedName }
      : existing?.customName
        ? { customName: existing.customName }
        : {}),
    versionName: decodedBuild.versionName,
    slots: decodedBuild.slots.map((slot) => ({
      slot: slot.slot,
      name: slot.name,
      kind: slot.kind,
      rarity: slot.item?.rarity ?? null,
    })),
    ...totals,
    firstImportedAt: existing?.firstImportedAt ?? now,
    lastOpenedAt: now,
  };

  return writeWynnbuilderBuilds([
    nextBuild,
    ...builds.filter((build) => build.hash !== decodedBuild.hash),
  ]);
}

export function renameWynnbuilderBuild(hash: string, customName: string): boolean {
  const builds = readWynnbuilderBuilds();
  const trimmedName = customName.trim();
  return writeWynnbuilderBuilds(
    builds.map((build) => {
      if (build.hash !== hash) return build;
      if (trimmedName) return { ...build, customName: trimmedName };
      const nextBuild = { ...build };
      delete nextBuild.customName;
      return nextBuild;
    })
  );
}

export function deleteWynnbuilderBuild(hash: string): boolean {
  return writeWynnbuilderBuilds(
    readWynnbuilderBuilds().filter((build) => build.hash !== hash)
  );
}

export function markWynnbuilderBuildOpened(hash: string): boolean {
  const now = new Date().toISOString();
  return writeWynnbuilderBuilds(
    readWynnbuilderBuilds().map((build) =>
      build.hash === hash ? { ...build, lastOpenedAt: now } : build
    )
  );
}

export function subscribeToWynnbuilderBuilds(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(STORAGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(STORAGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}
