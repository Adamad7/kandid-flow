export interface AccentScaleStop {
  hex: string;
  rgb: { r: number; g: number; b: number };
  hsl: { h: number; s: number; l: number };
  rgbTriplet: string;
  hslToken: string;
}

export type BrandScaleKey =
  | "50"
  | "100"
  | "200"
  | "300"
  | "400"
  | "500"
  | "600"
  | "700"
  | "800"
  | "900"
  | "950";

export const ACCENT_COLOR: string;
export const ACCENT_SCALE: Record<BrandScaleKey, AccentScaleStop>;
