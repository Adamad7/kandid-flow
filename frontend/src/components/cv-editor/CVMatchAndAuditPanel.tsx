import React, { useState } from "react";
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Eye,
  FileText,
  Target,
  Lightbulb,
  Wand2,
  RefreshCw,
} from "lucide-react";
import type {
  CVMatchReport,
  CVVisualAuditIssue,
  CVVisualAuditResponse,
} from "../../types";
import { Button } from "../ui/Button";

interface CVMatchAndAuditPanelProps {
  matchReport: CVMatchReport | null;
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

function getScoreBarClasses(score: number): string {
  if (score >= 75) return "bg-emerald-500 dark:bg-emerald-400";
  if (score >= 50) return "bg-amber-500 dark:bg-amber-400";
  return "bg-rose-500 dark:bg-rose-400";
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
  matchReport,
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
      {/* Panel 1: Match Report */}
      <section className="kf-panel-glow rounded-2xl bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-transparent p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Target className="h-4 w-4 text-brand-600 dark:text-brand-400" />
              <span>Raport dopasowania do oferty</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Analiza pokrycia wymagań ATS, dowodów z profilu oraz objętości dokumentu.
            </p>
          </div>
          {matchReport && (
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-bold border shrink-0 ${getScoreBadgeClasses(
                matchReport.overall_score
              )}`}
            >
              {matchReport.overall_score}%
            </span>
          )}
        </div>

        {!matchReport ? (
          <p className="text-xs text-slate-500 dark:text-neutral-400 py-2">
            Ta wersja CV została utworzona przed wprowadzeniem raportu dopasowania.
            Wygeneruj nową wersję CV, aby zobaczyć szczegółowe mapowanie wymagań i słów kluczowych ATS,
            lub uruchom poniższy audyt wizualny PDF.
          </p>
        ) : (
          <div className="space-y-5">
            {/* Progress bar & positioning summary */}
            <div className="space-y-2.5">
              <div className="h-2 w-full rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${getScoreBarClasses(
                    matchReport.overall_score
                  )}`}
                  style={{
                    width: `${Math.max(4, Math.min(100, matchReport.overall_score))}%`,
                  }}
                />
              </div>
              {matchReport.positioning_summary && (
                <p className="text-xs leading-relaxed text-slate-700 dark:text-neutral-200">
                  {matchReport.positioning_summary}
                </p>
              )}
              {matchReport.page_count !== null &&
                matchReport.page_count !== undefined && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-stone-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">
                      <FileText className="h-3 w-3 text-brand-600 dark:text-brand-400" />
                      Objętość po kompilacji: {matchReport.page_count}{" "}
                      {matchReport.page_count === 1 ? "strona" : "strony"}
                    </span>
                    {matchReport.target_pages && (
                      <span className="inline-flex items-center text-[11px] font-medium px-2.5 py-1 rounded-full bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                        Cel: {matchReport.target_pages}{" "}
                        {matchReport.target_pages === 1 ? "strona" : "strony"}
                        {matchReport.page_budget_compressed
                          ? " (skompresowano)"
                          : ""}
                      </span>
                    )}
                  </div>
                )}
            </div>

            {/* Matched & Missing Keywords */}
            {(matchReport.matched_keywords.length > 0 ||
              matchReport.missing_requirements.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-stone-200/70 dark:border-neutral-800">
                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Dopasowane słowa kluczowe ({matchReport.matched_keywords.length})
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {matchReport.matched_keywords.length > 0 ? (
                      matchReport.matched_keywords.map((kw, idx) => (
                        <span
                          key={idx}
                          className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-transparent"
                        >
                          {kw}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-neutral-500">
                        Brak wyodrębnionych słów kluczowych
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Brakujące wymagania / luki ({matchReport.missing_requirements.length})
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {matchReport.missing_requirements.length > 0 ? (
                      matchReport.missing_requirements.map((req, idx) => (
                        <span
                          key={idx}
                          className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300 dark:border-transparent"
                        >
                          {req}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-emerald-600 dark:text-emerald-400">
                        Brak krytycznych luk!
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Requirement Mappings */}
            {matchReport.requirement_mappings.length > 0 && (
              <div className="space-y-2.5 pt-4 border-t border-stone-200/70 dark:border-neutral-800">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-400">
                  Mapa wymagań → dowody w CV
                </h4>
                <ul className="divide-y divide-stone-100 dark:divide-neutral-800/80">
                  {matchReport.requirement_mappings.map((item, idx) => (
                    <li
                      key={idx}
                      className="py-2 first:pt-0 last:pb-0 flex items-start gap-2.5 text-xs"
                    >
                      {item.status === "matched" ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : item.status === "partial" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-neutral-100">
                          {item.requirement}
                        </span>
                        {item.evidence && (
                          <p className="text-slate-500 dark:text-neutral-400 mt-0.5 leading-snug">
                            {item.evidence}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Recommendations */}
            {matchReport.recommendations.length > 0 && (
              <div className="space-y-2 pt-4 border-t border-stone-200/70 dark:border-neutral-800">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-400 flex items-center gap-1.5">
                  <Lightbulb className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                  Rekomendacje przed wysłaniem i rozmową
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-neutral-300 list-disc pl-4">
                  {matchReport.recommendations.map((rec, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {rec}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Panel 2: Multimodal PDF Recruiter Audit */}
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
