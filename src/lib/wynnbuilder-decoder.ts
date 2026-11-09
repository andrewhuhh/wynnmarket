import { fetchWynnbuilderData, getWynnbuilderVersionName } from "@/lib/wynnbuilder-data";

const VECTOR_FLAG_MAX = 11;
const HEADER_VERSION_BITLEN = 10;
const CUSTOM_STR_LENGTH_BITLEN = 12;
const LATEST_POWDER_TIERS = 6;

const EQUIPMENT_SLOTS = [
  "Helmet",
  "Chestplate",
  "Leggings",
  "Boots",
  "Ring 1",
  "Ring 2",
  "Bracelet",
  "Necklace",
  "Weapon",
] as const;

const POWDERABLE_SLOT_INDEXES = new Set([0, 1, 2, 3, 8]);

const CRAFTED_ENCODING = {
  CRAFTED_VERSION_BITLEN: 7,
  ING_ID_BITLEN: 12,
  RECIPE_ID_BITLEN: 12,
  MAT_TIER_BITLEN: 3,
  NUM_INGS: 6,
  NUM_MATS: 2,
  ATK_SPD_BITLEN: 4,
};

const CRAFTED_WEAPON_TYPES = new Set(["BOW", "DAGGER", "SPEAR", "WAND", "RELIK"]);

class Base64 {
  static digitsStr = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+-";
  static digits = Base64.digitsStr.split("");
  static digitsMap = Object.fromEntries(Base64.digits.map((x, i) => [x, i]));

  static toInt(digitsStr: string) {
    let result = 0;
    for (const digit of digitsStr) {
      const mapped = Base64.digitsMap[digit];
      if (mapped === undefined) {
        throw new Error(`Invalid base64 digit: ${digit}`);
      }
      result = (result << 6) + mapped;
    }
    return result;
  }

  static fromIntN(int32: number, n: number) {
    let result = "";
    for (let i = 0; i < n; ++i) {
      result = Base64.digits[int32 & 0x3f] + result;
      int32 >>= 6;
    }
    return result;
  }
}

class BitVector {
  length: number;
  tailIdx: number;
  bits: Uint32Array;

  constructor(data: string | number, length?: number) {
    const bitVec: number[] = [];

    if (typeof data === "string") {
      let int = 0;
      let bvIdx = 0;
      length = data.length * 6;

      for (let i = 0; i < data.length; i++) {
        const char = Base64.toInt(data[i]);
        const prePos = bvIdx % 32;
        int |= char << bvIdx;
        bvIdx += 6;
        const postPos = bvIdx % 32;
        if (postPos < prePos) {
          bitVec.push(int);
          int = char >>> (6 - postPos);
        }

        if (i === data.length - 1 && postPos !== 0) {
          bitVec.push(int);
        }
      }
    } else if (typeof data === "number") {
      if (typeof length === "undefined") {
        throw new RangeError("BitVector requires length for numeric data.");
      }
      if (length < 0) {
        throw new RangeError("BitVector must have nonnegative length.");
      }
      bitVec.push(Math.round(data));
    } else {
      throw new TypeError("BitVector must be instantiated with a Number or a B64 String");
    }

    this.length = length ?? 0;
    this.tailIdx = bitVec.length === 0 ? 1 : bitVec.length;
    this.bits = new Uint32Array(this.tailIdx);
    this.bits.set(bitVec, 0);
  }

  readBit(idx: number) {
    if (idx < 0 || idx >= this.length) {
      throw new RangeError(`Cannot read bit outside the range of the BitVector. (${idx} > ${this.length})`);
    }
    return (this.bits[Math.floor(idx / 32)] & (1 << idx)) === 0 ? 0 : 1;
  }

