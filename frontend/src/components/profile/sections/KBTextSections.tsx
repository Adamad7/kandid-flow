import React from "react";
import { Textarea } from "../../ui/Textarea";
import { TagChipInput } from "../../cv-editor/sections/TagChipInput";
import { formatPolishCount } from "../kbHelpers";

export interface KBSummarySectionProps {
  content: string;
  onChange: (content: string) => void;
}

export const KBSummarySection: React.FC<KBSummarySectionProps> = ({
  content,
  onChange,
}) => {
  return (
    <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 space-y-3">
      <p className="text-xs text-slate-500 dark:text-neutral-400">
        Główny biogram zawodowy — służy jako baza kontekstowa, z której AI buduje zwięzłe podsumowanie pod każdą ofertę pracy.
      </p>
      <Textarea
        value={content}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Napisz krótki biogram opisujący Twoje kluczowe kompetencje, lata doświadczenia i domenę..."
        rows={7}
      />
    </div>
  );
};

export interface KBInterestsSectionProps {
  items: string[];
  onChange: (items: string[]) => void;
}

export const KBInterestsSection: React.FC<KBInterestsSectionProps> = ({
  items,
  onChange,
}) => {
  return (
    <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-neutral-400">
          Wpisz zainteresowanie i naciśnij Enter lub przecinek, aby dodać tag.
        </p>
        <span className="text-xs font-medium text-slate-400 dark:text-neutral-500 tabular-nums shrink-0">
          {formatPolishCount(
            items.length,
            "pozycja",
            "pozycje",
            "pozycji"
          )}
        </span>
      </div>
      <TagChipInput
        label="Lista zainteresowań"
        value={items}
        onChange={onChange}
        placeholder="np. Kolarstwo gravelowe, Druk 3D, Homelab, Elektronika..."
      />
    </div>
  );
};

export interface KBClauseSectionProps {
  content: string;
  onChange: (content: string) => void;
}

export const KBClauseSection: React.FC<KBClauseSectionProps> = ({
  content,
  onChange,
}) => {
  return (
    <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 space-y-3">
      <p className="text-xs text-slate-500 dark:text-neutral-400">
        Treść klauzuli zgody na przetwarzanie danych osobowych w procesie rekrutacji.
      </p>
      <Textarea
        value={content}
        onChange={(e) => onChange(e.target.value)}
        rows={5}
        placeholder="Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z RODO..."
      />
    </div>
  );
};

export interface KBCustomSectionProps {
  content: string;
  items: string[];
  onChangeContent: (content: string) => void;
  onChangeItems: (items: string[]) => void;
}

export const KBCustomSection: React.FC<KBCustomSectionProps> = ({
  content,
  items,
  onChangeContent,
  onChangeItems,
}) => {
  return (
    <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 space-y-4">
      <Textarea
        label="Treść opisowa sekcji (opcjonalnie)"
        value={content}
        onChange={(e) => onChangeContent(e.target.value)}
        placeholder="Wpisz opis lub treść akapitu dla tej sekcji..."
        rows={4}
      />

      <Textarea
        label="Elementy listy punktowanej (każdy element w nowej linii, opcjonalnie)"
        value={items.join("\n")}
        onChange={(e) => onChangeItems(e.target.value.split("\n"))}
        placeholder="Publikacja naukowa w IEEE (2024)&#10;Prelekcja na konferencji PyCon PL..."
        rows={4}
      />
    </div>
  );
};
