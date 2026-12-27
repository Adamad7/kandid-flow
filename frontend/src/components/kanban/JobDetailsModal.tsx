import React, { useEffect, useRef, useState } from "react";
import {
  Building,
  MapPin,
  ExternalLink,
  Sparkles,
  Clock,
  CheckCircle,
  FileText,
  AlertCircle,
  Calendar,
  Layers,
  Edit3,
  Edit2,
  Cpu,
  X,
  Paperclip,
  Plus,
  MessageSquare,
  Send,
  Users,
  Award,
  Archive,
  ArchiveRestore,
  HelpCircle,
  XCircle,
  RefreshCw,
  Gift,
  Globe,
  Target,
  ChevronRight,
} from "lucide-react";
import { api } from "../../lib/api";
import { RatingStars } from "../ui/RatingStars";
import type {
  CVVersionRead,
  JobLanguageType,
  JobOfferRead,
  JobOfferSummaryRead,
  JobStatusType,
} from "../../types";
import type { JobRealtimeHint } from "../../hooks/useRealtime";
import {
  LANGUAGE_BADGE_STYLES,
  LANGUAGE_LABELS,
  LANGUAGE_SHORT_LABELS,
  WORK_MODEL_LABELS,
} from "../../lib/constants";
import {
  formatDeadline,
  formatSalary,
  getJobSourceLabel,
  getSalaryPeriodLabel,
  isExternalHttpUrl,
  normalizeJobOfferUrl,
} from "../../lib/formatters";
import { cn } from "../../lib/utils";
import { RecruitmentTimeline } from "../events/RecruitmentTimeline";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { useToast } from "../ui/FeedbackProvider";
import { Modal } from "../ui/Modal";
import { PillSelect, type PillSelectOption } from "../ui/PillSelect";
import { Textarea } from "../ui/Textarea";
import { JobOfferDescription } from "../jobs/JobOfferDescription";
import { JobAttachmentsTab } from "../jobs/JobAttachmentsTab";
import {
  JobMatchDetailsTab,
  formatMatchDate,
  getMatchScoreBadgeClasses,
  getMatchScoreBarClasses,
} from "./JobMatchDetailsTab";
import { StatusTransitionModal } from "../modals/StatusTransitionModal";
import { FollowUpModal } from "../modals/FollowUpModal";

const STATUS_SELECT_STYLES: Record<
  JobStatusType,
  { select: string; dot: string; chevron: string }
> = {
  inbox: {
    select:
      "bg-slate-100 text-slate-700 border border-slate-300/90 hover:bg-slate-200/70 dark:bg-neutral-900 dark:text-neutral-200 dark:border-neutral-700 dark:hover:bg-neutral-800",
    dot: "bg-slate-400 dark:bg-neutral-400",
    chevron: "text-slate-500 dark:text-neutral-400",
  },
  parsing: {
    select:
      "bg-brand-50 text-brand-700 border border-brand-300 dark:bg-brand-950/60 dark:text-brand-300 dark:border-brand-700/70",
    dot: "bg-brand-500",
    chevron: "text-brand-500 dark:text-brand-300",
  },
  failed_parsing: {
    select:
      "bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100/70 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/70 dark:hover:bg-rose-950/80",
    dot: "bg-rose-500",
    chevron: "text-rose-500 dark:text-rose-300",
  },
  ready: {
    select:
      "bg-brand-50 text-brand-700 border border-brand-300 hover:bg-brand-100/70 dark:bg-brand-950/50 dark:text-brand-300 dark:border-brand-700/70 dark:hover:bg-brand-950/80",
    dot: "bg-brand-500",
    chevron: "text-brand-500 dark:text-brand-300",
  },
  applied: {
    select:
      "bg-sky-50 text-sky-700 border border-sky-300 hover:bg-sky-100/70 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/70 dark:hover:bg-sky-950/80",
    dot: "bg-sky-500",
    chevron: "text-sky-600 dark:text-sky-300",
  },
  interview: {
    select:
      "bg-purple-50 text-purple-700 border border-purple-300 hover:bg-purple-100/70 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-700/70 dark:hover:bg-purple-950/80",
    dot: "bg-purple-500",
    chevron: "text-purple-600 dark:text-purple-300",
  },
  offer: {
    select:
      "bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700/70 dark:hover:bg-emerald-950/80",
    dot: "bg-emerald-500",
    chevron: "text-emerald-600 dark:text-emerald-300",
  },
  rejected: {
    select:
      "bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100/70 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/70 dark:hover:bg-rose-950/80",
    dot: "bg-rose-500",
    chevron: "text-rose-500 dark:text-rose-300",
  },
  archived: {
    select:
      "bg-stone-100 text-stone-700 border border-stone-300 hover:bg-stone-200/70 dark:bg-neutral-900 dark:text-neutral-300 dark:border-neutral-700 dark:hover:bg-neutral-800",
    dot: "bg-stone-400 dark:bg-neutral-500",
    chevron: "text-stone-500 dark:text-neutral-400",
  },
};

function isDeadlineExpiredWithoutApplication(
  job: JobOfferSummaryRead | JobOfferRead
): boolean {
  if (job.applied_at) return false;
  if (!job.application_deadline) return false;
  const trimmed = job.application_deadline.trim();
  let deadlineDate: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    deadlineDate = new Date(y, m - 1, d, 23, 59, 59, 999);
  } else {
    deadlineDate = new Date(trimmed);
  }
  const time = deadlineDate.getTime();
  if (isNaN(time)) return false;
  return time < Date.now();
}