  slice(start: number, end: number) {
    if (end < start) {
      throw new RangeError("Cannot slice a range where the end is before the start.");
    } else if (end === start) {
      return 0;
    } else if (end - start > 32) {
      throw new RangeError("Cannot slice a range of longer than 32 bits.");
    }

    if (Math.floor((end - 1) / 32) === Math.floor(start / 32)) {
      return (
        (this.bits[Math.floor(start / 32)] &
          ~((((~0) << (end - 1)) << 1) | ~((~0) << start))) >>>
        (start % 32)
      );
    }

    const startPos = start % 32;
    const intPos = Math.floor(start / 32);
    let res = (this.bits[intPos] & ((~0) << start)) >>> startPos;
    res |= (this.bits[intPos + 1] & ~((~0) << end)) << (32 - startPos);
    return res;
  }

  sliceB64(start: number, end: number) {
    if (end < start) {
      throw new RangeError("Cannot slice a range where the end is before the start.");
    } else if (end > this.length) {
      throw new RangeError("Cannot slice past the end of the vector.");
    } else if (end === start) {
      return "";
    }
    let b64String = "";
    for (let i = start; i < end; i += 6) {
      b64String += Base64.fromIntN(this.slice(i, i + 6), 1);
    }
    return b64String;
  }
}

class BitVectorCursor {
  #bitVec: BitVector;
  #currIdx: number;
  #endIdx: number;

  constructor(bitVec: BitVector, idx = 0, span = bitVec.length - idx) {
    if (span < 0 || idx < 0) {
      throw new Error("Span and index must be positive.");
    }
    if (idx + span > bitVec.length) {
      throw new RangeError("idx and span must satisfy `idx + span <= bitVec.length`.");
    }
    this.#bitVec = bitVec;
    this.#currIdx = idx;
    this.#endIdx = idx + span;
  }

  get bitVec() {
    return this.#bitVec;
  }

  get currIdx() {
    return this.#currIdx;
  }

  advance() {
    if (this.#currIdx === this.#endIdx) {
      throw new Error("Cannot advance further - reached the end of the vector.");
    }
    const idx = this.#currIdx;
    this.#currIdx += 1;
    return this.#bitVec.readBit(idx);
  }

  advanceBy(amount: number) {
    if (this.#currIdx + amount > this.#endIdx) {
      throw new Error(
        `Cannot advance ${this.#currIdx} by ${amount} bits - the cursor window ends at ${this.#endIdx}`
      );
    }
    const idx = this.#currIdx;
    this.#currIdx += amount;
    return this.#bitVec.slice(idx, this.#currIdx);
  }

  advanceByChars(amount: number) {
    const idx = this.#currIdx;
    this.#currIdx += amount * 6;
    return this.#bitVec.sliceB64(idx, this.#currIdx);
  }

  skip(amount: number) {
    if (this.#currIdx + amount > this.#endIdx) {
      throw new Error("Can't skip more than the cursor's allowed span.");
    }
    this.#currIdx += amount;
  }
}

type DecodingConsts = {
  EQUIPMENT_KIND: { NORMAL: number; CRAFTED: number; CUSTOM: number; BITLEN: number };
  EQUIPMENT_POWDERS_FLAG: { NO_POWDERS: number; HAS_POWDERS: number; BITLEN: number };
  EQUIPMENT_NUM: number;
  POWDER_ELEMENTS: string[];
  POWDER_TIERS: number;
  POWDER_WRAPPER_BITLEN: number;
  POWDER_ID_BITLEN: number;
  POWDER_REPEAT_OP: { REPEAT: number; NO_REPEAT: number; BITLEN: number };
  POWDER_REPEAT_TIER_OP: { REPEAT_TIER: number; CHANGE_POWDER: number; BITLEN: number };
  POWDER_CHANGE_OP: { NEW_POWDER: number; NEW_ITEM: number; BITLEN: number };
  ITEM_ID_BITLEN: number;
};

type ItemLookup = {
  idMap: Map<number, string>;
  redirectMap: Map<number, number>;
};

export type DecodedEquipmentSlot = {
  slot: (typeof EQUIPMENT_SLOTS)[number];
  kind: "normal" | "crafted" | "custom" | "empty";
  name: string | null;
  hash?: string | null;
  crafted?: {
    ingredientIds: number[];
    recipeId: number;
    materialTiers: number[];
    attackSpeed: number | null;
  };
};

