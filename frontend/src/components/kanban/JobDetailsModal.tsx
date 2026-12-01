import React, { useEffect, useRef, useState } from "react";
import {
  Building,
  MapPin,
  ExternalLink,
  Sparkles,
  Clock,
  CheckCircle,
  Check,
  FileText,
  AlertCircle,
  Calendar,
  Layers,
  Edit3,
  Edit2,
  Cpu,
  X,
  Paperclip,
  Tag as TagIcon,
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
} from "lucide-react";
import { api } from "../../lib/api";
import { RatingStars } from "../ui/RatingStars";
import type {
  CVVersionRead,
  JobOfferRead,
  JobOfferSummaryRead,
  JobStatusType,
} from "../../types";
import type { JobRealtimeHint } from "../../hooks/useRealtime";
import {
  PORTAL_LABELS,
  WORK_MODEL_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
} from "../../lib/constants";
import {
  formatDeadline,
  formatSalary,
  getSalaryPeriodLabel,
  normalizeJobOfferUrl,
} from "../../lib/formatters";
import { cn } from "../../lib/utils";
import { RecruitmentTimeline } from "../events/RecruitmentTimeline";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { Modal } from "../ui/Modal";
import { Textarea } from "../ui/Textarea";
import { JobOfferDescription } from "../jobs/JobOfferDescription";
import { JobAttachmentsTab } from "../jobs/JobAttachmentsTab";
import { StatusTransitionModal } from "../modals/StatusTransitionModal";
import { FollowUpModal } from "../modals/FollowUpModal";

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
    "structured" | "timeline" | "attachments" | "notes" | "raw" | "versions"
  >("structured");
  const [notes, setNotes] = useState("");
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [isReparsing, setIsReparsing] = useState(false);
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
  const isExpiredWithoutApp = isDeadlineExpiredWithoutApplication(job);

  const handleSaveNotes = async () => {
    try {
      setIsSavingNotes(true);
      const updated = await api.jobs.update(job.id, { notes });
      onJobUpdated(updated);
      alert("Notatki zostały zapisane.");
    } catch {
      alert("Błąd podczas zapisywania notatek.");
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
      alert("Nie udało się zaktualizować statusu oferty.");
    }
  };

  const handleRatingChange = async (newRating: number) => {
    try {
      const updated = await api.jobs.update(job.id, { rating: newRating });
      onJobUpdated(updated);
    } catch {
      alert("Nie udało się zaktualizować rangi oferty.");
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
      alert("Nie udało się dodać tagu.");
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
      alert("Nie udało się usunąć tagu.");
    }
  };

  const handleReparse = async (mode: "ai" | "traditional" = "ai") => {
    try {
      setIsReparsing(true);
      const updated = await api.jobs.reparse(job.id, mode);
      onJobUpdated(updated);
      if (updated.status === "failed_parsing") {
        alert(
          updated.error_message ||
            (mode === "ai"
              ? "Błąd podczas ponownego parsowania oferty przez AI."
              : "Błąd podczas tradycyjnego parsowania oferty.")
        );
      } else {
        alert(
          mode === "ai"
            ? "Parsowanie AI zakończone pomyślnie."
            : "Tradycyjne parsowanie zakończone pomyślnie."
        );
      }
    } catch {
      alert(
        mode === "ai"
          ? "Błąd podczas ponownego parsowania oferty przez AI."
          : "Błąd podczas tradycyjnego parsowania oferty."
      );
    } finally {
      setIsReparsing(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="4xl"
      className="p-0 overflow-hidden w-full max-w-4xl h-[85vh] max-h-[85vh] flex flex-col"
      contentClassName="p-0 flex flex-col flex-1 overflow-hidden h-full"
    >
      {/* Header Container */}
      <div className="bg-slate-50/90 border-b border-slate-200/80 px-6 py-4.5 shrink-0 dark:bg-neutral-900/90 dark:border-transparent">
        {/* Top Utility Bar: Source pills, work model, contract type, external link, and close button */}
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200/60 dark:border-neutral-800/60">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full text-[10px] py-0.5 px-2.5 font-bold uppercase tracking-wider bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 border border-slate-200/60 dark:border-neutral-700/60">
              {PORTAL_LABELS[job.source_portal] || job.source_portal}
            </span>
            {job.work_model && (
              <span className="rounded-full text-[10px] py-0.5 px-2.5 font-semibold border-2 border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/60 text-slate-600 dark:text-neutral-300">
                {WORK_MODEL_LABELS[job.work_model] || job.work_model}
                {job.work_model_details ? ` (${job.work_model_details})` : ""}
              </span>
            )}
            {job.contract_type && (
              <span className="rounded-full text-[10px] py-0.5 px-2.5 font-semibold border-2 border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/60 text-slate-600 dark:text-neutral-300">
                {job.contract_type}
              </span>
            )}
            {job.source_url && (
              <a
                href={normalizeJobOfferUrl(job.source_url)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full py-0.5 px-2.5 text-xs font-medium text-indigo-600 bg-indigo-50/80 hover:bg-indigo-100 dark:text-indigo-300 dark:bg-indigo-950/40 dark:hover:bg-indigo-950/70 border border-indigo-200/60 dark:border-indigo-800/50 transition-colors"
                title="Otwórz oryginalną ofertę pracy w nowej karcie"
              >
                <span>Otwórz ogłoszenie źródłowe</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 transition-colors outline-none focus:outline-none focus:ring-2 focus:ring-indigo-500/40 shrink-0 cursor-pointer"
            aria-label="Zamknij"
            title="Zamknij (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hero & Metadata Block */}
        <div className="mt-3.5 space-y-2.5">
          {/* Job Title */}
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-tight tracking-tight">
            {job.role_title || "Nieokreślone stanowisko"}
          </h2>

          {/* Metadata Ribbon */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600 dark:text-neutral-300">
            {/* Company Name */}
            <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-neutral-200">
              <Building className="h-4 w-4 text-indigo-500 shrink-0" />
              <span>{job.company_name || "Nieznana firma"}</span>
            </span>

            {/* Location */}
            {job.locations && job.locations.length > 0 && (
              <span className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-indigo-500 shrink-0" />
                <span>{job.locations.join(", ")}</span>
              </span>
            )}

            {/* Salary Badge */}
            {salaryText && (
              <span className="inline-flex items-center gap-1.5 font-bold text-xs text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50 px-3 py-1 rounded-full border border-emerald-200/60 dark:border-emerald-800/60 shrink-0">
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

            {/* Application Deadline Badge (Moved to Metadata Ribbon) */}
            {deadlineInfo && (
              <Badge
                variant={
                  deadlineInfo.isExpired
                    ? "danger"
                    : deadlineInfo.isUrgent
                    ? "warning"
                    : "secondary"
                }
                className="text-xs rounded-full border-2 shrink-0 py-1"
              >
                <Clock className="h-3.5 w-3.5 mr-1 shrink-0" />
                <span>{deadlineInfo.detailText}</span>
              </Badge>
            )}
          </div>

          {/* Rating and Tags Row */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
            {/* Rating Stars */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-neutral-400">
                Ranga oferty:
              </span>
              <RatingStars
                rating={job.rating || 1}
                interactive
                size="sm"
                onChange={handleRatingChange}
                showLabel
              />
            </div>

            {/* User Tags */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(job.tags || []).map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] text-slate-600 font-mono dark:bg-neutral-800 dark:text-neutral-300 border border-slate-200/60 dark:border-neutral-700/60"
                >
                  <TagIcon className="h-3 w-3 text-indigo-500 shrink-0" />
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="ml-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors outline-none focus:outline-none"
                    title="Usuń tag"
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
                  className="h-6.5 w-24 text-xs rounded-full border border-slate-200 bg-white px-2.5 text-slate-800 dark:border-transparent dark:bg-neutral-950 dark:focus:bg-neutral-950 dark:text-neutral-200 focus:w-36 outline-none focus:outline-none focus:border-indigo-500 dark:focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/30 transition-all shadow-none"
                />
                {newTagInput.trim() && (
                  <button
                    type="button"
                    onClick={handleAddTag}
                    disabled={isAddingTag}
                    className="p-1 rounded-full text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-neutral-800 transition-colors outline-none focus:outline-none"
                    title="Dodaj tag"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Archive Banner */}
        {job.status === "archived" && (
          <div className="mt-3.5 rounded-2xl bg-stone-100/90 border border-stone-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-stone-800 dark:bg-neutral-800/60 dark:border-transparent dark:text-neutral-300 shadow-none">
            <div className="flex items-start gap-2.5">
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
            {!isExpiredWithoutApp && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("ready")}
                className="text-xs rounded-xl bg-white dark:bg-neutral-900 border-stone-300 dark:border-neutral-700 text-stone-800 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 shrink-0 gap-1.5 shadow-none"
              >
                <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Przywróć do gotowych
              </Button>
            )}
          </div>
        )}

        {/* Queued Parsing Banner */}
        {isQueued && (
          <div className="mt-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 p-3.5 flex items-center gap-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:border-transparent dark:text-amber-300 shadow-none">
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
          <div className="mt-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200 p-3.5 flex items-center gap-2.5 text-xs text-indigo-800 dark:bg-indigo-950/40 dark:border-transparent dark:text-indigo-300 shadow-none">
            <RefreshCw className="h-4 w-4 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
            <div>
              <p className="font-semibold text-indigo-950 dark:text-indigo-200">
                {realtimeHint?.message || "Trwa analiza oferty pracy..."}
              </p>
              <p className="mt-0.5 text-indigo-700 dark:text-indigo-300/90">
                Po zakończeniu przetwarzania dane strukturalne zaktualizują się automatycznie.
              </p>
            </div>
          </div>
        )}

        {/* Failed Parsing Banner */}
        {job.status === "failed_parsing" && !isParsing && (
          <div className="mt-3.5 rounded-2xl bg-rose-50/80 border border-rose-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800 dark:bg-rose-950/40 dark:border-transparent dark:text-rose-300 shadow-none">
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
                className="text-xs rounded-xl bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:bg-neutral-900 dark:border-indigo-900/60 dark:text-indigo-400 dark:hover:bg-neutral-800 shadow-none"
              >
                <Sparkles className="h-3 w-3 mr-1 text-indigo-600 dark:text-indigo-400" />
                Parsuj przez AI
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleReparse("traditional")}
                isLoading={isReparsing}
                className="text-xs rounded-xl bg-white border-slate-200 text-slate-700 hover:bg-slate-50 dark:bg-neutral-900 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 shadow-none"
              >
                <Cpu className="h-3 w-3 mr-1 text-slate-600 dark:text-neutral-400" />
                Auto-parsuj tradycyjne
              </Button>
            </div>
          </div>
        )}

        {/* Workflow Action Bar */}
        <div className="mt-3.5 rounded-2xl bg-slate-100/90 dark:bg-neutral-800/60 p-3 border border-slate-200/80 dark:border-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-none">
          {/* Left: Status Badge, Applied Date & Manual Select */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Current Status Badge */}
            {isQueued ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border-2 shadow-none bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                Oczekuje w kolejce
              </span>
            ) : isParsing ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border-2 shadow-none bg-indigo-50 text-indigo-700 border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-600">
                <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                Parsowanie AI...
              </span>
            ) : (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border-2 shadow-none",
                  STATUS_COLORS[job.status]?.bg || "bg-slate-100 dark:bg-neutral-800",
                  STATUS_COLORS[job.status]?.text || "text-slate-700 dark:text-neutral-200",
                  STATUS_COLORS[job.status]?.border || "border-slate-300 dark:border-neutral-700"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full shrink-0",
                    STATUS_COLORS[job.status]?.dot || "bg-slate-400"
                  )}
                />
                {STATUS_LABELS[job.status] || job.status}
              </span>
            )}

            {/* Applied Date Pill (Clickable to edit application details) */}
            {job.applied_at && (
              <button
                type="button"
                onClick={() => setIsStatusModalOpen(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50 px-2.5 py-1 rounded-full border border-amber-200/60 dark:border-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors cursor-pointer outline-none focus:outline-none"
                title="Kliknij, aby edytować szczegóły aplikacji"
              >
                <Send className="h-3 w-3 shrink-0" />
                <span>Zaaplikowano: {new Date(job.applied_at).toLocaleDateString("pl-PL")}</span>
              </button>
            )}

            {/* Manual Status Switcher */}
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-neutral-400">
              <span className="text-slate-300 dark:text-neutral-700 hidden sm:inline">•</span>
              <label htmlFor="manual-status-select" className="text-xs text-slate-500 dark:text-neutral-400 whitespace-nowrap">
                Zmień status ręcznie:
              </label>
              {job.status === "archived" && isExpiredWithoutApp ? (
                <select
                  id="manual-status-select"
                  value={job.status}
                  onChange={(e) =>
                    handleStatusChange(e.target.value as JobStatusType)
                  }
                  className="text-xs rounded-xl border border-slate-200 bg-white px-2 py-1 text-slate-700 dark:border-transparent dark:bg-neutral-950 dark:focus:bg-neutral-950 dark:text-neutral-200 cursor-pointer outline-none focus:outline-none focus:border-indigo-500 dark:focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/30 transition-colors shadow-none"
                >
                  <option value="archived">Zarchiwizowane</option>
                  <option value="applied">Zaaplikowano</option>
                  <option value="interview">Rozmowy</option>
                  <option value="offer">Oferta</option>
                  <option value="rejected">Odrzucone</option>
                </select>
              ) : (
                <select
                  id="manual-status-select"
                  value={job.status}
                  onChange={(e) =>
                    handleStatusChange(e.target.value as JobStatusType)
                  }
                  className="text-xs rounded-xl border border-slate-200 bg-white px-2 py-1 text-slate-700 dark:border-transparent dark:bg-neutral-950 dark:focus:bg-neutral-950 dark:text-neutral-200 cursor-pointer outline-none focus:outline-none focus:border-indigo-500 dark:focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/30 transition-colors shadow-none"
                >
                  <option value="inbox">Do przetworzenia</option>
                  <option value="ready">Gotowe do aplikacji</option>
                  <option value="applied">Zaaplikowano</option>
                  <option value="interview">Rozmowy</option>
                  <option value="offer">Oferta</option>
                  <option value="rejected">Odrzucone</option>
                  <option value="archived">Zarchiwizowane</option>
                </select>
              )}
            </div>
          </div>

          {/* Right: Stage Transition & Auxiliary Actions */}
          <div className="flex flex-wrap items-center sm:justify-end gap-2 shrink-0">
            {job.status === "archived" && (
              <>
                {isExpiredWithoutApp ? (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setIsStatusModalOpen(true)}
                      className="text-xs font-bold rounded-xl shadow-none"
                    >
                      <Send className="h-3.5 w-3.5 mr-1.5" />
                      Aplikowałem na tę ofertę
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleStatusChange("interview")}
                      className="text-xs font-semibold rounded-xl bg-purple-600 hover:bg-purple-500 text-white shadow-none"
                    >
                      <Users className="h-3.5 w-3.5 mr-1.5" />
                      Zaproszenie na rozmowę
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="success"
                    onClick={() => handleStatusChange("ready")}
                    className="text-xs rounded-xl font-bold shadow-none"
                  >
                    <ArchiveRestore className="h-3.5 w-3.5 mr-1.5" />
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
                  className="text-xs rounded-xl border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 shadow-none"
                >
                  <CheckCircle className="h-3.5 w-3.5 mr-1 text-indigo-600 dark:text-indigo-400" />
                  Do aplikacji
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setIsStatusModalOpen(true)}
                  className="text-xs font-bold rounded-xl shadow-none"
                >
                  <Send className="h-3.5 w-3.5 mr-1.5" />
                  Zaaplikowano
                </Button>
              </>
            )}

            {job.status === "ready" && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => setIsStatusModalOpen(true)}
                className="text-xs font-bold rounded-xl shadow-none"
              >
                <Send className="h-3.5 w-3.5 mr-1.5" />
                Aplikowałem na tę ofertę
              </Button>
            )}

            {job.status === "applied" && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsStatusModalOpen(true)}
                  className="text-xs rounded-xl border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 hover:bg-slate-50 dark:text-neutral-300 dark:hover:bg-neutral-800 shadow-none"
                  title="Edytuj datę wysłania, notatki lub dokumenty powiązane z aplikacją"
                >
                  <Edit2 className="h-3.5 w-3.5 mr-1 text-slate-500 dark:text-neutral-400" />
                  Szczegóły aplikacji
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsFollowUpModalOpen(true)}
                  className="text-xs rounded-xl border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-neutral-900 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-neutral-800 shadow-none"
                >
                  <MessageSquare className="h-3.5 w-3.5 mr-1.5 text-indigo-600 dark:text-indigo-400" />
                  Generuj follow-up
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => handleStatusChange("interview")}
                  className="text-xs font-semibold rounded-xl bg-purple-600 hover:bg-purple-500 text-white shadow-none"
                >
                  <Users className="h-3.5 w-3.5 mr-1.5" />
                  Zaproszenie na rozmowę
                </Button>
              </>
            )}

            {job.status === "interview" && (
              <Button
                size="sm"
                variant="success"
                onClick={() => handleStatusChange("offer")}
                className="text-xs rounded-xl font-bold shadow-none"
              >
                <Award className="h-3.5 w-3.5 mr-1.5" />
                Otrzymano ofertę
              </Button>
            )}

            {job.status === "rejected" && (
              <Button
                size="sm"
                variant="success"
                onClick={() => handleStatusChange("ready")}
                className="text-xs rounded-xl font-bold shadow-none"
              >
                <ArchiveRestore className="h-3.5 w-3.5 mr-1.5" />
                Przywróć do gotowych
              </Button>
            )}

            {job.status !== "rejected" && job.status !== "archived" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("rejected")}
                className="text-xs rounded-xl text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/60 bg-white dark:bg-neutral-900 hover:bg-rose-50 dark:hover:bg-neutral-800 shadow-none"
                title="Odrzuć ofertę i przenieś do archiwum"
              >
                <XCircle className="h-3.5 w-3.5 mr-1 text-rose-500 dark:text-rose-400" />
                Odrzuć ofertę
              </Button>
            )}

            {job.status !== "archived" && job.status !== "rejected" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange("archived")}
                className="text-xs rounded-xl text-stone-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-slate-100 dark:hover:bg-neutral-800 shadow-none"
                title="Przenieś ofertę do archiwum"
              >
                <Archive className="h-3.5 w-3.5 mr-1 text-stone-500 dark:text-neutral-400" />
                Zarchiwizuj ofertę
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200/80 bg-white/95 px-6 py-2.5 shrink-0 dark:border-neutral-800 dark:bg-neutral-900/95">
        <nav className="flex space-x-2 text-xs font-semibold overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("structured")}
            className={`rounded-xl px-3.5 py-1.5 transition-colors ${
              activeTab === "structured"
                ? "bg-indigo-600 text-white shadow-none"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
            }`}
          >
            Wymagania i AI
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("timeline")}
            className={`rounded-xl px-3.5 py-1.5 transition-colors flex items-center gap-1.5 ${
              activeTab === "timeline"
                ? "bg-indigo-600 text-white shadow-none"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
            }`}
          >
            <Calendar className="h-4 w-4" />
            Oś czasu rekrutacji
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("attachments")}
            className={`rounded-xl px-3.5 py-1.5 transition-colors flex items-center gap-1.5 ${
              activeTab === "attachments"
                ? "bg-indigo-600 text-white shadow-none"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
            }`}
          >
            <Paperclip className="h-4 w-4" />
            Załączniki
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("versions")}
            className={`rounded-xl px-3.5 py-1.5 transition-colors flex items-center gap-1.5 ${
              activeTab === "versions"
                ? "bg-indigo-600 text-white shadow-none"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
            }`}
          >
            <Layers className="h-4 w-4" />
            Wersje CV ({cvVersions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("notes")}
            className={`rounded-xl px-3.5 py-1.5 transition-colors flex items-center gap-1.5 ${
              activeTab === "notes"
                ? "bg-indigo-600 text-white shadow-none"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
            }`}
          >
            <Edit3 className="h-4 w-4" />
            Moje notatki
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("raw")}
            className={`rounded-xl px-3.5 py-1.5 transition-colors flex items-center gap-1.5 ${
              activeTab === "raw"
                ? "bg-indigo-600 text-white shadow-none"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
            }`}
          >
            <FileText className="h-4 w-4" />
            Treść ogłoszenia
          </button>
        </nav>
      </div>

      {/* Tab Contents */}
      <div className="p-6 overflow-y-auto flex-1 dark:bg-neutral-900">
        {activeTab === "structured" && (
          <div className="space-y-6">
            {structured ? (
              <>
                {structured.role_summary && (
                  <div className="border-l-2 border-indigo-500 pl-4 py-1 my-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-1">
                      Podsumowanie roli
                    </p>
                    <p className="text-sm text-slate-700 dark:text-neutral-300 leading-relaxed font-normal">
                      {structured.role_summary}
                    </p>
                  </div>
                )}

                {/* Tech Stack */}
                {(() => {
                  const rawPayload =
                    "raw_payload" in job ? job.raw_payload : undefined;
                  const techStackList = structured?.tech_stack?.length
                    ? structured.tech_stack
                    : rawPayload?.tech_stack_raw || [];
                  if (!techStackList.length) return null;
                  return (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-2.5">
                        Stos technologiczny
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {techStackList.map((tech, idx) => (
                          <span
                            key={idx}
                            className="rounded-full bg-slate-100 px-3 py-1 text-xs font-mono font-medium text-slate-700 border border-slate-200/60 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700/60"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Must Have */}
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-3 flex items-center gap-1.5">
                      <CheckCircle className="h-4 w-4 text-emerald-500" />
                      Wymagania konieczne (Must-have)
                    </h4>
                    {structured.must_have && structured.must_have.length > 0 ? (
                      <ul className="space-y-2 text-xs text-slate-700 dark:text-neutral-300">
                        {structured.must_have.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-neutral-500 italic">Brak wyspecyfikowanych wymagań must-have.</p>
                    )}
                  </div>

                  {/* Nice to Have */}
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-3">
                      Mile widziane (Nice-to-have)
                    </h4>
                    {structured.nice_to_have && structured.nice_to_have.length > 0 ? (
                      <ul className="space-y-2 text-xs text-slate-700 dark:text-neutral-300">
                        {structured.nice_to_have.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0 mt-1.5" />
                            <span className="leading-relaxed">{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-neutral-500 italic">Brak wymagań nice-to-have.</p>
                    )}
                  </div>
                </div>

                {/* Benefits */}
                {structured.benefits && structured.benefits.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-3">
                      Benefity i warunki
                    </h4>
                    <ul className="space-y-2 text-xs text-slate-700 dark:text-neutral-300">
                      {structured.benefits.map((b, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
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
                    className="p-3.5 flex items-center justify-between gap-3 bg-slate-50/70 border border-slate-200/80 rounded-xl dark:bg-neutral-950/60 dark:border-neutral-800"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          Wersja v{v.version_number}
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
      <div className="border-t border-slate-200/80 bg-slate-50/80 px-6 py-4 flex items-center justify-between shrink-0 dark:border-neutral-800 dark:bg-neutral-900/90">
        <div className="flex items-center gap-2">
          {(job.status === "inbox" || job.status === "failed_parsing") &&
            !isQueued &&
            !isParsing && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleReparse("ai")}
                isLoading={isReparsing}
                className="text-xs rounded-xl"
              >
                <Sparkles className="h-3.5 w-3.5 mr-1.5 text-indigo-600 dark:text-indigo-400" />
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

          {job.status === "applied" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsFollowUpModalOpen(true)}
              className="text-xs rounded-xl bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50 dark:bg-neutral-950 dark:border-indigo-900/60 dark:text-indigo-400 dark:hover:bg-neutral-850"
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1.5 text-indigo-600 dark:text-indigo-400" />
              Generuj follow-up
            </Button>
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
