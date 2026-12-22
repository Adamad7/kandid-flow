/**
 * KandidFlow — Central Color Palette (Single Source of Truth)
 *
 * All application UI colors are defined in this single file.
 * To change the entire application's accent color, update `ACCENT_COLOR` below.
 * Shades 50–950, CSS custom properties, panel header radial gradients, and
 * Typst preview hover highlights are all derived automatically from it.
 *
 * Note: CV document colors in `CVStylePanel.tsx` are intentionally independent
 * because they style the user's exported PDF resume, not the app UI.
 */

// ---------------------------------------------------------------------------
// 1. Primary Accent Color (CHANGE THIS SINGLE HEX TO RE-THEME THE APP)
// ---------------------------------------------------------------------------
export const ACCENT_COLOR = "#00BFFF";

// ---------------------------------------------------------------------------
// 2. Color Conversion Helpers
// ---------------------------------------------------------------------------
function hexToRgb(hex) {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case rn:
        h = ((gn - bn) / delta) % 6;
        break;
      case gn:
        h = (bn - rn) / delta + 2;
        break;
      default:
        h = (rn - gn) / delta + 4;
        break;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb({ h, s, l }) {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;

  let rn = 0;
  let gn = 0;
  let bn = 0;

  if (h < 60) {
    [rn, gn, bn] = [c, x, 0];
  } else if (h < 120) {
    [rn, gn, bn] = [x, c, 0];
  } else if (h < 180) {
    [rn, gn, bn] = [0, c, x];
  } else if (h < 240) {
    [rn, gn, bn] = [0, x, c];
  } else if (h < 300) {
    [rn, gn, bn] = [x, 0, c];
  } else {
    [rn, gn, bn] = [c, 0, x];
  }

  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255),
  };
}