export type DecodedBuild = {
  hash: string;
  versionId: number;
  versionName: string | null;
  slots: DecodedEquipmentSlot[];
};

function decodeHeader(cursor: BitVectorCursor) {
  cursor.advanceBy(6);
  return cursor.advanceBy(HEADER_VERSION_BITLEN);
}

function decodePowderIdx(powderIdx: number, numTiers: number) {
  const pid = powderIdx + Math.floor(powderIdx / numTiers) * (LATEST_POWDER_TIERS - numTiers);
  return pid;
}

function decodePowders(cursor: BitVectorCursor, dec: DecodingConsts) {
  let prevPowder = decodePowderIdx(cursor.advanceBy(dec.POWDER_ID_BITLEN), dec.POWDER_TIERS);
  while (true) {
    const repeatOp = cursor.advanceBy(dec.POWDER_REPEAT_OP.BITLEN);
    if (repeatOp === dec.POWDER_REPEAT_OP.REPEAT) {
      continue;
    }

    const repeatTierOp = cursor.advanceBy(dec.POWDER_REPEAT_TIER_OP.BITLEN);
    if (repeatTierOp === dec.POWDER_REPEAT_TIER_OP.REPEAT_TIER) {
      const powderWrap = cursor.advanceBy(dec.POWDER_WRAPPER_BITLEN);
      const prevPowderElem = Math.floor(prevPowder / dec.POWDER_TIERS);
      const prevPowderTier = prevPowder % dec.POWDER_TIERS;
      const newPowderElem = (prevPowderElem + powderWrap + 1) % dec.POWDER_ELEMENTS.length;
      prevPowder = newPowderElem * dec.POWDER_TIERS + prevPowderTier;
      continue;
    }

    const changeOp = cursor.advanceBy(dec.POWDER_CHANGE_OP.BITLEN);
    if (changeOp === dec.POWDER_CHANGE_OP.NEW_ITEM) {
      return;
    }
    prevPowder = decodePowderIdx(cursor.advanceBy(dec.POWDER_ID_BITLEN), dec.POWDER_TIERS);
  }
}

function resolveItemName(id: number, lookup: ItemLookup) {
  const direct = lookup.idMap.get(id);
  if (direct) return direct;
  const redirect = lookup.redirectMap.get(id);
  if (redirect === undefined) return null;
  return lookup.idMap.get(redirect) ?? null;
}

function buildItemLookup(items: Array<{ id: number; displayName?: string; name: string; remapID?: number }>) {
  const idMap = new Map<number, string>();
  const redirectMap = new Map<number, number>();
  for (const item of items) {
    if (typeof item.remapID === "number") {
      redirectMap.set(item.id, item.remapID);
    } else {
      idMap.set(item.id, item.displayName ?? item.name);
    }
  }
  return { idMap, redirectMap };
}

function buildRecipeTypeMap(recipes: Array<{ id: number; type?: string }>) {
  const byId = new Map<number, string>();
  for (const recipe of recipes) {
    if (typeof recipe.id === "number" && recipe.type) {
      byId.set(recipe.id, recipe.type);
    }
  }
  return byId;
}

function decodeCraftHash(cursor: BitVectorCursor, recipesById: Map<number, string>) {
  const hashStart = cursor.currIdx;
  const legacyFlag = cursor.advance();
  if (legacyFlag) {
    throw new Error("Legacy crafted items are not supported in binary decode.");
  }

  cursor.advanceBy(CRAFTED_ENCODING.CRAFTED_VERSION_BITLEN);

  const ingredientIds: number[] = [];
  for (let i = 0; i < CRAFTED_ENCODING.NUM_INGS; ++i) {
    ingredientIds.push(cursor.advanceBy(CRAFTED_ENCODING.ING_ID_BITLEN));
  }

  const recipeId = cursor.advanceBy(CRAFTED_ENCODING.RECIPE_ID_BITLEN);

  const materialTiers: number[] = [];
  for (let i = 0; i < CRAFTED_ENCODING.NUM_MATS; ++i) {
    materialTiers.push(cursor.advanceBy(CRAFTED_ENCODING.MAT_TIER_BITLEN));
  }

  const recipeType = recipesById.get(recipeId);
  let attackSpeed: number | null = null;
  if (recipeType && CRAFTED_WEAPON_TYPES.has(recipeType)) {
    attackSpeed = cursor.advanceBy(CRAFTED_ENCODING.ATK_SPD_BITLEN);
  }

  const padding = 6 - ((cursor.currIdx - hashStart) % 6);
  cursor.skip(padding);

  return {
    hash: cursor.bitVec.sliceB64(hashStart, cursor.currIdx),
    ingredientIds,
    recipeId,
    materialTiers,
    attackSpeed,
  };
}

