import React, { useState } from "react";
import {
  RotateCcw,
  Type,
  AlignLeft,
  Maximize2,
  Sliders,
  Palette,
  Check,
  Plus,
  Minus,
  ChevronDown,
  Link2,
} from "lucide-react";
import type {
  CVStyling,
  CVElementStyle,
  CVLinkDisplayMode,
  FontWeight,
} from "../../types";
import { Button } from "../ui/Button";
import { cn } from "../../lib/utils";

export interface CVStylePanelProps {
  styling: CVStyling;
  onChange: (styling: CVStyling) => void;
}

export const ACCENT_COLOR_PRESETS = [
  { name: "Niebieski (domyślny)", label: "Niebieski", hex: "#2563eb" },
  { name: "Indygo", label: "Indygo", hex: "#4f46e5" },
  { name: "Szmaragdowy", label: "Szmaragdowy", hex: "#059669" },
  { name: "Morski / Teal", label: "Morski", hex: "#0d9488" },
  { name: "Karminowy / Czerwony", label: "Karminowy", hex: "#dc2626" },
  { name: "Bursztynowy", label: "Bursztynowy", hex: "#d97706" },
  { name: "Grafitowy", label: "Grafitowy", hex: "#334155" },
  { name: "Ciemny / Czarny", label: "Ciemny", hex: "#111827" },
];

interface DensityPreset {
  id: "compact" | "standard" | "spacious";
  label: string;
  description: string;
  values: Pick<
    CVStyling,
    | "margin_x_cm"
    | "margin_y_cm"
    | "section_spacing_em"
    | "section_text_line_height_em"
  >;
}

const DENSITY_PRESETS: DensityPreset[] = [
  {
    id: "compact",
    label: "Zwarty",
    description: "Więcej treści na stronie",
    values: {
      margin_x_cm: 1.2,
      margin_y_cm: 1.1,
      section_spacing_em: 0.55,
      section_text_line_height_em: 0.5,
    },
  },
  {
    id: "standard",
    label: "Standardowy",
    description: "Zbalansowane proporcje",
    values: {
      margin_x_cm: 1.6,
      margin_y_cm: 1.5,
      section_spacing_em: 0.75,
      section_text_line_height_em: 0.6,
    },
  },
  {
    id: "spacious",
    label: "Przestronny",
    description: "Więcej światła i marginesów",
    values: {
      margin_x_cm: 2.0,
      margin_y_cm: 1.9,
      section_spacing_em: 1.0,
      section_text_line_height_em: 0.75,
    },
  },
];

const HEX_COLOR_REGEX =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const isValidHex = (hex?: string): boolean => {
  return typeof hex === "string" && HEX_COLOR_REGEX.test(hex);
};

