import React from "react";
import { User, ChevronDown, Sparkles, Database, Loader2 } from "lucide-react";
import type { CandidateContactInfo } from "../../../types";
import { Input } from "../../ui/Input";
import { cn } from "../../../lib/utils";

export interface CVHeaderCardProps {
  fullName?: string | null;
  jobTitle?: string | null;
  contactInfo?: CandidateContactInfo | null;
  suggestedJobTitle?: string | null;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onUpdateFullName: (name: string) => void;
  onUpdateJobTitle: (title: string) => void;
  onApplySuggestedJobTitle: () => void;
  onUpdateContactInfo: (field: keyof CandidateContactInfo, value: string) => void;
  onImportFromKB?: () => void;
  isLoadingKB?: boolean;
}

export const CVHeaderCard: React.FC<CVHeaderCardProps> = React.memo(
  ({
    fullName,
    jobTitle,
    contactInfo,
    suggestedJobTitle,
    isExpanded,
    onToggleExpand,
    onUpdateFullName,
    onUpdateJobTitle,
    onApplySuggestedJobTitle,
    onUpdateContactInfo,
    onImportFromKB,
    isLoadingKB = false,
  }) => {
    return (
      <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 shadow-none transition-colors">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-left rounded-xl hover:bg-stone-50/80 dark:hover:bg-neutral-800/45 transition-colors cursor-pointer select-none outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <div className="flex items-center gap-2 min-w-0">
            <User className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
            <span className="font-semibold text-sm text-slate-900 dark:text-neutral-100 truncate">
              Nagłówek i dane kontaktowe
            </span>
            {!isExpanded && fullName && (
              <span className="hidden sm:inline-block text-xs text-slate-500 dark:text-neutral-400 font-normal truncate max-w-[200px]">
                — {fullName}
              </span>
            )}
          </div>
          <ChevronDown
            className={cn(
              "h-4 w-4 text-slate-400 dark:text-neutral-500 transition-transform duration-150 shrink-0",
              isExpanded && "rotate-180 text-brand-600 dark:text-brand-400"
            )}
          />
        </button>

        {isExpanded && (
          <div className="border-t border-slate-100 dark:border-neutral-800/80 px-3.5 pb-3.5 pt-3 space-y-3">
            {onImportFromKB && (
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-neutral-800/70">
                <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                  Dane kontaktowe dla tego CV
                </span>
                <button
                  type="button"
                  onClick={onImportFromKB}
                  disabled={isLoadingKB}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-semibold text-brand-700 dark:text-brand-300 bg-brand-50/80 hover:bg-brand-100 dark:bg-brand-950/45 dark:hover:bg-brand-900/60 border border-brand-200/70 dark:border-transparent transition-colors cursor-pointer disabled:opacity-60 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  {isLoadingKB ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <Database className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>Uzupełnij z bazy wiedzy</span>
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Imię i nazwisko kandydata"
                value={fullName || ""}
                onChange={(e) => onUpdateFullName(e.target.value)}
                data-cv-field="header:full_name"
              />

              <div className="space-y-1.5">
                <Input
                  label="Stanowisko docelowe / Nagłówek zawodowy"
                  value={jobTitle || ""}
                  onChange={(e) => onUpdateJobTitle(e.target.value)}
                  placeholder='np. "Flutter Developer", "Junior DevOps Engineer"'
                  data-cv-field="header:job_title"
                />
                {suggestedJobTitle && jobTitle !== suggestedJobTitle && (
                  <div className="flex items-center pt-0.5">
                    <button
                      type="button"
                      onClick={onApplySuggestedJobTitle}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950/50 hover:bg-brand-100 dark:hover:bg-brand-900/60 rounded-lg border border-brand-200/80 dark:border-transparent transition-colors cursor-pointer shadow-none"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                      <span>
                        Użyj z oferty:{" "}
                        <strong className="font-semibold">
                          {suggestedJobTitle}
                        </strong>
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <Input
                label="Adres e-mail"
                type="email"
                value={contactInfo?.email || ""}
                onChange={(e) => onUpdateContactInfo("email", e.target.value)}
                placeholder="np. jan.kowalski@example.com"
                data-cv-field="header:email"
              />

              <Input
                label="Numer telefonu"
                value={contactInfo?.phone || ""}
                onChange={(e) => onUpdateContactInfo("phone", e.target.value)}
                placeholder="np. +48 500 600 700"
                data-cv-field="header:phone"
              />

              <Input
                label="Lokalizacja"
                value={contactInfo?.location || ""}
                onChange={(e) => onUpdateContactInfo("location", e.target.value)}
                placeholder="np. Warszawa, Polska"
                data-cv-field="header:location"
              />

              <Input
                label="Profil GitHub"
                value={contactInfo?.github || ""}
                onChange={(e) => onUpdateContactInfo("github", e.target.value)}
                placeholder="np. github.com/jankowalski"
                data-cv-field="header:github"
              />

              <Input
                label="Profil LinkedIn"
                value={contactInfo?.linkedin || ""}
                onChange={(e) => onUpdateContactInfo("linkedin", e.target.value)}
                placeholder="np. linkedin.com/in/jankowalski"
                data-cv-field="header:linkedin"
              />

              <Input
                label="Portfolio / WWW"
                value={contactInfo?.portfolio || ""}
                onChange={(e) => onUpdateContactInfo("portfolio", e.target.value)}
                placeholder="np. jankowalski.dev"
                data-cv-field="header:portfolio"
              />
            </div>
          </div>
        )}
      </div>
    );
  }
);

CVHeaderCard.displayName = "CVHeaderCard";
