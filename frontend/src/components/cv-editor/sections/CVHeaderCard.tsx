import React from "react";
import { User, ChevronDown, Sparkles } from "lucide-react";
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
  }) => {
    return (
      <div className="rounded-2xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 kf-panel-glow shadow-none">
        <div
          className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6 sm:py-5 cursor-pointer select-none"
          onClick={onToggleExpand}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <User className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
            <h3 className="font-semibold text-sm text-slate-900 dark:text-neutral-100 truncate">
              Nagłówek dokumentu i dane kontaktowe
            </h3>
            {!isExpanded && fullName && (
              <span className="hidden sm:inline-block text-xs text-slate-500 dark:text-neutral-400 font-normal truncate max-w-[200px]">
                — {fullName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand();
            }}
            aria-expanded={isExpanded}
            className="h-8 w-9 rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50 hover:bg-stone-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-slate-600 hover:text-slate-900 dark:text-neutral-300 dark:hover:text-white transition-colors cursor-pointer flex items-center justify-center shrink-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            title={isExpanded ? "Zwiń nagłówek" : "Rozwiń nagłówek"}
            aria-label={isExpanded ? "Zwiń nagłówek" : "Rozwiń nagłówek"}
          >
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform duration-200",
                isExpanded && "rotate-180"
              )}
            />
          </button>
        </div>

        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-in-out",
            isExpanded
              ? "grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0 pointer-events-none"
          )}
        >
          <div className="overflow-hidden min-h-0">
            <div className="border-t border-slate-100 dark:border-neutral-800/80 px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950/50 hover:bg-brand-100 dark:hover:bg-brand-900/60 rounded-xl border border-brand-200/80 dark:border-transparent transition-colors cursor-pointer shadow-none"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                        <span>
                          Użyj z oferty:{" "}
                          <strong className="font-semibold">{suggestedJobTitle}</strong>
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
          </div>
        </div>
      </div>
    );
  }
);

CVHeaderCard.displayName = "CVHeaderCard";
