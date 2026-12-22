import colors from "tailwindcss/colors";
import plugin from "tailwindcss/plugin";
import { ACCENT_SCALE, PALETTE, buildCssVariables } from "./src/theme/palette.js";

const brandColors = Object.fromEntries(
  Object.keys(ACCENT_SCALE).map((stop) => [
    stop,
    `rgb(var(--kf-brand-${stop}) / <alpha-value>)`,
  ])
);

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      spacing: {
        "7.5": "1.875rem",
        "9.5": "2.375rem",
      },
      colors: {
        brand: brandColors,
        slate: {
          ...colors.slate,
          50: PALETTE.light.canvasHex,
        },
        neutral: {
          850: PALETTE.dark.neutral850Hex,
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase(buildCssVariables());
    }),
  ],
};