function rgbToHex({ r, g, b }) {
  const toHex = (v) => v.toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function formatHslToken({ h, s, l }) {
  return `${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%`;
}

function formatRgbTriplet({ r, g, b }) {
  return `${r} ${g} ${b}`;
}

function formatRgba({ r, g, b }, alpha) {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Generates a full 50–950 Tailwind-compatible color scale from a single hex.
 * Shade `500` always preserves the exact `baseHex`.
 * Darker shades (`600`–`950`) are calibrated for accessible contrast on buttons/badges.
 */
function generateAccentScale(baseHex) {
  const baseRgb = hexToRgb(baseHex);
  const baseHsl = rgbToHsl(baseRgb);

  const specs = {
    50: { l: 96, sFactor: 0.92 },
    100: { l: 91, sFactor: 0.92 },
    200: { l: 83, sFactor: 0.94 },
    300: { l: 70, sFactor: 0.96 },
    400: { l: 58, sFactor: 1.0 },
    500: { exact: true },
    600: { l: Math.min(baseHsl.l, 38), sFactor: 0.95 },
    700: { l: Math.min(baseHsl.l, 30), sFactor: 0.9 },
    800: { l: Math.min(baseHsl.l, 23), sFactor: 0.85 },
    900: { l: Math.min(baseHsl.l, 18), sFactor: 0.8 },
    950: { l: Math.min(baseHsl.l, 11), sFactor: 0.75 },
  };

  const scale = {};
  for (const [stop, spec] of Object.entries(specs)) {
    if (spec.exact) {
      scale[stop] = {
        hex: rgbToHex(baseRgb),
        rgb: baseRgb,
        hsl: baseHsl,
        rgbTriplet: formatRgbTriplet(baseRgb),
        hslToken: formatHslToken(baseHsl),
      };
    } else {
      const hsl = {
        h: baseHsl.h,
        s: Math.min(100, baseHsl.s * spec.sFactor),
        l: spec.l,
      };
      const rgb = hslToRgb(hsl);
      scale[stop] = {
        hex: rgbToHex(rgb),
        rgb,
        hsl,
        rgbTriplet: formatRgbTriplet(rgb),
        hslToken: formatHslToken(hsl),
      };
    }
  }
  return scale;
}

export const ACCENT_SCALE = generateAccentScale(ACCENT_COLOR);

// ---------------------------------------------------------------------------
// 3. Complete Application Theme Tokens (Light & Dark Mode)
// ---------------------------------------------------------------------------
export const PALETTE = {
  accent: {
    base: ACCENT_COLOR,
    scale: ACCENT_SCALE,
    primaryHsl: ACCENT_SCALE[500].hslToken,
    ringHsl: ACCENT_SCALE[500].hslToken,
    foregroundHsl: "0 0% 100%",
    panelGlowLight: `radial-gradient(ellipse 85% 170px at 0% 0%, ${formatRgba(
      ACCENT_SCALE[200].rgb,
      0.85
    )} 0%, ${formatRgba(ACCENT_SCALE[100].rgb, 0.4)} 45%, transparent 100%)`,
    panelGlowDark: `radial-gradient(ellipse 85% 170px at 0% 0%, ${formatRgba(
      ACCENT_SCALE[700].rgb,
      0.48
    )} 0%, ${formatRgba(ACCENT_SCALE[900].rgb, 0.24)} 45%, transparent 100%)`,
    typstHoverFill: formatRgba(ACCENT_SCALE[500].rgb, 0.18),
    typstHoverStroke: formatRgba(ACCENT_SCALE[500].rgb, 0.6),
  },

  // Light Mode — Warm Neutral Palette (zero cold blue tints)
  light: {
    background: "40 20% 98.5%", // #faf9f7
    foreground: "222.2 84% 4.9%",
    card: "0 0% 100%",
    cardForeground: "222.2 84% 4.9%",
    popover: "0 0% 100%",
    popoverForeground: "222.2 84% 4.9%",
    secondary: "35 15% 96%",
    secondaryForeground: "222.2 47.4% 11.2%",
    muted: "35 15% 96%",
    mutedForeground: "215.4 16.3% 46.9%",
    destructive: "0 84.2% 60.2%",
    destructiveForeground: "0 0% 100%",
    border: "35 10% 91%",
    input: "35 10% 91%",
    canvasHex: "#faf9f7",
    scrollbarTrack: "#f5f4f0",
    scrollbarThumb: "#dcd8d0",
    scrollbarThumbHover: "#bab4a9",
  },

  // Dark Mode — Surface Elevation Over Outlines
  dark: {
    background: "0 0% 3.9%", // #0a0a0a
    foreground: "0 0% 98%",
    card: "0 0% 9%", // #171717
    cardForeground: "0 0% 98%",
    popover: "0 0% 9%",
    popoverForeground: "0 0% 98%",
    secondary: "0 0% 14.9%", // #262626
    secondaryForeground: "0 0% 98%",
    muted: "0 0% 14.9%",
    mutedForeground: "0 0% 63.9%",
    destructive: "0 62.8% 30.6%",
    destructiveForeground: "0 0% 98%",
    border: "0 0% 14.9%",
    input: "0 0% 20%",
    neutral850Hex: "#1f1f1f",
    scrollbarTrack: "#171717",
    scrollbarThumb: "#262626",
    scrollbarThumbHover: "#404040",
  },

  radius: "1rem",
};

/**
 * Generates CSS custom property declarations for `:root` and `.dark`
 * injected directly by the Tailwind plugin in `tailwind.config.js`.
 */
export function buildCssVariables() {
  const brandRgbVars = {};
  for (const [stop, token] of Object.entries(ACCENT_SCALE)) {
    brandRgbVars[`--kf-brand-${stop}`] = token.rgbTriplet;
  }

  return {
    ":root": {
      ...brandRgbVars,
      "--kf-accent-base": ACCENT_COLOR,
      "--kf-panel-glow": PALETTE.accent.panelGlowLight,
      "--kf-typst-hover-fill": PALETTE.accent.typstHoverFill,
      "--kf-typst-hover-stroke": PALETTE.accent.typstHoverStroke,
      "--kf-scrollbar-track": PALETTE.light.scrollbarTrack,
      "--kf-scrollbar-thumb": PALETTE.light.scrollbarThumb,
      "--kf-scrollbar-thumb-hover": PALETTE.light.scrollbarThumbHover,

      "--background": PALETTE.light.background,
      "--foreground": PALETTE.light.foreground,
      "--card": PALETTE.light.card,
      "--card-foreground": PALETTE.light.cardForeground,
      "--popover": PALETTE.light.popover,
      "--popover-foreground": PALETTE.light.popoverForeground,
      "--primary": PALETTE.accent.primaryHsl,
      "--primary-foreground": PALETTE.accent.foregroundHsl,
      "--secondary": PALETTE.light.secondary,
      "--secondary-foreground": PALETTE.light.secondaryForeground,
      "--muted": PALETTE.light.muted,
      "--muted-foreground": PALETTE.light.mutedForeground,
      "--accent": PALETTE.accent.primaryHsl,
      "--accent-foreground": PALETTE.accent.foregroundHsl,
      "--destructive": PALETTE.light.destructive,
      "--destructive-foreground": PALETTE.light.destructiveForeground,
      "--border": PALETTE.light.border,
      "--input": PALETTE.light.input,
      "--ring": PALETTE.accent.ringHsl,
      "--radius": PALETTE.radius,
    },
    ".dark": {
      "color-scheme": "dark",
      "--kf-panel-glow": PALETTE.accent.panelGlowDark,
      "--kf-scrollbar-track": PALETTE.dark.scrollbarTrack,
      "--kf-scrollbar-thumb": PALETTE.dark.scrollbarThumb,
      "--kf-scrollbar-thumb-hover": PALETTE.dark.scrollbarThumbHover,

      "--background": PALETTE.dark.background,
      "--foreground": PALETTE.dark.foreground,
      "--card": PALETTE.dark.card,
      "--card-foreground": PALETTE.dark.cardForeground,
      "--popover": PALETTE.dark.popover,
      "--popover-foreground": PALETTE.dark.popoverForeground,
      "--primary": PALETTE.accent.primaryHsl,
      "--primary-foreground": PALETTE.accent.foregroundHsl,
      "--secondary": PALETTE.dark.secondary,
      "--secondary-foreground": PALETTE.dark.secondaryForeground,
      "--muted": PALETTE.dark.muted,
      "--muted-foreground": PALETTE.dark.mutedForeground,
      "--accent": PALETTE.accent.primaryHsl,
      "--accent-foreground": PALETTE.accent.foregroundHsl,
      "--destructive": PALETTE.dark.destructive,
      "--destructive-foreground": PALETTE.dark.destructiveForeground,
      "--border": PALETTE.dark.border,
      "--input": PALETTE.dark.input,
      "--ring": PALETTE.accent.ringHsl,
    },
  };
}
