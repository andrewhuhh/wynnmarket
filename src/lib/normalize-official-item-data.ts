import type { OfficialItemData } from "@/app/items/[name]/types";

const PROXY_ITEM_TYPES = new Set(["weapon", "armour", "accessory", "tome"]);

const BASE_FIELDS: Record<string, string> = {
  health: "baseHealth",
  air_defence: "baseAirDefence",
  thunder_defence: "baseThunderDefence",
  earth_defence: "baseEarthDefence",
  fire_defence: "baseFireDefence",
  water_defence: "baseWaterDefence",
  fire_damage: "baseFireDamage",
  water_damage: "baseWaterDamage",
  air_damage: "baseAirDamage",
  thunder_damage: "baseThunderDamage",
  earth_damage: "baseEarthDamage",
  base_damage: "baseDamage",
};

const REQUIREMENT_FIELDS: Record<string, string> = {
  Level: "level",
  Levelrange: "levelRange",
  Strength: "strength",
  Dexterity: "dexterity",
  Intelligence: "intelligence",
  Defence: "defence",
  Agility: "agility",
  Quest: "quest",
  Classrequirement: "classRequirement",
  class_req: "classRequirement",
  Skills: "skills",
};

const ATTACK_SPEEDS: Record<string, string> = {
  superslow: "superSlow",
  veryslow: "verySlow",
  slow: "slow",
  normal: "normal",
  fast: "fast",
  veryfast: "veryFast",
  superfast: "superFast",
};

const CLASSES: Record<string, string> = {
  "Assassin/Ninja": "assassin",
  "Shaman/Skyseer": "shaman",
  "Warrior/Knight": "warrior",
  "Archer/Hunter": "archer",
  "Mage/Dark Wizard": "mage",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeOfficialItemData(payload: unknown): OfficialItemData[] {
  const items = Array.isArray(payload) ? payload : [payload];

  return items.flatMap((item): OfficialItemData[] => {
    if (!isRecord(item) || "error" in item) return [];

    if (
      typeof item.type === "string" &&
      (typeof item.displayName === "string" || typeof item.internalName === "string")
    ) {
      return [item as OfficialItemData];
    }

    if (
      typeof item.name !== "string" ||
      typeof item.item_type !== "string" ||
      !PROXY_ITEM_TYPES.has(item.item_type)
    ) {
      return [];
    }

    const normalized: OfficialItemData = {
      displayName: item.name,
      type: item.item_type,
    };

    if (typeof item.item_subtype === "string") normalized.subType = item.item_subtype;
    if (typeof item.rarity === "string") normalized.tier = item.rarity.toLowerCase();
    if (typeof item.powder_slots === "number") normalized.powderSlots = item.powder_slots;
    if (typeof item.drop_restriction === "string") normalized.dropRestriction = item.drop_restriction;
    if (typeof item.armor_material === "string") normalized.armourMaterial = item.armor_material;
    if (typeof item.lore === "string") normalized.lore = item.lore;
    if (isRecord(item.drop_meta)) normalized.dropMeta = item.drop_meta;
    if (isRecord(item.icon)) normalized.icon = item.icon;

    if (typeof item.attack_speed === "string") {
      const speed = item.attack_speed.toLowerCase().replace(/[ _]/g, "");
      normalized.attackSpeed = ATTACK_SPEEDS[speed] ?? item.attack_speed;
    }

    if (isRecord(item.base)) {
      const base = item.base;
      normalized.base = Object.fromEntries(
        Object.entries(BASE_FIELDS).flatMap(([source, target]) =>
          base[source] != null ? [[target, base[source]]] : []
        )
      );
      if (typeof base.average_dps === "number") {
        normalized.averageDps = base.average_dps;
      }
    }

    if (isRecord(item.requirements)) {
      normalized.requirements = Object.fromEntries(
        Object.entries(item.requirements).map(([key, value]) => [
          REQUIREMENT_FIELDS[key] ?? key,
          value,
        ])
      );
    }

    const classRequirement = normalized.requirements?.classRequirement ?? item.class_req;
    if (typeof classRequirement === "string") {
      normalized.requirements = {
        ...normalized.requirements,
        classRequirement: CLASSES[classRequirement] ?? classRequirement,
      };
    }

    if (isRecord(item.identifications)) {
      normalized.identifications = Object.fromEntries(
        Object.entries(item.identifications).flatMap(([key, value]) => {
          if (typeof value === "number") return [[key, value]];
          if (!isRecord(value)) return [];

          const range = Object.fromEntries(
            Object.entries({ min: value.min_value, max: value.max_value, raw: value.raw })
              .filter((entry): entry is [string, number] => typeof entry[1] === "number")
          );
          if (Object.keys(range).length === 0) return [];
          return [[key, range.min === undefined && range.max === undefined ? range.raw : range]];
        })
      );
    }

    return [normalized];
  });
}
