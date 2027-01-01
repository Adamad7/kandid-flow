import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Database,
  FolderPlus,
  LayoutTemplate,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type {
  CandidateProfileRead,
  CandidateSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  ExperienceSectionBlock,
  InterestsSectionBlock,
  ProjectsSectionBlock,
  SkillsSectionBlock,
  SummarySectionBlock,
} from "../../types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { getSectionIcon } from "./sections/CVSectionCard";
import { getSectionSummaryLabel } from "./pageLayoutUtils";
import type { StandardSectionOption } from "./sectionTemplates";
import {
  getNonEmptyKBCustomSections,
  isSectionNonEmpty,
  isStandardSectionType,
} from "./kbImportUtils";

export interface KBAddSectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingSections: CandidateSectionBlock[];
  missingStandardSections: StandardSectionOption[];
  kbProfile: CandidateProfileRead | null;
  isLoadingKB: boolean;
  kbError: string | null;
  onRetryKB: () => void;
  onAddFromKB: (kbSection: CandidateSectionBlock) => void;
  onAddStandardEmpty: (option: StandardSectionOption) => void;
  onAddCustomEmpty: () => void;
}

export const KBAddSectionModal: React.FC<KBAddSectionModalProps> = ({
  isOpen,
  onClose,
  existingSections,
  missingStandardSections,
  kbProfile,
  isLoadingKB,
  kbError,
  onRetryKB,
  onAddFromKB,
  onAddStandardEmpty,
  onAddCustomEmpty,
}) => {
  const existingTypes = useMemo(
    () => new Set(existingSections.map((s) => s.type)),
    [existingSections]
  );

  const availableKBStandardSections = useMemo(() => {
    if (!kbProfile) return [];
    return (kbProfile.sections || []).filter(
      (sec) =>
        sec.type !== "pagebreak" &&
        isStandardSectionType(sec.type) &&
        !existingTypes.has(sec.type) &&
        isSectionNonEmpty(sec)
    );
  }, [kbProfile, existingTypes]);

  const availableKBCustomSections = useMemo<CustomSectionBlock[]>(() => {
    if (!kbProfile) return [];
    return getNonEmptyKBCustomSections(kbProfile.sections || []);
  }, [kbProfile]);

  const totalKBAvailable =
    availableKBStandardSections.length + availableKBCustomSections.length;

  const [activeTab, setActiveTab] = useState<"kb" | "empty">("kb");

  // Reset to "kb" tab whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab("kb");
    }
  }, [isOpen]);

  const getKBSectionSnippet = (sec: CandidateSectionBlock): string | null => {
    switch (sec.type) {
      case "summary":
      case "clause": {
        const text = ((sec as SummarySectionBlock | ClauseSectionBlock).content || "").trim();
        return text.length > 90 ? `${text.slice(0, 90)}…` : text || null;
      }
      case "skills": {
        const names = ((sec as SkillsSectionBlock).items || [])
          .map((c) => c.category.trim())
          .filter(Boolean);
        return names.length > 0 ? names.slice(0, 3).join(", ") : null;
      }
      case "projects": {
        const names = ((sec as ProjectsSectionBlock).items || [])
          .map((p) => p.name.trim())
          .filter(Boolean);
        return names.length > 0 ? names.slice(0, 3).join(", ") : null;
      }
      case "experience": {
        const names = ((sec as ExperienceSectionBlock).items || [])
          .map((e) => e.company.trim() || e.position.trim())
          .filter(Boolean);
        return names.length > 0 ? names.slice(0, 3).join(", ") : null;
      }
      case "interests": {
        const tags = ((sec as InterestsSectionBlock).items || []).filter(Boolean);
        return tags.length > 0 ? tags.slice(0, 4).join(", ") : null;
      }
      default: {
        if ("items" in sec && Array.isArray(sec.items) && sec.items.length > 0) {
          const first = sec.items[0];
          if (typeof first === "string") {
            return first.length > 80 ? `${first.slice(0, 80)}…` : first;
          }
          if ("name" in first && first.name) return first.name;
          if ("title" in first && first.title) return first.title;
          if ("institution" in first && first.institution) {
            return first.institution;
          }
        }
        if ("content" in sec && typeof sec.content === "string" && sec.content.trim()) {
          const text = sec.content.trim();
          return text.length > 90 ? `${text.slice(0, 90)}…` : text;
        }
        return null;
      }
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Dodaj sekcję do CV"
      description="Nowa sekcja zostanie dodana na końcu ostatniej strony i otwarta do edycji. Dane z bazy wiedzy są kopiowane niezależnie."
      maxWidth="2xl"
    >
      <div className="space-y-4">
        {/* Segmented Tab Switcher */}
        <div
          role="tablist"
          aria-label="Źródło nowej sekcji"
          className="flex items-center bg-stone-100 dark:bg-neutral-950 p-1 rounded-xl border border-slate-200/80 dark:border-transparent"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "kb"}
            onClick={() => setActiveTab("kb")}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
              activeTab === "kb"
                ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                : "bg-transparent dark:bg-neutral-950 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
            }`}
          >
            <Database className="h-3.5 w-3.5 shrink-0" />
            <span>Z bazy wiedzy</span>
            {kbProfile && (
              <span
                className={`inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.2 rounded-full text-[11px] font-semibold ${
                  activeTab === "kb"
                    ? "bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300"
                    : "bg-stone-200/80 text-slate-600 dark:bg-neutral-800 dark:text-neutral-400"
                }`}
              >
                {totalKBAvailable}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "empty"}
            onClick={() => setActiveTab("empty")}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
              activeTab === "empty"
                ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                : "bg-transparent dark:bg-neutral-950 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
            }`}
          >
            <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
            <span>Puste szablony</span>
          </button>
        </div>

        {/* Tab 1: From Knowledge Base */}
        {activeTab === "kb" && (
          <div role="tabpanel" className="space-y-4">
            {isLoadingKB && !kbProfile ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-neutral-400">
                <Loader2 className="h-5 w-5 animate-spin text-brand-600 dark:text-brand-400" />
                <span>Wczytywanie sekcji z bazy wiedzy...</span>
              </div>
            ) : kbError && !kbProfile ? (
              <div className="rounded-xl border border-rose-200/80 dark:border-transparent bg-rose-50/70 dark:bg-rose-950/35 p-4 flex flex-col items-center text-center gap-3">
                <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                    Nie udało się wczytać bazy wiedzy
                  </p>
                  <p className="text-[11px] text-rose-700/90 dark:text-rose-300/80">
                    {kbError}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onRetryKB}
                  className="text-xs h-8 rounded-xl"
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  Spróbuj ponownie
                </Button>
              </div>
            ) : totalKBAvailable === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-neutral-800 px-4 py-8 text-center space-y-2">
                <BookOpen className="h-6 w-6 mx-auto text-slate-400 dark:text-neutral-500" />
                <p className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  Brak niepustych brakujących sekcji w bazie wiedzy
                </p>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400 max-w-md mx-auto">
                  Wszystkie uzupełnione sekcje z bazy są już obecne w tym CV. Aby
                  dodać pojedyncze elementy do istniejącej sekcji, otwórz ją i
                  kliknij „Z bazy wiedzy”, lub dodaj pusty szablon.
                </p>
                <div className="pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveTab("empty")}
                    className="text-xs h-8 rounded-xl"
                  >
                    Przejdź do pustych szablonów
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {availableKBStandardSections.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                      Brakujące sekcje standardowe z bazy
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {availableKBStandardSections.map((sec) => {
                        const badge = getSectionSummaryLabel(sec);
                        const snippet = getKBSectionSnippet(sec);
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => onAddFromKB(sec)}
                            className="group text-left rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50/70 dark:bg-neutral-800/80 hover:bg-brand-50/70 hover:border-brand-300 dark:hover:bg-neutral-800 px-3.5 py-2.5 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {getSectionIcon(sec.type)}
                                <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 group-hover:text-brand-700 dark:group-hover:text-brand-300 truncate transition-colors">
                                  {sec.title || sec.id}
                                </span>
                              </div>
                              {badge && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-white text-slate-600 border border-slate-200/70 dark:bg-neutral-900 dark:text-neutral-300 dark:border-transparent shrink-0">
                                  {badge}
                                </span>
                              )}
                            </div>
                            {snippet && (
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400 line-clamp-1">
                                {snippet}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {availableKBCustomSections.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-neutral-800">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                      Własne sekcje z bazy wiedzy
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {availableKBCustomSections.map((sec) => {
                        const badge = getSectionSummaryLabel(sec);
                        const snippet = getKBSectionSnippet(sec);
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => onAddFromKB(sec)}
                            className="group text-left rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50/70 dark:bg-neutral-800/80 hover:bg-brand-50/70 hover:border-brand-300 dark:hover:bg-neutral-800 px-3.5 py-2.5 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {getSectionIcon(sec.type)}
                                <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 group-hover:text-brand-700 dark:group-hover:text-brand-300 truncate transition-colors">
                                  {sec.title || "Własna sekcja"}
                                </span>
                              </div>
                              {badge && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-white text-slate-600 border border-slate-200/70 dark:bg-neutral-900 dark:text-neutral-300 dark:border-transparent shrink-0">
                                  {badge}
                                </span>
                              )}
                            </div>
                            {snippet && (
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400 line-clamp-1">
                                {snippet}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Tab 2: Empty Templates */}
        {activeTab === "empty" && (
          <div role="tabpanel" className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Dodaj pustą sekcję do ręcznego wypełnienia od podstaw.
            </p>
            <div className="flex flex-wrap gap-2">
              {missingStandardSections.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => onAddStandardEmpty(opt)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200/80 dark:border-transparent bg-stone-50 hover:bg-brand-50 hover:border-brand-300 hover:text-brand-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 dark:hover:text-white transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  {getSectionIcon(opt.type)}
                  <span>{opt.label}</span>
                </button>
              ))}

              <button
                type="button"
                onClick={onAddCustomEmpty}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-dashed border-brand-300 dark:border-brand-500/40 bg-brand-50/50 hover:bg-brand-100/70 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-900/50 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                <span>Własna sekcja</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