interface JobDetailsModalProps {
  job: JobOfferSummaryRead | JobOfferRead | null;
  isOpen: boolean;
  onClose: () => void;
  onGenerateCV: (job: JobOfferSummaryRead | JobOfferRead) => void;
  onOpenCVVersion: (
    version: CVVersionRead,
    job: JobOfferSummaryRead | JobOfferRead
  ) => void;
  onJobUpdated: (updatedJob: JobOfferRead) => void;
  realtimeHint?: JobRealtimeHint | null;
  refreshTrigger?: number;
}

export const JobDetailsModal: React.FC<JobDetailsModalProps> = ({
  job,
  isOpen,
  onClose,
  onGenerateCV,
  onOpenCVVersion,
  onJobUpdated,
  realtimeHint,
  refreshTrigger,
}) => {
  const [activeTab, setActiveTab] = useState<
    "structured" | "match" | "timeline" | "attachments" | "notes" | "raw" | "versions"
  >("structured");
  const toast = useToast();
  const [notes, setNotes] = useState("");
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [isReparsing, setIsReparsing] = useState(false);
  const [isRecalculatingMatch, setIsRecalculatingMatch] = useState(false);
  const [cvVersions, setCvVersions] = useState<CVVersionRead[]>([]);
  const [isLoadingVersions, setIsLoadingVersions] = useState(false);

  // Tags & Modals state
  const [newTagInput, setNewTagInput] = useState("");
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [isFollowUpModalOpen, setIsFollowUpModalOpen] = useState(false);

  const prevJobIdRef = useRef<string | null>(null);
  const prevServerNotesRef = useRef<string>("");
  const versionsSeqRef = useRef(0);

  const loadCVVersions = async (jobId: string) => {
    const requestId = ++versionsSeqRef.current;
    try {
      setIsLoadingVersions(true);
      const versions = await api.cv.listVersions(jobId);
      if (requestId === versionsSeqRef.current) {
        setCvVersions(versions);
      }
    } catch {
      // ignore
    } finally {
      if (requestId === versionsSeqRef.current) {
        setIsLoadingVersions(false);
      }
    }
  };

  useEffect(() => {
    if (!job) {
      prevJobIdRef.current = null;
      prevServerNotesRef.current = "";
      return;
    }
    const serverNotes = job.notes || "";
    if (prevJobIdRef.current !== job.id) {
      prevJobIdRef.current = job.id;
      prevServerNotesRef.current = serverNotes;
      setNotes(serverNotes);
      setIsReparsing(false);
      loadCVVersions(job.id);
    } else if (prevServerNotesRef.current !== serverNotes) {
      prevServerNotesRef.current = serverNotes;
      setNotes(serverNotes);
    }
  }, [job]);

  if (!job) return null;

  const isQueued =
    job.status === "inbox" &&
    (isReparsing || realtimeHint?.message === "Oczekuje w kolejce parsowania");
  const isParsing =
    job.status === "parsing" || (isReparsing && job.status !== "inbox");

  const salaryText = formatSalary(
    job.salary_min,
    job.salary_max,
    job.salary_currency
  );
  const deadlineInfo = formatDeadline(job.application_deadline);
  const structured = job.structured_data;
  const matchReport = job.match_report ?? null;
  const matchDateLabel = formatMatchDate(matchReport?.generated_at);

  const handleRecalculateMatch = async () => {
    try {
      setIsRecalculatingMatch(true);
      const updated = await api.jobs.recalculateMatch(job.id);
      onJobUpdated?.(updated);
      toast.success("Zaktualizowano analizę dopasowania kandydata.");
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Nie udało się obliczyć dopasowania kandydata.";
      toast.error(msg);
    } finally {
      setIsRecalculatingMatch(false);
    }
  };
  const isExpiredWithoutApp = isDeadlineExpiredWithoutApplication(job);

  const handleSaveNotes = async () => {
    try {
      setIsSavingNotes(true);
      const updated = await api.jobs.update(job.id, { notes });
      onJobUpdated(updated);
      toast.success("Notatki zostały zapisane.");
    } catch {
      toast.error("Błąd podczas zapisywania notatek.");
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleStatusChange = async (newStatus: JobStatusType) => {
    if (newStatus === "applied" && !job.applied_at) {
      setIsStatusModalOpen(true);
      return;
    }
    try {
      const updated = await api.jobs.update(job.id, { status: newStatus });
      onJobUpdated(updated);
    } catch {
      toast.error("Nie udało się zaktualizować statusu oferty.");
    }
  };

  const handleRatingChange = async (newRating: number) => {
    try {
      const updated = await api.jobs.update(job.id, { rating: newRating });
      onJobUpdated(updated);
    } catch {
      toast.error("Nie udało się zaktualizować rangi oferty.");
    }
  };

  const handleLanguageChange = async (newLanguage: JobLanguageType) => {
    if (newLanguage === job.language) return;
    try {
      const updated = await api.jobs.update(job.id, { language: newLanguage });
      onJobUpdated(updated);
    } catch {
      toast.error("Nie udało się zaktualizować języka oferty.");
    }
  };

  const handleAddTag = async () => {
    const trimmed = newTagInput.trim().toLowerCase();
    if (!trimmed) return;
    const currentTags = job.tags || [];
    if (currentTags.includes(trimmed)) {
      setNewTagInput("");
      return;
    }
    const updatedTags = [...currentTags, trimmed];
    try {
      setIsAddingTag(true);
      const updated = await api.jobs.update(job.id, { tags: updatedTags });
      onJobUpdated(updated);
      setNewTagInput("");
    } catch {
      toast.error("Nie udało się dodać tagu.");
    } finally {
      setIsAddingTag(false);
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    const currentTags = job.tags || [];
    const updatedTags = currentTags.filter((t) => t !== tagToRemove);
    try {
      const updated = await api.jobs.update(job.id, { tags: updatedTags });
      onJobUpdated(updated);
    } catch {
      toast.error("Nie udało się usunąć tagu.");
    }
  };

  const handleReparse = async (mode: "ai" | "traditional" = "ai") => {
    try {
      setIsReparsing(true);
      const updated = await api.jobs.reparse(job.id, mode);
      onJobUpdated(updated);
      if (updated.status === "failed_parsing") {
        toast.error(
          updated.error_message ||
            (mode === "ai"
              ? "Błąd podczas ponownego parsowania oferty przez AI."
              : "Błąd podczas tradycyjnego parsowania oferty.")
        );
      } else {
        toast.success(
          mode === "ai"
            ? "Parsowanie AI zakończone pomyślnie."
            : "Tradycyjne parsowanie zakończone pomyślnie."
        );
      }
    } catch {
      toast.error(
        mode === "ai"
          ? "Błąd podczas ponownego parsowania oferty przez AI."
          : "Błąd podczas tradycyjnego parsowania oferty."
      );
    } finally {
      setIsReparsing(false);
    }
  };

  const statusStyle =
    STATUS_SELECT_STYLES[job.status] || STATUS_SELECT_STYLES.inbox;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="4xl"
      className="p-0 overflow-hidden w-full max-w-4xl h-[85vh] max-h-[85vh] flex flex-col kf-panel-glow"
      contentClassName="p-0 flex flex-col flex-1 min-h-0 overflow-hidden h-full"
    >
      {/* Header Container */}
      <div className="bg-transparent border-b border-slate-200/60 px-4 sm:px-6 pt-5 sm:pt-6 pb-4 shrink-0 dark:border-neutral-800/60">
        {/* Row 1: Title + Close */}
        <div className="flex items-start justify-between gap-4">
          <h2 className="min-w-0 text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug tracking-tight">
            {job.role_title || "Nieokreślone stanowisko"}
          </h2>

          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 transition-colors outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40 shrink-0 cursor-pointer"
            aria-label="Zamknij"
            title="Zamknij (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Row 2: Company & Location */}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-slate-600 dark:text-neutral-300">
          <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-neutral-100">
            <Building className="h-4 w-4 text-brand-500 shrink-0" />
            <span>{job.company_name || "Nieznana firma"}</span>
          </span>

          {job.locations && job.locations.length > 0 && (
            <span className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-brand-500 shrink-0" />
              <span>{job.locations.join(", ")}</span>
            </span>
          )}
        </div>

        {/* Row 3: Language, Work Model, Contract Type & Salary */}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {(() => {
            const lang: JobLanguageType = job.language === "en" ? "en" : "pl";
            const languageOptions: PillSelectOption<JobLanguageType>[] = [
              {
                value: "pl",
                label: LANGUAGE_LABELS.pl,
                shortLabel: LANGUAGE_SHORT_LABELS.pl,
              },
              {
                value: "en",
                label: LANGUAGE_LABELS.en,
                shortLabel: LANGUAGE_SHORT_LABELS.en,
              },
            ];
            return (
              <PillSelect
                value={lang}
                options={languageOptions}
                onChange={handleLanguageChange}
                ariaLabel="Język oferty"
                title={`Język oferty: ${LANGUAGE_LABELS[lang]} (kliknij, aby zmienić)`}
                leading={<Globe className="h-3 w-3 shrink-0" />}
                chevronClassName="h-3 w-3"
                menuMinWidth={148}
                triggerClassName={cn(
                  "h-6 px-2 rounded-full text-[11px] font-bold uppercase tracking-wider",
                  LANGUAGE_BADGE_STYLES[lang]
                )}
              />
            );
          })()}

          {job.work_model && (
            <span className="inline-flex items-center whitespace-nowrap text-xs font-medium px-2 py-0.5 rounded-md bg-slate-200/60 text-slate-700 dark:bg-neutral-800 dark:text-neutral-300">
              {WORK_MODEL_LABELS[job.work_model] || job.work_model}
              {job.work_model_details ? ` (${job.work_model_details})` : ""}
            </span>
          )}

          {job.contract_type && (
            <span className="inline-flex items-center whitespace-nowrap text-xs font-medium px-2 py-0.5 rounded-md bg-slate-200/60 text-slate-700 dark:bg-neutral-800 dark:text-neutral-300">
              {job.contract_type}
            </span>
          )}

          {salaryText && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800/50 px-2.5 py-0.5 rounded-full shrink-0">
              <span>{salaryText}</span>
              {job.salary_period && job.salary_period !== "month" && (
                <span
                  title={getSalaryPeriodLabel(job.salary_period)}
                  className="inline-flex items-center cursor-help"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                </span>
              )}
            </span>
          )}
        </div>

        {/* Row 4: Compact Rating & Tags */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-neutral-400">
              Ranga:
            </span>
            <RatingStars
              rating={job.rating || 1}
              interactive
              size="sm"
              onChange={handleRatingChange}
              showLabel
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(job.tags || []).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-md bg-slate-200/60 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  className="text-slate-400 hover:text-rose-600 dark:text-neutral-500 dark:hover:text-rose-400 transition-colors outline-none focus:outline-none cursor-pointer"
                  title="Usuń tag"
                  aria-label={`Usuń tag ${tag}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            <div className="inline-flex items-center gap-1">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="+ Dodaj tag..."
                disabled={isAddingTag}
                className="h-7 w-28 focus:w-36 text-xs rounded-lg border border-slate-200 bg-white px-2.5 text-slate-800 dark:border-transparent dark:bg-neutral-950 dark:focus:bg-neutral-950 dark:text-neutral-200 outline-none focus:outline-none focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/30 dark:focus:ring-brand-500/40 transition-all shadow-none"
              />
              {newTagInput.trim() && (
                <button
                  type="button"
                  onClick={handleAddTag}
                  disabled={isAddingTag}
                  className="p-1 rounded-lg text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-neutral-800 transition-colors outline-none focus:outline-none cursor-pointer"
                  title="Dodaj tag"
                  aria-label="Dodaj tag"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Archive Banner */}
        {job.status === "archived" && (
          <div className="mt-3 rounded-xl bg-stone-100/90 border border-stone-200/80 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-stone-800 dark:bg-neutral-800/60 dark:border-transparent dark:text-neutral-300 shadow-none">
            <Archive className="h-4 w-4 text-stone-600 dark:text-stone-400 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold text-stone-900 dark:text-neutral-100">
                Oferta znajduje się w archiwum
              </p>
              <p className="mt-0.5 text-stone-600 dark:text-neutral-400 leading-relaxed">
                {isExpiredWithoutApp
                  ? "Termin zgłoszeń minął bez zarejestrowanej aplikacji. Aby przywrócić tę ofertę do aktywnego lejka, wybierz status 'Zaaplikowano' lub zaproszenie na rozmowę."
                  : "Oferta jest zarchiwizowana. Możesz przywrócić ją do gotowych lub wybrać kolejny etap rekrutacji."}
              </p>
            </div>
          </div>
        )}

        {/* Queued Parsing Banner */}
        {isQueued && (
          <div className="mt-3 rounded-xl bg-amber-50/80 border border-amber-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-transparent dark:text-amber-300 shadow-none">
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <p className="font-semibold text-amber-950 dark:text-amber-200">
                {realtimeHint?.message || "Oczekuje w kolejce parsowania"}
              </p>
              <p className="mt-0.5 text-amber-700 dark:text-amber-300/90">
                Inna oferta jest obecnie przetwarzana. Analiza rozpocznie się automatycznie po zwolnieniu kolejki.
              </p>
            </div>
          </div>
        )}

        {/* Active Parsing Banner */}
        {isParsing && (
          <div className="mt-3 rounded-xl bg-brand-50/80 border border-brand-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-brand-800 dark:bg-brand-950/40 dark:border-transparent dark:text-brand-300 shadow-none">
            <RefreshCw className="h-4 w-4 text-brand-600 dark:text-brand-400 animate-spin shrink-0" />
            <div>
              <p className="font-semibold text-brand-950 dark:text-brand-200">
                {realtimeHint?.message || "Trwa analiza oferty pracy..."}
              </p>
              <p className="mt-0.5 text-brand-700 dark:text-brand-300/90">
                Po zakończeniu przetwarzania dane strukturalne zaktualizują się automatycznie.
              </p>
            </div>
          </div>
        )}

        {/* Failed Parsing Banner */}
        {job.status === "failed_parsing" && !isParsing && (
          <div className="mt-3 rounded-xl bg-rose-50/80 border border-rose-200 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800 dark:bg-rose-950/40 dark:border-transparent dark:text-rose-300 shadow-none">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold text-rose-950 dark:text-rose-200">
                  Błąd podczas przetwarzania AI
                </p>
                <p className="mt-0.5 text-rose-700 dark:text-rose-300">{job.error_message}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleReparse("ai")}
                isLoading={isReparsing}
                className="text-xs rounded-lg bg-white border-brand-200 text-brand-700 hover:bg-brand-50 dark:bg-neutral-900 dark:border-brand-900/60 dark:text-brand-400 dark:hover:bg-neutral-800 shadow-none"
              >
                <Sparkles className="h-3 w-3 mr-1 text-brand-600 dark:text-brand-400" />
                Parsuj przez AI
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleReparse("traditional")}
                isLoading={isReparsing}
                className="text-xs rounded-lg bg-white border-slate-200 text-slate-700 hover:bg-slate-50 dark:bg-neutral-900 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 shadow-none"
              >
                <Cpu className="h-3 w-3 mr-1 text-slate-600 dark:text-neutral-400" />
                Auto-parsuj tradycyjne
              </Button>
            </div>
          </div>
        )}

        {/* Unified Workflow Action Bar */}
        <div className="mt-3.5 rounded-xl bg-slate-100/90 border border-slate-200/80 px-3 py-2.5 dark:bg-neutral-800/50 dark:border-transparent flex flex-wrap items-center justify-between gap-2.5 shadow-none">
          {/* Left: Unified Interactive Status Control & Application Details Chip */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {isQueued ? (
              <span className="inline-flex items-center gap-1.5 h-8 text-xs font-semibold px-3 rounded-lg border bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/70">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                Oczekuje w kolejce
              </span>
            ) : isParsing ? (
              <span className="inline-flex items-center gap-1.5 h-8 text-xs font-semibold px-3 rounded-lg border bg-brand-50 text-brand-700 border-brand-300 dark:bg-brand-950/60 dark:text-brand-300 dark:border-brand-700/70">
                <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                Parsowanie AI...
              </span>
            ) : (
              (() => {
                const statusOptions: PillSelectOption<JobStatusType>[] =
                  job.status === "archived" && isExpiredWithoutApp
                    ? [
                        {
                          value: "archived",
                          label: "Zarchiwizowane",
                          dotClassName: STATUS_SELECT_STYLES.archived.dot,
                        },
                        {
                          value: "applied",
                          label: "Zaaplikowano",
                          dotClassName: STATUS_SELECT_STYLES.applied.dot,
                        },
                        {
                          value: "interview",
                          label: "Rozmowy",
                          dotClassName: STATUS_SELECT_STYLES.interview.dot,
                        },
                        {
                          value: "offer",
                          label: "Oferta pracy",
                          dotClassName: STATUS_SELECT_STYLES.offer.dot,
                        },
                        {
                          value: "rejected",
                          label: "Odrzucone",
                          dotClassName: STATUS_SELECT_STYLES.rejected.dot,
                        },
                      ]
                    : [
                        ...(job.status === "failed_parsing"
                          ? [
                              {
                                value: "failed_parsing" as JobStatusType,
                                label: "Błąd parsowania",
                                dotClassName:
                                  STATUS_SELECT_STYLES.failed_parsing.dot,
                                disabled: true,
                              },
                            ]
                          : []),
                        {
                          value: "inbox",
                          label: "Do przetworzenia",
                          dotClassName: STATUS_SELECT_STYLES.inbox.dot,
                        },
                        {
                          value: "ready",
                          label: "Gotowe do aplikacji",
                          dotClassName: STATUS_SELECT_STYLES.ready.dot,
                        },
                        {
                          value: "applied",
                          label: "Zaaplikowano",
                          dotClassName: STATUS_SELECT_STYLES.applied.dot,
                        },
                        {
                          value: "interview",
                          label: "Rozmowy",
                          dotClassName: STATUS_SELECT_STYLES.interview.dot,
                        },
                        {
                          value: "offer",
                          label: "Oferta pracy",
                          dotClassName: STATUS_SELECT_STYLES.offer.dot,
                        },
                        {
                          value: "rejected",
                          label: "Odrzucone",
                          dotClassName: STATUS_SELECT_STYLES.rejected.dot,
                        },
                        {
                          value: "archived",
                          label: "Zarchiwizowane",
                          dotClassName: STATUS_SELECT_STYLES.archived.dot,
                        },
                      ];

                return (
                  <PillSelect
                    value={job.status}
                    options={statusOptions}
                    onChange={handleStatusChange}
                    ariaLabel="Status oferty"
                    leading={
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full shrink-0",
                          statusStyle.dot
                        )}
                      />
                    }
                    chevronClassName={statusStyle.chevron}
                    menuMinWidth={196}
                    triggerClassName={cn(
                      "h-8 px-2.5 rounded-lg text-xs font-semibold",
                      statusStyle.select
                    )}
                  />
                );
              })()
            )}

            {deadlineInfo &&
              !job.applied_at &&
              !["applied", "interview", "offer"].includes(job.status) && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0",
                    job.status === "archived" || job.status === "rejected"
                      ? "bg-white/80 text-slate-500 border-slate-200/80 dark:bg-neutral-900/70 dark:text-neutral-400 dark:border-neutral-700/60"
                      : deadlineInfo.isExpired
                      ? "bg-rose-50 text-rose-700 border-rose-200/90 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60"
                      : deadlineInfo.isUrgent
                      ? "bg-amber-50 text-amber-700 border-amber-200/90 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60"
                      : "bg-white text-slate-600 border-slate-200/90 dark:bg-neutral-900 dark:text-neutral-300 dark:border-neutral-700/80"
                  )}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{deadlineInfo.detailText}</span>
                </span>
              )}

            {(job.applied_at || job.status === "applied") && (
              <button
                type="button"
                onClick={() => setIsStatusModalOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 text-slate-700 bg-white border border-slate-200/90 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-900 dark:border-neutral-700/80 dark:hover:bg-neutral-800 transition-colors cursor-pointer outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                title="Kliknij, aby edytować datę wysłania, notatki lub dokumenty powiązane z aplikacją"
              >
                <Send className="h-3 w-3 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>
                  {job.applied_at
                    ? `Wysłano ${new Date(job.applied_at).toLocaleDateString("pl-PL")}`
                    : "Szczegóły aplikacji"}
                </span>
                <Edit2 className="h-3 w-3 text-slate-400 dark:text-neutral-500 shrink-0" />
              </button>
            )}

            {(() => {
              const sourceLabel = getJobSourceLabel(job);
              if (isExternalHttpUrl(job.source_url)) {
                return (
                  <a
                    href={normalizeJobOfferUrl(job.source_url)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 text-brand-600 bg-brand-50/80 hover:bg-brand-100 border border-brand-200/60 dark:text-brand-300 dark:bg-brand-950/40 dark:hover:bg-brand-950/70 dark:border-brand-800/50 transition-colors"
                    title={`${sourceLabel} — Otwórz oryginalną ofertę pracy w nowej karcie`}
                  >
                    <span className="max-w-[160px] sm:max-w-[240px] truncate">{sourceLabel}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                );
              }
              return (
                <span
                  className="inline-flex items-center h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 text-slate-600 bg-white border border-slate-200/80 dark:text-neutral-300 dark:bg-neutral-900 dark:border-neutral-700/80"
                  title={sourceLabel}
                >
                  <span className="max-w-[160px] sm:max-w-[240px] truncate">{sourceLabel}</span>
                </span>
              );
            })()}
          </div>

          {/* Right: Stage Transition & Terminal Icon Actions */}
          <div className="flex flex-wrap items-center gap-2">

            {job.status === "archived" && (
              <>
                {isExpiredWithoutApp ? (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setIsStatusModalOpen(true)}
                      className="text-xs font-semibold rounded-lg shadow-none"
                    >
                      <Send className="h-3.5 w-3.5 mr-1" />
                      Aplikowałem
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleStatusChange("interview")}
                      className="text-xs font-semibold rounded-lg bg-purple-600 hover:bg-purple-500 text-white dark:bg-purple-600 dark:hover:bg-purple-500 shadow-none"
                    >
                      <Users className="h-3.5 w-3.5 mr-1" />
                      Zaproszenie na rozmowę
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="success"
                    onClick={() => handleStatusChange("ready")}
                    className="text-xs rounded-lg font-semibold shadow-none"
                  >
                    <ArchiveRestore className="h-3.5 w-3.5 mr-1" />
                    Przywróć do gotowych
                  </Button>
                )}
              </>
            )}

            {(job.status === "inbox" || job.status === "failed_parsing") &&
              !isQueued &&
              !isParsing && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleStatusChange("ready")}
                    className="text-xs rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 hover:bg-slate-50 hover:text-slate-900 dark:hover:bg-neutral-800 dark:hover:text-white shadow-none"
                  >
                    <CheckCircle className="h-3.5 w-3.5 mr-1 text-brand-600 dark:text-brand-400" />
                    Do aplikacji
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setIsStatusModalOpen(true)}
                    className="text-xs font-semibold rounded-lg shadow-none"
                  >
                    <Send className="h-3.5 w-3.5 mr-1" />
                    Zaaplikowano
                  </Button>
                </>
              )}

            {job.status === "ready" && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => setIsStatusModalOpen(true)}
                className="text-xs font-semibold rounded-lg shadow-none"
                title="Zarejestruj wysłanie aplikacji"
              >
                <Send className="h-3.5 w-3.5 mr-1" />
                Aplikowałem
              </Button>
            )}

            {job.status === "applied" && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsFollowUpModalOpen(true)}
                  className="text-xs rounded-lg border border-brand-200 dark:border-brand-900/60 bg-white dark:bg-neutral-900 text-brand-700 dark:text-brand-300 hover:bg-brand-50 hover:text-brand-800 dark:hover:bg-neutral-800 dark:hover:text-brand-200 shadow-none"
                >
                  <MessageSquare className="h-3.5 w-3.5 mr-1 text-brand-600 dark:text-brand-400" />
                  Follow-up
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => handleStatusChange("interview")}
                  className="text-xs font-semibold rounded-lg bg-purple-600 hover:bg-purple-500 text-white dark:bg-purple-600 dark:hover:bg-purple-500 shadow-none"
                >
                  <Users className="h-3.5 w-3.5 mr-1" />
                  Zaproszenie na rozmowę
                </Button>
              </>
            )}

            {job.status === "interview" && (
              <Button
                size="sm"
                variant="success"
                onClick={() => handleStatusChange("offer")}
                className="text-xs rounded-lg font-semibold shadow-none"
              >
                <Award className="h-3.5 w-3.5 mr-1" />
                Otrzymano ofertę
              </Button>
            )}

            {job.status === "rejected" && (
              <Button
                size="sm"
                variant="success"
                onClick={() => handleStatusChange("ready")}
                className="text-xs rounded-lg font-semibold shadow-none"
              >
                <ArchiveRestore className="h-3.5 w-3.5 mr-1" />
                Przywróć do gotowych
              </Button>
            )}

            {job.status !== "rejected" && job.status !== "archived" && (
              <>
                <span
                  className="h-5 w-px bg-slate-200 dark:bg-neutral-700/70 mx-0.5 hidden sm:block"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={() => handleStatusChange("rejected")}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 dark:border-neutral-700/80 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:text-rose-400 dark:hover:border-rose-800/60 dark:hover:bg-rose-950/40 transition-colors cursor-pointer outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  aria-label="Odrzuć ofertę"
                  title="Odrzuć ofertę"
                >
                  <XCircle className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStatusChange("archived")}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-stone-700 hover:border-stone-300 hover:bg-stone-100 dark:border-neutral-700/80 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-600 dark:hover:bg-neutral-800 transition-colors cursor-pointer outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  aria-label="Zarchiwizuj ofertę"
                  title="Zarchiwizuj ofertę"
                >
                  <Archive className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200/80 bg-transparent px-4 sm:px-6 shrink-0 dark:border-neutral-800/80">
        <nav className="flex items-center gap-0.5 text-xs font-semibold overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mb-px">
          <button
            type="button"
            onClick={() => setActiveTab("structured")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "structured"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            Wymagania i AI
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("match")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "match"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            <Target className="h-3.5 w-3.5" />
            Dopasowanie
            {matchReport && (
              <span
                className={cn(
                  "px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none border",
                  getMatchScoreBadgeClasses(matchReport.overall_score)
                )}
              >
                {matchReport.overall_score}%
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("timeline")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "timeline"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            <Calendar className="h-3.5 w-3.5" />
            Oś czasu
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("attachments")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "attachments"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            <Paperclip className="h-3.5 w-3.5" />
            Załączniki
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("versions")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "versions"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            <Layers className="h-3.5 w-3.5" />
            Wersje CV ({cvVersions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("notes")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "notes"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            <Edit3 className="h-3.5 w-3.5" />
            Notatki
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("raw")}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-2.5 border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer outline-none focus:outline-none",
              activeTab === "raw"
                ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:border-neutral-700"
            )}
          >
            <FileText className="h-3.5 w-3.5" />
            Treść ogłoszenia
          </button>
        </nav>
      </div>

      {/* Tab Contents */}
      <div
        className={cn(
          "p-4 sm:p-6 flex-1 min-h-0 dark:bg-neutral-900",
          activeTab === "raw"
            ? "flex flex-col overflow-hidden"
            : "overflow-y-auto"
        )}
      >
        {activeTab === "structured" && (
          <div className="space-y-4">
            {structured ? (
              <>
                {/* Candidate Fit Score Summary (above AI Role Summary) */}
                {matchReport ? (
                  <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 dark:border-transparent dark:bg-neutral-950 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Target className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-200">
                          Dopasowanie kandydata
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border",
                            getMatchScoreBadgeClasses(matchReport.overall_score)
                          )}
                        >
                          {matchReport.overall_score}%
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("match")}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:underline"
                      >
                        <span>Szczegóły dopasowania</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="h-2 w-full rounded-full bg-stone-200/80 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-500",
                          getMatchScoreBarClasses(matchReport.overall_score)
                        )}
                        style={{
                          width: `${Math.max(4, Math.min(100, matchReport.overall_score))}%`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-neutral-400">
                      <span>
                        {matchReport.matched_keywords.length} dopasowanych ·{" "}
                        {matchReport.missing_requirements.length} brakujących
                      </span>
                      {matchDateLabel && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 shrink-0" />
                          Baza wiedzy z dnia {matchDateLabel}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 dark:border-transparent dark:bg-neutral-950 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-neutral-400">
                      <Target className="h-4 w-4 text-slate-400 dark:text-neutral-500 shrink-0" />
                      <span>Brak obliczonego stopnia dopasowania kandydata do tej oferty.</span>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleRecalculateMatch}
                      isLoading={isRecalculatingMatch}
                      className="rounded-lg text-xs font-semibold"
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                      Oblicz dopasowanie
                    </Button>
                  </div>
                )}

                {/* Panel 1: Role Summary */}
                {structured.role_summary && (
                  <div className="rounded-xl border border-brand-200/70 bg-brand-50/50 dark:border-transparent dark:bg-brand-950/25 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-400">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>Podsumowanie roli</span>
                    </div>
                    <p className="mt-1.5 text-sm text-slate-700 dark:text-neutral-200 leading-relaxed font-normal">
                      {structured.role_summary}
                    </p>
                  </div>
                )}

                {/* Panel 2: Tech Stack */}
                {(() => {
                  const rawPayload =
                    "raw_payload" in job ? job.raw_payload : undefined;
                  const techStackList = structured?.tech_stack?.length
                    ? structured.tech_stack
                    : rawPayload?.tech_stack_raw || [];
                  if (!techStackList.length) return null;
                  return (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50 dark:border-transparent dark:bg-neutral-950 p-4">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="h-6 w-6 rounded-lg bg-slate-200/70 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300 flex items-center justify-center shrink-0">
                          <Cpu className="h-3.5 w-3.5" />
                        </span>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Stos technologiczny
                        </h4>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {techStackList.map((tech, idx) => (
                          <span
                            key={idx}
                            className="rounded-lg px-2.5 py-1 text-xs font-medium bg-white text-slate-700 border border-slate-200/80 dark:bg-neutral-800/90 dark:border-transparent dark:text-neutral-200"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Panel 3: Requirements & Benefits */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 dark:border-transparent dark:bg-neutral-950 p-5 sm:p-6 space-y-6">
                  {/* Must Have */}
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="h-6 w-6 rounded-lg bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <CheckCircle className="h-3.5 w-3.5" />
                      </span>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Wymagania konieczne
                      </h4>
                    </div>
                    {structured.must_have && structured.must_have.length > 0 ? (
                      <ul className="space-y-2.5 pl-1 text-sm text-slate-700 dark:text-neutral-200">
                        {structured.must_have.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span
                              className="mt-2 h-2 w-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-neutral-500 italic">
                        Brak wyspecyfikowanych wymagań must-have.
                      </p>
                    )}
                  </div>

                  {/* Nice to Have */}
                  <div className="pt-5 border-t border-slate-200/70 dark:border-neutral-800/80">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="h-6 w-6 rounded-lg bg-brand-500/10 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400 flex items-center justify-center shrink-0">
                        <Plus className="h-3.5 w-3.5" />
                      </span>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Mile widziane
                      </h4>
                    </div>
                    {structured.nice_to_have && structured.nice_to_have.length > 0 ? (
                      <ul className="space-y-2.5 pl-1 text-sm text-slate-700 dark:text-neutral-200">
                        {structured.nice_to_have.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span
                              className="mt-2 h-2 w-2 rounded-full bg-brand-500 dark:bg-brand-400 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-neutral-500 italic">
                        Brak wymagań nice-to-have.
                      </p>
                    )}
                  </div>

                  {/* Benefits */}
                  {structured.benefits && structured.benefits.length > 0 && (
                    <div className="pt-5 border-t border-slate-200/70 dark:border-neutral-800/80">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="h-6 w-6 rounded-lg bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400 flex items-center justify-center shrink-0">
                          <Gift className="h-3.5 w-3.5" />
                        </span>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Benefity i warunki
                        </h4>
                      </div>
                      <ul className="space-y-2.5 pl-1 text-sm text-slate-700 dark:text-neutral-200">
                        {structured.benefits.map((b, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span
                              className="mt-2 h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="leading-relaxed">{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="py-8 text-center">
                <p className="text-sm text-slate-500 dark:text-neutral-400">
                  {isQueued
                    ? "Oferta oczekuje w kolejce parsowania. Dane strukturalne pojawią się po zakończeniu analizy."
                    : isParsing
                    ? "Trwa parsowanie oferty. Dane strukturalne pojawią się automatycznie po zakończeniu."
                    : "Ta oferta nie posiada jeszcze przetworzonych danych strukturalnych AI."}
                </p>
                {!isQueued && !isParsing && (
                  <div className="flex items-center justify-center gap-2 mt-3">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleReparse("ai")}
                      isLoading={isReparsing}
                      className="text-xs rounded-xl"
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1" />
                      Parsuj przez AI
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleReparse("traditional")}
                      isLoading={isReparsing}
                      className="text-xs rounded-xl"
                    >
                      <Cpu className="h-3.5 w-3.5 mr-1 text-slate-600 dark:text-neutral-400" />
                      Auto-parsuj tradycyjne
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "match" && (
          <JobMatchDetailsTab
            matchReport={matchReport}
            isRecalculating={isRecalculatingMatch}
            onRecalculate={handleRecalculateMatch}
          />
        )}

        {activeTab === "timeline" && (
          <RecruitmentTimeline
            jobOfferId={job.id}
            job={job}
            onJobUpdated={onJobUpdated}
            refreshTrigger={refreshTrigger}
          />
        )}

        {activeTab === "attachments" && (
          <JobAttachmentsTab jobOfferId={job.id} />
        )}

        {activeTab === "versions" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  Wygenerowane wersje CV
                </h4>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Wersje dokumentu dostosowane do tej konkretnej oferty pracy
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => onGenerateCV(job)}
                className="rounded-xl"
              >
                <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                Generuj nową wersję
              </Button>
            </div>

            {isLoadingVersions ? (
              <div className="py-6 text-center text-xs text-slate-400 dark:text-neutral-500">
                Ładowanie wersji...
              </div>
            ) : cvVersions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200/90 dark:border-neutral-800 py-8 text-center bg-slate-50/40 dark:bg-neutral-900/40">
                <FileText className="mx-auto h-8 w-8 text-slate-300 dark:text-neutral-600 mb-2" />
                <p className="text-sm font-semibold text-slate-700 dark:text-neutral-300">
                  Brak wygenerowanych wersji CV dla tej oferty
                </p>
                <p className="text-xs text-slate-400 dark:text-neutral-500 mt-1 mb-3">
                  Użyj generatora AI, aby dopasować profil lub szablon bazowy
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => onGenerateCV(job)}
                  className="rounded-xl"
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                  Generuj CV (v1)
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {cvVersions.map((v) => (
                  <div
                    key={v.id}
                    className="p-3.5 flex items-center justify-between gap-3 bg-slate-50/70 border border-slate-200/80 rounded-xl dark:bg-neutral-950/60 dark:border-transparent"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {v.title
                            ? `${v.title} (v${v.version_number})`
                            : `Wersja v${v.version_number}`}
                        </span>
                        {v.is_active && (
                          <Badge variant="success">Aktywna</Badge>
                        )}
                        <span className="text-xs text-slate-400 dark:text-neutral-500">
                          Język: {v.language.toUpperCase()}
                        </span>
                      </div>
                      {v.change_summary && (
                        <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
                          {v.change_summary}
                        </p>
                      )}
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenCVVersion(v, job)}
                      className="text-xs rounded-xl"
                    >
                      Otwórz w edytorze
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "notes" && (
          <div className="space-y-4 flex flex-col h-full">
            <Textarea
              label="Prywatne notatki o ofercie"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Zapisz swoje przemyślenia, pytania do rekrutera, proponowaną stawkę lub uwagi ze spotkań..."
              rows={8}
              className="min-h-[180px]"
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="primary"
                onClick={handleSaveNotes}
                isLoading={isSavingNotes}
                className="rounded-xl"
              >
                Zapisz notatki
              </Button>
            </div>
          </div>
        )}

        {activeTab === "raw" && (
          <JobOfferDescription job={job} />
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-slate-200/80 bg-slate-50/80 px-6 py-4 flex items-center justify-between gap-3 shrink-0 dark:border-neutral-800/80 dark:bg-neutral-900">
        <div className="flex items-center gap-2">
          {job.status === "inbox" && !isQueued && !isParsing && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleReparse("ai")}
                isLoading={isReparsing}
                className="text-xs rounded-xl"
              >
                <Sparkles className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
                Parsuj przez AI
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleReparse("traditional")}
                isLoading={isReparsing}
                className="text-xs rounded-xl"
              >
                <Cpu className="h-3.5 w-3.5 mr-1.5 text-slate-600 dark:text-neutral-400" />
                Auto-parsuj tradycyjne
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onClose} className="rounded-xl">
            Zamknij
          </Button>
          <Button
            size="sm"
            variant="success"
            onClick={() => onGenerateCV(job)}
            className="rounded-xl font-bold"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Generuj dedykowane CV
          </Button>
        </div>
      </div>

      {/* Status Transition Modal */}
      <StatusTransitionModal
        job={job}
        isOpen={isStatusModalOpen}
        onClose={() => setIsStatusModalOpen(false)}
        onSuccess={(updated) => {
          setIsStatusModalOpen(false);
          onJobUpdated(updated);
        }}
      />

      {/* Follow Up Modal */}
      <FollowUpModal
        job={job}
        isOpen={isFollowUpModalOpen}
        onClose={() => setIsFollowUpModalOpen(false)}
      />
    </Modal>
  );
};
