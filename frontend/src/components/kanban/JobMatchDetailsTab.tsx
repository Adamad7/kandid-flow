import React from "react";
import {
  Target,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Lightbulb,
  RefreshCw,
  Clock,
  Sparkles,
} from "lucide-react";
import type { JobMatchReport } from "../../types";
import { Button } from "../ui/Button";

interface JobMatchDetailsTabProps {
  matchReport: JobMatchReport | null | undefined;
  isRecalculating: boolean;
  onRecalculate: () => void;
}

export function getMatchScoreBadgeClasses(score: number): string {
  if (score >= 75) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-transparent";
  }
  if (score >= 50) {
    return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-transparent";
  }
  return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-transparent";
}

export function getMatchScoreBarClasses(score: number): string {
  if (score >= 75) return "bg-emerald-500 dark:bg-emerald-400";
  if (score >= 50) return "bg-amber-500 dark:bg-amber-400";
  return "bg-rose-500 dark:bg-rose-400";
}

export function formatMatchDate(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(parsed);
}

export const JobMatchDetailsTab: React.FC<JobMatchDetailsTabProps> = ({
  matchReport,
  isRecalculating,
  onRecalculate,
}) => {
  const generatedDateLabel = formatMatchDate(matchReport?.generated_at);

  if (!matchReport) {
    return (
      <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 dark:border-transparent dark:bg-neutral-950 p-8 text-center space-y-3">
        <div className="mx-auto h-10 w-10 rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/50 dark:text-brand-400 flex items-center justify-center">
          <Target className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
            Brak raportu dopasowania dla tej oferty
          </h4>
          <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
            Możesz teraz uruchomić analizę AI, aby porównać wymagania ogłoszenia z Twoją aktualną Bazą Wiedzy kandydata.
          </p>
        </div>
        <div className="pt-1">
          <Button
            size="sm"
            variant="primary"
            onClick={onRecalculate}
            isLoading={isRecalculating}
            className="rounded-xl text-xs font-semibold"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Oblicz dopasowanie AI
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 dark:border-transparent dark:bg-neutral-950 p-5 sm:p-6 space-y-6">
      {/* Header & Overall Score */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="h-6 w-6 rounded-lg bg-brand-500/10 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400 flex items-center justify-center shrink-0">
                <Target className="h-3.5 w-3.5" />
              </span>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Szczegóły dopasowania kandydata do oferty
              </h4>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${getMatchScoreBadgeClasses(
                  matchReport.overall_score
                )}`}
              >
                {matchReport.overall_score}%
              </span>
            </div>

            {generatedDateLabel && (
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" />
                <span>
                  Dopasowanie na podstawie bazy wiedzy z dnia{" "}
                  <strong className="font-semibold text-slate-700 dark:text-neutral-200">
                    {generatedDateLabel}
                  </strong>
                </span>
              </div>
            )}
          </div>

          <Button
            size="sm"
            variant="secondary"
            onClick={onRecalculate}
            isLoading={isRecalculating}
            className="rounded-lg text-xs font-semibold shrink-0"
            title="Ręcznie przelicz dopasowanie na podstawie aktualnej Bazy Wiedzy"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Przelicz dopasowanie
          </Button>
        </div>

        {/* Progress bar */}
        <div className="h-2.5 w-full rounded-full bg-stone-200/80 dark:bg-neutral-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${getMatchScoreBarClasses(
              matchReport.overall_score
            )}`}
            style={{
              width: `${Math.max(4, Math.min(100, matchReport.overall_score))}%`,
            }}
          />
        </div>

        {matchReport.positioning_summary && (
          <p className="text-sm leading-relaxed text-slate-700 dark:text-neutral-200">
            {matchReport.positioning_summary}
          </p>
        )}
      </div>

      {/* Matched & Missing Keywords */}
      {(matchReport.matched_keywords.length > 0 ||
        matchReport.missing_requirements.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-5 border-t border-stone-200/70 dark:border-neutral-800/80">
          <div className="space-y-2.5">
            <h5 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Dopasowane słowa kluczowe ({matchReport.matched_keywords.length})
            </h5>
            <div className="flex flex-wrap gap-1.5">
              {matchReport.matched_keywords.length > 0 ? (
                matchReport.matched_keywords.map((kw, idx) => (
                  <span
                    key={idx}
                    className="text-xs font-medium px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-transparent"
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

          <div className="space-y-2.5">
            <h5 className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Brakujące wymagania / luki ({matchReport.missing_requirements.length})
            </h5>
            <div className="flex flex-wrap gap-1.5">
              {matchReport.missing_requirements.length > 0 ? (
                matchReport.missing_requirements.map((req, idx) => (
                  <span
                    key={idx}
                    className="text-xs font-medium px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300 dark:border-transparent"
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
        <div className="space-y-3 pt-5 border-t border-stone-200/70 dark:border-neutral-800/80">
          <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-400">
            Mapa wymagań oferty → dowody w bazie wiedzy
          </h5>
          <ul className="divide-y divide-stone-200/60 dark:divide-neutral-800/80">
            {matchReport.requirement_mappings.map((item, idx) => (
              <li
                key={idx}
                className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5 text-xs"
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
                    <p className="text-slate-600 dark:text-neutral-400 mt-0.5 leading-relaxed">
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
        <div className="space-y-2.5 pt-5 border-t border-stone-200/70 dark:border-neutral-800/80">
          <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-400 flex items-center gap-1.5">
            <Lightbulb className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            Rekomendacje dla kandydata
          </h5>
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
  );
};
