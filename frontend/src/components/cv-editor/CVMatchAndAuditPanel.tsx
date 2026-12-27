import React, { useState } from "react";
import {
  Sparkles,
  Eye,
  Wand2,
  RefreshCw,
} from "lucide-react";
import type {
  CVVisualAuditIssue,
  CVVisualAuditResponse,
} from "../../types";
import { Button } from "../ui/Button";

interface CVMatchAndAuditPanelProps {
  onRunVisualAudit?: () => Promise<CVVisualAuditResponse>;
  onRefineWithSuggestion?: (sectionId: string, instruction: string) => void;
  availableSectionIds: string[];
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 75) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-transparent";
  }
  if (score >= 50) {
    return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-transparent";
  }
  return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-transparent";
}

const SEVERITY_BADGE: Record<
  CVVisualAuditIssue["severity"],
  { label: string; classes: string }
> = {
  high: {
    label: "Wysoki priorytet",
    classes:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-transparent",
  },
  medium: {
    label: "Średni",
    classes:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-transparent",
  },
  low: {
    label: "Sugestia",
    classes:
      "bg-stone-100 text-slate-600 border-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-transparent",
  },
};

const CATEGORY_LABELS: Record<CVVisualAuditIssue["category"], string> = {
  layout: "Układ",
  content: "Treść",
  ats: "ATS",
  clarity: "Czytelność",
};

export const CVMatchAndAuditPanel: React.FC<CVMatchAndAuditPanelProps> = ({
  onRunVisualAudit,
  onRefineWithSuggestion,
  availableSectionIds,
}) => {
  const [auditResult, setAuditResult] = useState<CVVisualAuditResponse | null>(
    null
  );
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const handleRunAudit = async () => {
    if (!onRunVisualAudit) return;
    try {
      setIsAuditing(true);
      setAuditError(null);
      const res = await onRunVisualAudit();
      setAuditResult(res);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Nie udało się wykonać audytu CV przez model AI.";
      setAuditError(msg);
    } finally {
      setIsAuditing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Multimodal PDF Recruiter Audit */}
      {onRunVisualAudit && (
        <section className="kf-panel-glow rounded-2xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-transparent p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Eye className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                <span>Audyt wizualny PDF (oczami rekrutera)</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Model AI ocenia wyrenderowany plik PDF pod kątem układu, czytelności i dopasowania do oferty.
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={handleRunAudit}
              isLoading={isAuditing}
              className="rounded-xl text-xs font-semibold shrink-0"
            >
              {auditResult ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  Uruchom ponownie
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                  Oceń CV oczami rekrutera
                </>
              )}
            </Button>
          </div>

          {auditError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-transparent p-3 text-xs text-rose-700 dark:text-rose-300">
              {auditError}
            </div>
          )}

          {auditResult && (
            <div className="space-y-4 pt-2 border-t border-stone-200/70 dark:border-neutral-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${getScoreBadgeClasses(
                      auditResult.visual_score
                    )}`}
                  >
                    Ocena: {auditResult.visual_score}/100
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-300">
                    {auditResult.page_count}{" "}
                    {auditResult.page_count === 1 ? "strona PDF" : "strony PDF"}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                    {auditResult.used_multimodal_pdf
                      ? "Analiza wizualna PDF"
                      : "Analiza strukturalna"}
                  </span>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-700 dark:text-neutral-200">
                {auditResult.overall_verdict}
              </p>

              {auditResult.strengths.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Mocne strony
                  </h4>
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-neutral-300 list-disc pl-4">
                    {auditResult.strengths.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {auditResult.issues.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-stone-200/70 dark:border-neutral-800">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-400">
                    Rekomendowane poprawki ({auditResult.issues.length})
                  </h4>
                  <div className="divide-y divide-stone-100 dark:divide-neutral-800/80">
                    {auditResult.issues.map((issue, idx) => {
                      const sev = SEVERITY_BADGE[issue.severity];
                      const canApplyFix = Boolean(
                        onRefineWithSuggestion &&
                          issue.section_id &&
                          issue.suggested_instruction &&
                          availableSectionIds.includes(issue.section_id)
                      );
                      return (
                        <div
                          key={idx}
                          className="py-3 first:pt-0 last:pb-0 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {issue.title}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-stone-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
                                {CATEGORY_LABELS[issue.category]}
                              </span>
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${sev.classes}`}
                              >
                                {sev.label}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-neutral-300 leading-relaxed">
                            {issue.description}
                          </p>
                          {canApplyFix &&
                            issue.section_id &&
                            issue.suggested_instruction && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRefineWithSuggestion?.(
                                      issue.section_id!,
                                      issue.suggested_instruction!
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300 dark:hover:bg-brand-900/50 transition-colors cursor-pointer"
                                >
                                  <Wand2 className="h-3.5 w-3.5" />
                                  Popraw sekcję z AI
                                </button>
                              </div>
                            )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
