export const WYNNCRAFT_CLASS_ICON_PATHS = {
  archer: "/category-icons/classes/archer.png",
  assassin: "/category-icons/classes/assassin.png",
  mage: "/category-icons/classes/mage.png",
  shaman: "/category-icons/classes/shaman.png",
  warrior: "/category-icons/classes/warrior.png",
} as const;

type WynncraftClassIconKey = keyof typeof WYNNCRAFT_CLASS_ICON_PATHS;

const WYNNCRAFT_CLASS_ALIASES: Record<string, WynncraftClassIconKey> = {
  archer: "archer",
  hunter: "archer",
  assassin: "assassin",
  ninja: "assassin",
  mage: "mage",
  darkwizard: "mage",
  shaman: "shaman",
  skyseer: "shaman",
  warrior: "warrior",
  knight: "warrior",
};

const WYNNCRAFT_CLASS_WEAPON_TYPES: Record<WynncraftClassIconKey, string> = {
  archer: "BOW",
  assassin: "DAGGER",
  mage: "WAND",
  shaman: "RELIK",
  warrior: "SPEAR",
};

function getWynncraftClassIconKey(classType: string | null | undefined): WynncraftClassIconKey | null {
  if (!classType) return null;

  const normalizedClass = classType.toLowerCase().replace(/[^a-z]/g, "");
  return WYNNCRAFT_CLASS_ALIASES[normalizedClass] ?? null;
}

export function getWynncraftClassIconPath(classType: string | null | undefined): string | null {
  const iconKey = getWynncraftClassIconKey(classType);

  return iconKey ? WYNNCRAFT_CLASS_ICON_PATHS[iconKey] : null;
}

export function getWynncraftClassWeaponType(classType: string | null | undefined): string | null {
  const iconKey = getWynncraftClassIconKey(classType);

  return iconKey ? WYNNCRAFT_CLASS_WEAPON_TYPES[iconKey] : null;
}