function decodeEquipment(
  cursor: BitVectorCursor,
  dec: DecodingConsts,
  lookup: ItemLookup,
  recipesById: Map<number, string>
) {
  const slots: DecodedEquipmentSlot[] = [];
  for (let i = 0; i < dec.EQUIPMENT_NUM; ++i) {
    const kind = cursor.advanceBy(dec.EQUIPMENT_KIND.BITLEN);
    let slot: DecodedEquipmentSlot = {
      slot: EQUIPMENT_SLOTS[i],
      kind: "empty",
      name: null,
    };

    if (kind === dec.EQUIPMENT_KIND.NORMAL) {
      const id = cursor.advanceBy(dec.ITEM_ID_BITLEN);
      if (id === 0) {
        slot = { ...slot, kind: "empty" };
      } else {
        const resolved = resolveItemName(id - 1, lookup);
        slot = {
          slot: EQUIPMENT_SLOTS[i],
          kind: "normal",
          name: resolved,
        };
      }
    } else if (kind === dec.EQUIPMENT_KIND.CRAFTED) {
      const crafted = decodeCraftHash(cursor, recipesById);
      slot = {
        slot: EQUIPMENT_SLOTS[i],
        kind: "crafted",
        name: "Crafted item",
        hash: `CR-${crafted.hash}`,
        crafted: {
          ingredientIds: crafted.ingredientIds,
          recipeId: crafted.recipeId,
          materialTiers: crafted.materialTiers,
          attackSpeed: crafted.attackSpeed,
        },
      };
    } else if (kind === dec.EQUIPMENT_KIND.CUSTOM) {
      const customLengthBits = cursor.advanceBy(CUSTOM_STR_LENGTH_BITLEN) * 6;
      const customHash = cursor.advanceByChars(customLengthBits / 6);
      slot = {
        slot: EQUIPMENT_SLOTS[i],
        kind: "custom",
        name: "Custom item",
        hash: `CI-${customHash}`,
      };
    }

    if (POWDERABLE_SLOT_INDEXES.has(i)) {
      const powderFlag = cursor.advanceBy(dec.EQUIPMENT_POWDERS_FLAG.BITLEN);
      if (powderFlag === dec.EQUIPMENT_POWDERS_FLAG.HAS_POWDERS) {
        decodePowders(cursor, dec);
      }
    }

    slots.push(slot);
  }
  return slots;
}

export async function decodeWynnbuilderBuild(hash: string): Promise<DecodedBuild> {
  const normalized = hash.replace(/^#/, "").trim();
  if (!normalized) {
    throw new Error("Missing Wynnbuilder hash.");
  }

  const isLegacy = Base64.toInt(normalized[0]) <= VECTOR_FLAG_MAX;
  if (isLegacy) {
    throw new Error("Legacy Wynnbuilder hashes are not supported.");
  }

  const vec = new BitVector(normalized, normalized.length * 6);
  const cursor = new BitVectorCursor(vec, 0);
  const versionId = decodeHeader(cursor);
  const versionName = getWynnbuilderVersionName(versionId);

  const { items, recipes, encoding } = await fetchWynnbuilderData(versionId);
  const lookup = buildItemLookup(items);
  const recipesById = buildRecipeTypeMap(recipes);
  const dec = encoding as DecodingConsts;

  const slots = decodeEquipment(cursor, dec, lookup, recipesById);

  return {
    hash: normalized,
    versionId,
    versionName,
    slots,
  };
}