const getValidPickerHex = (hex?: string): string => {
  if (!hex || typeof hex !== "string") return "#2563eb";
  if (/^#[0-9a-fA-F]{6}$/i.test(hex)) {
    return hex;
  }
  if (/^#[0-9a-fA-F]{3}$/i.test(hex)) {
    const r = hex[1];
    const g = hex[2];
    const b = hex[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return "#2563eb";
};

const approxEqual = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;

export const AVAILABLE_FONTS = [
  { value: "Inter", label: "Inter (Domyślna, nowoczesna bezszeryfowa)" },
  { value: "Lato", label: "Lato (Elegancka bezszeryfowa)" },
  { value: "Roboto", label: "Roboto (Nowoczesna bezszeryfowa)" },
  { value: "Open Sans", label: "Open Sans (Czytelna bezszeryfowa)" },
  { value: "Liberation Sans", label: "Liberation Sans (Bezszeryfowa)" },
  { value: "Arial", label: "Arial (Standardowa bezszeryfowa)" },
  { value: "DejaVu Sans", label: "DejaVu Sans (Techniczna bezszeryfowa)" },
  { value: "Times New Roman", label: "Times New Roman (Klasyczna szeryfowa)" },
  { value: "Georgia", label: "Georgia (Elegancka szeryfowa)" },
  { value: "Liberation Serif", label: "Liberation Serif (Szeryfowa)" },
  { value: "Courier New", label: "Courier New (Monospace)" },
];

export const FONT_WEIGHTS: { value: FontWeight; label: string }[] = [
  { value: "regular", label: "Zwykła" },
  { value: "medium", label: "Średnia" },
  { value: "semibold", label: "Półgruba" },
  { value: "bold", label: "Pogrubiona" },
];

export const DEFAULT_CV_STYLING: CVStyling = {
  accent_color: "#2563eb",
  document_font_family: "Inter",
  link_display_mode: "url",
  full_name: {
    font_family: "Inter",
    font_size_pt: 21.0,
    font_weight: "bold",
  },
  job_title: {
    font_family: "Inter",
    font_size_pt: 11.0,
    font_weight: "semibold",
  },
  contact_info: {
    font_family: "Inter",
    font_size_pt: 8.5,
    font_weight: "regular",
  },
  section_headings: {
    font_family: "Inter",
    font_size_pt: 10.5,
    font_weight: "bold",
  },
  section_text: {
    font_family: "Inter",
    font_size_pt: 9.5,
    font_weight: "regular",
  },
  clause: {
    font_family: "Inter",
    font_size_pt: 7.0,
    font_weight: "regular",
  },
  heading_line_height_em: 0.65,
  section_text_line_height_em: 0.6,
  margin_x_cm: 1.6,
  margin_y_cm: 1.5,
  section_spacing_em: 0.75,
};

type TypographyElementKey = keyof Pick<
  CVStyling,
  | "full_name"
  | "job_title"
  | "contact_info"
  | "section_headings"
  | "section_text"
  | "clause"
>;

interface ElementConfigItem {
  key: TypographyElementKey;
  label: string;
  description: string;
  minPt: number;
  maxPt: number;
  stepPt: number;
}

const ELEMENT_CONFIGS: ElementConfigItem[] = [
  {
    key: "full_name",
    label: "Imię i nazwisko",
    description: "Główny nagłówek dokumentu",
    minPt: 12,
    maxPt: 32,
    stepPt: 0.5,
  },
  {
    key: "job_title",
    label: "Stanowisko / Nagłówek zawodowy",
    description: "Tytuł profesjonalny pod nazwiskiem",
    minPt: 8,
    maxPt: 18,
    stepPt: 0.5,
  },
  {
    key: "contact_info",
    label: "Dane kontaktowe",
    description: "E-mail, telefon, lokalizacja, linki",
    minPt: 6,
    maxPt: 12,
    stepPt: 0.5,
  },
  {
    key: "section_headings",
    label: "Nagłówki sekcji",
    description: "Tytuły bloków: Doświadczenie, Umiejętności itp.",
    minPt: 8,
    maxPt: 16,
    stepPt: 0.5,
  },
  {
    key: "section_text",
    label: "Treść sekcji",
    description: "Podstawowy tekst wpisów, opisów i punktów",
    minPt: 7,
    maxPt: 14,
    stepPt: 0.5,
  },
  {
    key: "clause",
    label: "Klauzula RODO",
    description: "Zgoda na przetwarzanie danych na dole strony",
    minPt: 5,
    maxPt: 10,
    stepPt: 0.5,
  },
];

const SELECT_CLASSES =
  "flex h-9 w-full rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-3 py-1 text-xs text-slate-900 dark:text-neutral-100 shadow-none outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer";

const STEPPER_BUTTON_CLASSES =
  "h-6 w-6 flex items-center justify-center rounded-md border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors shrink-0 shadow-none cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40";

const NUMBER_INPUT_CLASSES =
  "w-12 h-6 text-center text-[11px] font-mono font-semibold rounded-md border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors shadow-none";

interface StyleRangeControlProps {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  decimals: number;
  onChange: (nextVal: number) => void;
  onReset?: () => void;
  resetTitle?: string;
}

const StyleRangeControl: React.FC<StyleRangeControlProps> = ({
  label,
  hint,
  value,
  min,
  max,
  step,
  unit,
  decimals,
  onChange,
  onReset,
  resetTitle,
}) => {
  const precision = Math.pow(10, decimals);

  const stepDown = () => {
    const next = Math.max(
      min,
      Math.round((value - step) * precision) / precision
    );
    onChange(next);
  };

  const stepUp = () => {
    const next = Math.min(
      max,
      Math.round((value + step) * precision) / precision
    );
    onChange(next);
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5">
      <label
        title={hint}
        className="text-xs font-medium text-slate-700 dark:text-neutral-200 sm:w-32 shrink-0 truncate"
      >
        {label}
      </label>

      <div className="flex-1 flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={stepDown}
          disabled={value <= min}
          className={STEPPER_BUTTON_CLASSES}
          title="Zmniejsz wartość"
          aria-label={`Zmniejsz: ${label}`}
        >
          <Minus className="h-3 w-3" />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          aria-label={label}
          className="flex-1 min-w-[60px] h-1.5 bg-slate-200 dark:bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-brand-500"
        />
        <button
          type="button"
          onClick={stepUp}
          disabled={value >= max}
          className={STEPPER_BUTTON_CLASSES}
          title="Zwiększ wartość"
          aria-label={`Zwiększ: ${label}`}
        >
          <Plus className="h-3 w-3" />
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-label={`${label} (${unit})`}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (!isNaN(parsed)) {
                onChange(Math.min(max, Math.max(min, parsed)));
              }
            }}
            className={NUMBER_INPUT_CLASSES}
          />
          <span className="text-[11px] font-mono text-slate-400 dark:text-neutral-500 w-5 select-none">
            {unit}
          </span>
        </div>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
            title={resetTitle || hint || "Przywróć wartość domyślną"}
            aria-label={`Przywróć domyślną wartość: ${label}`}
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
};

export const CVStylePanel: React.FC<CVStylePanelProps> = ({
  styling,
  onChange,
}) => {
  const [expandedTypographyKey, setExpandedTypographyKey] =
    useState<TypographyElementKey | null>(null);

  const currentStyling: CVStyling = {
    ...DEFAULT_CV_STYLING,
    ...styling,
    accent_color: styling?.accent_color || DEFAULT_CV_STYLING.accent_color,
    link_display_mode:
      styling?.link_display_mode || DEFAULT_CV_STYLING.link_display_mode,
    full_name: { ...DEFAULT_CV_STYLING.full_name, ...(styling?.full_name || {}) },
    job_title: { ...DEFAULT_CV_STYLING.job_title, ...(styling?.job_title || {}) },
    contact_info: {
      ...DEFAULT_CV_STYLING.contact_info,
      ...(styling?.contact_info || {}),
    },
    section_headings: {
      ...DEFAULT_CV_STYLING.section_headings,
      ...(styling?.section_headings || {}),
    },
    section_text: {
      ...DEFAULT_CV_STYLING.section_text,
      ...(styling?.section_text || {}),
    },
    clause: { ...DEFAULT_CV_STYLING.clause, ...(styling?.clause || {}) },
  };

  const activeDensityPresetId =
    DENSITY_PRESETS.find(
      (preset) =>
        approxEqual(currentStyling.margin_x_cm, preset.values.margin_x_cm) &&
        approxEqual(currentStyling.margin_y_cm, preset.values.margin_y_cm) &&
        approxEqual(
          currentStyling.section_spacing_em,
          preset.values.section_spacing_em
        ) &&
        approxEqual(
          currentStyling.section_text_line_height_em,
          preset.values.section_text_line_height_em
        )
    )?.id ?? null;

  const handleApplyDensityPreset = (preset: DensityPreset) => {
    onChange({
      ...currentStyling,
      ...preset.values,
    });
  };

  const handleAccentColorChange = (newColor: string) => {
    onChange({
      ...currentStyling,
      accent_color: newColor,
    });
  };

  const handleLinkDisplayModeChange = (mode: CVLinkDisplayMode) => {
    onChange({
      ...currentStyling,
      link_display_mode: mode,
    });
  };

  const handleDocumentFontChange = (newFont: string) => {
    onChange({
      ...currentStyling,
      document_font_family: newFont,
      full_name: { ...currentStyling.full_name, font_family: newFont },
      job_title: { ...currentStyling.job_title, font_family: newFont },
      contact_info: { ...currentStyling.contact_info, font_family: newFont },
      section_headings: {
        ...currentStyling.section_headings,
        font_family: newFont,
      },
      section_text: { ...currentStyling.section_text, font_family: newFont },
      clause: { ...currentStyling.clause, font_family: newFont },
    });
  };

  const handleElementStyleChange = (
    elementKey: TypographyElementKey,
    patch: Partial<CVElementStyle>
  ) => {
    onChange({
      ...currentStyling,
      [elementKey]: {
        ...currentStyling[elementKey],
        ...patch,
      },
    });
  };

  const handleElementReset = (elementKey: TypographyElementKey) => {
    const activeDocFont =
      currentStyling.document_font_family ||
      DEFAULT_CV_STYLING.document_font_family;
    const defaultElem = DEFAULT_CV_STYLING[elementKey];
    onChange({
      ...currentStyling,
      [elementKey]: {
        font_family: activeDocFont,
        font_size_pt: defaultElem.font_size_pt,
        font_weight: defaultElem.font_weight,
      },
    });
  };

  const handleResetToDefaults = () => {
    onChange({ ...DEFAULT_CV_STYLING });
  };

  const getWeightLabel = (weight: FontWeight) =>
    FONT_WEIGHTS.find((w) => w.value === weight)?.label || weight;

  return (
    <div className="space-y-3.5 pb-6">
      {/* Compact Header Strip */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300 flex items-center gap-1.5">
          <Sliders className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
          <span>Stylizacja dokumentu</span>
        </h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleResetToDefaults}
          className="text-xs h-7 px-2.5 shrink-0 text-slate-600 dark:text-neutral-300 border-slate-200 dark:border-transparent dark:bg-neutral-800 hover:bg-stone-100 dark:hover:bg-neutral-700 rounded-lg"
          title="Przywróć wartości domyślne dla całego stylu"
        >
          <RotateCcw className="h-3 w-3 mr-1" />
          Domyślny styl
        </Button>
      </div>

      {/* 1. Global Appearance: Accent Color, Base Font & Link Display */}
      <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4 shadow-none space-y-4">
        {/* Accent Color */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Palette className="h-4 w-4 text-brand-600 dark:text-brand-400" />
              <span className="font-semibold text-sm text-slate-900 dark:text-white">
                Kolor akcentu CV
              </span>
              <button
                type="button"
                onClick={() =>
                  handleAccentColorChange(DEFAULT_CV_STYLING.accent_color)
                }
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                title="Przywróć domyślny kolor akcentu"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="text-[11px] font-mono font-medium text-slate-600 dark:text-neutral-300 bg-stone-100 dark:bg-neutral-800 px-2 py-0.5 rounded-full flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-black/10 dark:border-white/10"
                style={{
                  backgroundColor: isValidHex(currentStyling.accent_color)
                    ? currentStyling.accent_color
                    : "#2563eb",
                }}
              />
              <span>{currentStyling.accent_color}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ACCENT_COLOR_PRESETS.map((swatch) => {
              const isSelected =
                currentStyling.accent_color.toLowerCase() ===
                swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => handleAccentColorChange(swatch.hex)}
                  title={`${swatch.name} (${swatch.hex})`}
                  aria-label={`${swatch.name} (${swatch.hex})`}
                  className={cn(
                    "aspect-square h-7 w-7 rounded-lg flex items-center justify-center transition-all cursor-pointer shadow-none border",
                    isSelected
                      ? "ring-2 ring-brand-500 ring-offset-2 dark:ring-offset-neutral-900 border-white/50 scale-105"
                      : "border-black/10 dark:border-white/10 hover:scale-105"
                  )}
                  style={{ backgroundColor: swatch.hex }}
                >
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 text-white drop-shadow-md" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="color"
              id="cv-accent-color-picker"
              aria-label="Próbnik koloru akcentu"
              value={getValidPickerHex(currentStyling.accent_color)}
              onChange={(e) =>
                handleAccentColorChange(e.target.value.toLowerCase())
              }
              className="h-8 w-10 cursor-pointer rounded-lg border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-950 p-0.5 shadow-none outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40"
            />
            <input
              type="text"
              id="accent-color-hex"
              aria-label="Własny kolor akcentu HEX"
              value={currentStyling.accent_color}
              onChange={(e) => {
                let val = e.target.value.trim();
                if (val.length > 0 && !val.startsWith("#")) {
                  val = `#${val}`;
                }
                handleAccentColorChange(val);
              }}
              placeholder="#2563eb"
              maxLength={9}
              className="block flex-1 h-8 rounded-lg border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-neutral-100 shadow-none placeholder:text-slate-400 dark:placeholder:text-neutral-500 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors"
            />
          </div>
        </div>

        {/* Base Document Font */}
        <div className="border-t border-slate-100 dark:border-neutral-800/80 pt-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Type className="h-4 w-4 text-brand-600 dark:text-brand-400" />
              <label
                htmlFor="global-font-select"
                className="font-semibold text-sm text-slate-900 dark:text-white"
              >
                Czcionka bazowa dokumentu
              </label>
              <button
                type="button"
                onClick={() =>
                  handleDocumentFontChange(
                    DEFAULT_CV_STYLING.document_font_family
                  )
                }
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                title="Przywróć domyślny krój czcionki"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="text-[11px] font-medium text-brand-600 dark:text-brand-400">
              Zmienia całość
            </span>
          </div>

          <select
            id="global-font-select"
            value={currentStyling.document_font_family || "Inter"}
            onChange={(e) => handleDocumentFontChange(e.target.value)}
            className={SELECT_CLASSES}
          >
            {AVAILABLE_FONTS.map((f) => (
              <option
                key={f.value}
                value={f.value}
                className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
              >
                {f.label}
              </option>
            ))}
          </select>
        </div>

        {/* Link display mode */}
        <div className="border-t border-slate-100 dark:border-neutral-800/80 pt-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Link2 className="h-4 w-4 text-brand-600 dark:text-brand-400" />
              <span className="font-semibold text-sm text-slate-900 dark:text-white">
                Wyświetlanie linków w CV
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
              Klikalne w PDF
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Tryb wyświetlania linków w CV"
            className="grid grid-cols-2 gap-2"
          >
            {(
              [
                {
                  value: "url",
                  title: "Pełny adres",
                  example: "github.com/jan",
                },
                {
                  value: "label",
                  title: "Krótka etykieta",
                  example: "GitHub, LinkedIn",
                },
              ] as const
            ).map((option) => {
              const isActive =
                (currentStyling.link_display_mode || "url") === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  onClick={() => handleLinkDisplayModeChange(option.value)}
                  className={cn(
                    "flex flex-col items-start gap-0.5 rounded-xl px-3 py-2 text-left transition-all cursor-pointer border outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                    isActive
                      ? "bg-brand-50/80 dark:bg-brand-950/40 border-brand-500/60 dark:border-brand-500/50 text-brand-700 dark:text-brand-300"
                      : "bg-slate-50/60 dark:bg-neutral-950 border-slate-200 dark:border-transparent text-slate-700 dark:text-neutral-300 hover:bg-stone-100/80 dark:hover:bg-neutral-800/70"
                  )}
                >
                  <span className="text-xs font-semibold">{option.title}</span>
                  <span
                    className={cn(
                      "text-[11px] font-mono",
                      isActive
                        ? "text-brand-600/80 dark:text-brand-400/90"
                        : "text-slate-400 dark:text-neutral-500"
                    )}
                  >
                    {option.example}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Density Presets + Compact Inline Spacing, Line Gap & Margins */}
      <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4 shadow-none space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Maximize2 className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <h4 className="font-semibold text-sm text-slate-900 dark:text-neutral-100">
              Gęstość, odstępy i marginesy
            </h4>
          </div>

          {/* Compact Density Presets */}
          <div
            role="group"
            aria-label="Presety gęstości układu"
            className="inline-flex items-center rounded-lg bg-stone-100 dark:bg-neutral-950 p-0.5 border border-slate-200/80 dark:border-transparent"
          >
            {DENSITY_PRESETS.map((preset) => {
              const isActive = activeDensityPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => handleApplyDensityPreset(preset)}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                    isActive
                      ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400"
                      : "bg-transparent text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-neutral-800/80">
          <StyleRangeControl
            label="Marginesy boczne"
            hint="Marginesy lewy / prawy (domyślnie 1.6 cm)"
            value={currentStyling.margin_x_cm}
            min={0.5}
            max={3.5}
            step={0.1}
            unit="cm"
            decimals={1}
            onChange={(val) =>
              onChange({ ...currentStyling, margin_x_cm: val })
            }
            onReset={() =>
              onChange({
                ...currentStyling,
                margin_x_cm: DEFAULT_CV_STYLING.margin_x_cm,
              })
            }
          />

          <StyleRangeControl
            label="Marginesy pionowe"
            hint="Marginesy górny / dolny (domyślnie 1.5 cm)"
            value={currentStyling.margin_y_cm}
            min={0.5}
            max={3.5}
            step={0.1}
            unit="cm"
            decimals={1}
            onChange={(val) =>
              onChange({ ...currentStyling, margin_y_cm: val })
            }
            onReset={() =>
              onChange({
                ...currentStyling,
                margin_y_cm: DEFAULT_CV_STYLING.margin_y_cm,
              })
            }
          />

          <StyleRangeControl
            label="Odstęp sekcji"
            hint="Pionowy dystans między sekcjami (domyślnie 0.75 em)"
            value={currentStyling.section_spacing_em}
            min={0.1}
            max={2.0}
            step={0.05}
            unit="em"
            decimals={2}
            onChange={(val) =>
              onChange({ ...currentStyling, section_spacing_em: val })
            }
            onReset={() =>
              onChange({
                ...currentStyling,
                section_spacing_em: DEFAULT_CV_STYLING.section_spacing_em,
              })
            }
          />

          <StyleRangeControl
            label="Interlinia"
            hint="Odstęp między liniami tekstu (domyślnie 0.60 em)"
            value={currentStyling.section_text_line_height_em}
            min={0.4}
            max={1.5}
            step={0.05}
            unit="em"
            decimals={2}
            onChange={(val) =>
              onChange({
                ...currentStyling,
                section_text_line_height_em: val,
              })
            }
            onReset={() =>
              onChange({
                ...currentStyling,
                section_text_line_height_em:
                  DEFAULT_CV_STYLING.section_text_line_height_em,
              })
            }
          />
        </div>
      </div>

      {/* 3. Individual Typography Elements */}
      <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4 shadow-none space-y-2">
        <div className="flex items-center gap-1.5">
          <AlignLeft className="h-4 w-4 text-brand-600 dark:text-brand-400" />
          <h4 className="font-semibold text-sm text-slate-900 dark:text-white">
            Typografia poszczególnych elementów
          </h4>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-neutral-800/80">
          {ELEMENT_CONFIGS.map((elem) => {
            const elStyle = currentStyling[elem.key] || {};
            const fontVal =
              elStyle.font_family ||
              currentStyling.document_font_family ||
              "Inter";
            const weightVal = (elStyle.font_weight || "regular") as FontWeight;
            const sizeVal = elStyle.font_size_pt ?? elem.minPt;
            const isOpen = expandedTypographyKey === elem.key;

            return (
              <div key={elem.key} className="py-2 first:pt-1 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTypographyKey(isOpen ? null : elem.key)
                    }
                    className="flex-1 flex items-center justify-between gap-2 text-left py-1 rounded-lg hover:bg-stone-50 dark:hover:bg-neutral-800/35 px-2 -mx-2 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                    aria-expanded={isOpen}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-slate-900 dark:text-neutral-100">
                        {elem.label}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-neutral-500 truncate">
                        {fontVal} • {sizeVal.toFixed(1)} pt •{" "}
                        {getWeightLabel(weightVal)}
                      </div>
                    </div>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 text-slate-400 dark:text-neutral-500 transition-transform duration-150 shrink-0",
                        isOpen && "rotate-180 text-brand-600 dark:text-brand-400"
                      )}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleElementReset(elem.key)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
                    title="Przywróć domyślne dla tego elementu"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                {isOpen && (
                  <div className="pt-2.5 pb-1 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-neutral-400">
                          Krój czcionki
                        </label>
                        <select
                          value={fontVal}
                          onChange={(e) =>
                            handleElementStyleChange(elem.key, {
                              font_family: e.target.value,
                            })
                          }
                          className={SELECT_CLASSES}
                        >
                          {AVAILABLE_FONTS.map((f) => (
                            <option
                              key={f.value}
                              value={f.value}
                              className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
                            >
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-neutral-400">
                          Grubość
                        </label>
                        <select
                          value={weightVal}
                          onChange={(e) =>
                            handleElementStyleChange(elem.key, {
                              font_weight: e.target.value as FontWeight,
                            })
                          }
                          className={SELECT_CLASSES}
                        >
                          {FONT_WEIGHTS.map((w) => (
                            <option
                              key={w.value}
                              value={w.value}
                              className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
                            >
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <StyleRangeControl
                      label="Rozmiar czcionki"
                      value={sizeVal}
                      min={elem.minPt}
                      max={elem.maxPt}
                      step={elem.stepPt}
                      unit="pt"
                      decimals={1}
                      onChange={(val) =>
                        handleElementStyleChange(elem.key, {
                          font_size_pt: val,
                        })
                      }
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
