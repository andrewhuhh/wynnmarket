export type MaterialQualityTier = 1 | 2 | 3;

export function parseMaterialQualityTier(value: string | null | undefined): MaterialQualityTier | null {
  return value === "1" || value === "2" || value === "3"
    ? (Number(value) as MaterialQualityTier)
    : null;
}
