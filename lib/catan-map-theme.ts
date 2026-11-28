export const CATAN_MAP_THEMES = ["classic", "winter"] as const;
export type CatanMapTheme = typeof CATAN_MAP_THEMES[number];

export const DEFAULT_CATAN_MAP_THEME: CatanMapTheme = "winter";
export const CATAN_MAP_THEME_LABELS: Record<CatanMapTheme, string> = {
  classic: "Klassisch",
  winter: "Winter",
};

export function isCatanMapTheme(value: unknown): value is CatanMapTheme {
  return value === "classic" || value === "winter";
}
