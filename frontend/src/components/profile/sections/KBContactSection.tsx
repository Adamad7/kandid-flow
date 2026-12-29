import React from "react";
import type { CandidateContactInfo } from "../../../types";
import { Input } from "../../ui/Input";

export interface KBContactSectionProps {
  fullName: string;
  onChangeFullName: (value: string) => void;
  contactInfo: CandidateContactInfo;
  onChangeContactInfo: (next: CandidateContactInfo) => void;
  nameError?: string;
}

export const KBContactSection: React.FC<KBContactSectionProps> = ({
  fullName,
  onChangeFullName,
  contactInfo,
  onChangeContactInfo,
  nameError,
}) => {
  const updateField = (
    field: keyof CandidateContactInfo,
    value: string
  ) => {
    onChangeContactInfo({ ...contactInfo, [field]: value });
  };

  return (
    <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
          Dane podstawowe
        </p>
        <p className="text-xs text-slate-500 dark:text-neutral-400">
          Podstawowe informacje identyfikacyjne i kontaktowe umieszczane w nagłówku generowanego CV.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Imię i nazwisko"
          value={fullName}
          onChange={(e) => onChangeFullName(e.target.value)}
          placeholder="np. Jan Kowalski"
          error={nameError}
          required
        />
        <Input
          label="Adres e-mail"
          type="email"
          value={contactInfo.email || ""}
          onChange={(e) => updateField("email", e.target.value)}
          placeholder="np. jan.kowalski@example.com"
        />
        <Input
          label="Telefon kontaktowy"
          value={contactInfo.phone || ""}
          onChange={(e) => updateField("phone", e.target.value)}
          placeholder="np. +48 123 456 789"
        />
        <Input
          label="Lokalizacja (Miasto, Kraj)"
          value={contactInfo.location || ""}
          onChange={(e) => updateField("location", e.target.value)}
          placeholder="np. Warszawa, Polska"
        />
      </div>

      <div className="pt-4 border-t border-slate-100 dark:border-neutral-800/80 space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
          Profile i linki
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Profil GitHub (URL)"
            value={contactInfo.github || ""}
            onChange={(e) => updateField("github", e.target.value)}
            placeholder="https://github.com/twoj-profil"
          />
          <Input
            label="Profil LinkedIn (URL)"
            value={contactInfo.linkedin || ""}
            onChange={(e) => updateField("linkedin", e.target.value)}
            placeholder="https://linkedin.com/in/twoj-profil"
          />
          <div className="sm:col-span-2">
            <Input
              label="Strona www / Portfolio (URL)"
              value={contactInfo.portfolio || ""}
              onChange={(e) => updateField("portfolio", e.target.value)}
              placeholder="https://twojeportfolio.dev"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
