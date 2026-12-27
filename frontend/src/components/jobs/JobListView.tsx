import React, { useEffect, useState, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  Filter,
  RefreshCw,
  Building,
  MapPin,
  Clock,
  Sparkles,
  MoreVertical,
  Trash2,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Cpu,
  MessageSquare,
  AlertTriangle,
  HelpCircle,
  Archive,
  ArchiveRestore,
  XCircle,
  Send,
  Users,
  Award,
  Inbox,
  Plus,
  Target,
} from "lucide-react";
import { api } from "../../lib/api";
import type {
  JobOfferRead,
  JobOfferSummaryRead,
  JobStatusType,
} from "../../types";
import type { JobRealtimeHint } from "../../hooks/useRealtime";
import { FollowUpModal } from "../modals/FollowUpModal";
import { AddManualJobModal } from "./AddManualJobModal";
import {
  ColumnVisibilityMenu,
  DEFAULT_COLUMN_VISIBILITY,
  JOB_LIST_COLUMNS,
  loadColumnVisibility,
  saveColumnVisibility,
  type ColumnVisibilityState,
  type JobListColumnKey,
} from "./ColumnVisibilityMenu";
import { JobsViewToggle, type JobsViewMode } from "./JobsViewToggle";
import {
  LANGUAGE_BADGE_STYLES,
  LANGUAGE_LABELS,
  LANGUAGE_SHORT_LABELS,
  WORK_MODEL_LABELS,
} from "../../lib/constants";
import {
  formatRelativeCreatedDate,
  formatSalary,
  getSalaryPeriodLabel,
  getUnifiedJobStatus,
  isExternalHttpUrl,
  normalizeJobOfferUrl,
} from "../../lib/formatters";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import {
  toAnchorRect,
  useConfirm,
  useToast,
  type AnchorRect,
} from "../ui/FeedbackProvider";
import { Input } from "../ui/Input";
import { RatingStars } from "../ui/RatingStars";
import {
  formatMatchDate,
  getMatchScoreBadgeClasses,
} from "../kanban/JobMatchDetailsTab";

export type SortField =
  | "role_title"
  | "match_score"
  | "location"
  | "status"
  | "created_at"
  | "work_model"
  | "salary"
  | "deadline"
  | "rating";
export type SortDirection = "asc" | "desc";

const GENERIC_DETAILS_REGEX =
  /^(?:(?:w\s+)?100%|pełna|w\s+pełni|fully)?\s*(?:praca\s+)?(?:zdalna|zdalnie|remote)(?:\s+praca)?$|^(?:w\s+pełni\s+)?(?:praca\s+)?(?:stacjonarna|stacjonarnie|onsite|on-site|biuro|w\s+biurze)(?:\s+praca)?$|^(?:praca\s+)?(?:hybryda|hybrydowo|hybrid)$|^home\s+office(?:\s+work)?$/i;

function hasMeaningfulWorkModelDetails(
  workModel?: string | null,
  details?: string | null
): boolean {
  if (!details || !details.trim()) return false;
  const clean = details.trim();
  if (GENERIC_DETAILS_REGEX.test(clean)) return false;
  if (workModel) {
    const label = WORK_MODEL_LABELS[workModel as keyof typeof WORK_MODEL_LABELS];
    if (label && clean.toLowerCase() === label.toLowerCase()) return false;
    if (clean.toLowerCase() === workModel.toLowerCase()) return false;
  }
  return true;
}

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

interface JobListViewProps {
  isArchive?: boolean;
  isActive?: boolean;
  onSelectJob: (job: JobOfferSummaryRead | JobOfferRead) => void;
  onGenerateCV: (job: JobOfferSummaryRead | JobOfferRead) => void;
  refreshTrigger?: number;
  jobRealtimeHints?: Record<string, JobRealtimeHint>;
  viewMode?: JobsViewMode;
  onSwitchView?: (view: JobsViewMode) => void;
}

export const JobListView: React.FC<JobListViewProps> = ({
  isArchive = false,
  isActive = true,
  onSelectJob,
  onGenerateCV,
  refreshTrigger,
  jobRealtimeHints,
  viewMode = "list",
  onSwitchView,
}) => {
  const [jobs, setJobs] = useState<(JobOfferSummaryRead | JobOfferRead)[]>([]);
  const confirm = useConfirm();
  const toast = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [reparsingIds, setReparsingIds] = useState<Set<string>>(new Set());
  const fetchSeqRef = useRef(0);
  const lastFetchedTriggerRef = useRef<number | null>(null);
  const lastFetchedArchiveRef = useRef<boolean | null>(null);

  // Filter & Search states
  const [searchTerm, setSearchTerm] = useState("");
  const [workModelFilter, setWorkModelFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [ratingFilter, setRatingFilter] = useState<string>("all");
  const [languageFilter, setLanguageFilter] = useState<string>("all");
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);

  // Sorting states
  const [sortField, setSortField] = useState<SortField>("created_at");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  // Column visibility state (persisted in localStorage; role_title is always locked visible)
  const [visibleColumns, setVisibleColumns] = useState<ColumnVisibilityState>(() =>
    loadColumnVisibility()
  );

  const handleToggleColumn = (key: JobListColumnKey) => {
    if (key === "role_title") return;
    setVisibleColumns((prev) => {
      const next: ColumnVisibilityState = {
        ...prev,
        [key]: !prev[key],
        role_title: true,
      };
      saveColumnVisibility(next);
      return next;
    });
  };

  const handleResetColumns = () => {
    const next: ColumnVisibilityState = { ...DEFAULT_COLUMN_VISIBILITY };
    setVisibleColumns(next);
    saveColumnVisibility(next);
  };

  const { gridTemplateColumns, tableMinWidthPx } = useMemo(() => {
    const actionsWidthPx = isArchive ? 72 : 36;
    const activeCols = JOB_LIST_COLUMNS.filter(
      (col) => col.locked || visibleColumns[col.key]
    );
    const tracks = [
      "40px",
      ...activeCols.map((col) => col.gridTrack),
      `${actionsWidthPx}px`,
    ];
    const sumMinWidths =
      40 +
      activeCols.reduce((acc, col) => acc + col.minWidthPx, 0) +
      actionsWidthPx;
    const gapsPx = (tracks.length - 1) * 16;
    return {
      gridTemplateColumns: tracks.join(" "),
      tableMinWidthPx: sumMinWidths + gapsPx + 48,
    };
  }, [visibleColumns, isArchive]);

  // Selection & Bulk actions states
  const [selectedJobIds, setSelectedJobIds] = useState<Set<string>>(new Set());
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<JobStatusType>("ready");
  const masterCheckboxRef = useRef<HTMLInputElement>(null);

  // Follow-up modal state
  const [followUpJob, setFollowUpJob] = useState<
    JobOfferSummaryRead | JobOfferRead | null
  >(null);
  const [isAddManualModalOpen, setIsAddManualModalOpen] = useState(false);

  // Context menu portal state
  const [activeMenu, setActiveMenu] = useState<{
    job: JobOfferSummaryRead | JobOfferRead;
    rect: DOMRect;
  } | null>(null);
  const [confirmingDeleteJobId, setConfirmingDeleteJobId] = useState<
    string | null
  >(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Work model tooltip portal state
  const [workModelTooltip, setWorkModelTooltip] = useState<{
    text: string;
    rect: DOMRect;
  } | null>(null);

  // Salary period tooltip portal state
  const [salaryTooltip, setSalaryTooltip] = useState<{
    text: string;
    rect: DOMRect;
  } | null>(null);

  // Close context menu & tooltips on scroll, resize, or outside click
  useEffect(() => {
    if (!activeMenu && !workModelTooltip && !salaryTooltip) return;

    const handleDismiss = () => {
      if (activeMenu) setActiveMenu(null);
      if (workModelTooltip) setWorkModelTooltip(null);
      if (salaryTooltip) setSalaryTooltip(null);
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-kf-confirm-dialog]")) {
        return;
      }
      if (
        activeMenu &&
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        !target?.closest(`[data-menu-trigger="${activeMenu.job.id}"]`)
      ) {
        setActiveMenu(null);
      }
    };

    window.addEventListener("scroll", handleDismiss, { capture: true, passive: true });
    window.addEventListener("resize", handleDismiss, { passive: true });
    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      window.removeEventListener("scroll", handleDismiss, { capture: true });
      window.removeEventListener("resize", handleDismiss);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [activeMenu, workModelTooltip, salaryTooltip]);

  const fetchJobs = async () => {
    lastFetchedTriggerRef.current = refreshTrigger ?? 0;
    lastFetchedArchiveRef.current = isArchive;
    const requestId = ++fetchSeqRef.current;
    try {
      setIsLoading(true);
      const [jobsData, tagsData] = await Promise.all([
        api.jobs.list({ archived: isArchive, limit: 150 }),
        api.jobs.listTags().catch(() => []),
      ]);
      if (requestId !== fetchSeqRef.current) return;
      setJobs(jobsData);
      setAvailableTags(tagsData);
    } catch {
      // ignore
    } finally {
      if (requestId === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!isActive) return;
    const currentTrigger = refreshTrigger ?? 0;
    if (
      lastFetchedTriggerRef.current !== null &&
      lastFetchedTriggerRef.current === currentTrigger &&
      lastFetchedArchiveRef.current === isArchive
    ) {
      return;
    }
    fetchJobs();
  }, [isActive, refreshTrigger, isArchive]);

  useEffect(() => {
    if (!jobRealtimeHints) return;
    setJobs((prev) => {
      let changed = false;
      const next = prev.map((job) => {
        const hint = jobRealtimeHints[job.id];
        if (hint?.status && hint.status !== job.status) {
          changed = true;
          return {
            ...job,
            status: hint.status,
            error_message:
              hint.status === "inbox" || hint.status === "parsing"
                ? null
                : job.error_message,
          };
        }
        return job;
      });
      return changed ? next : prev;
    });
  }, [jobRealtimeHints]);

  const availableLocations = useMemo(() => {
    const locSet = new Set<string>();
    jobs.forEach((job) => {
      if (job.locations && job.locations.length > 0) {
        job.locations.forEach((loc) => {
          const trimmed = loc.trim();
          if (trimmed) locSet.add(trimmed);
        });
      } else if (job.location_raw && job.location_raw.trim()) {
        locSet.add(job.location_raw.trim());
      }
    });
    return Array.from(locSet).sort((a, b) =>
      a.localeCompare(b, "pl", { sensitivity: "base" })
    );
  }, [jobs]);

  const handleRestoreJob = async (job: JobOfferSummaryRead | JobOfferRead) => {
    try {
      const updated = await api.jobs.update(job.id, { status: "ready" });
      setJobs((prev) => prev.filter((j) => j.id !== updated.id));
      setSelectedJobIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error ? err.message : "Nie udało się przywrócić oferty.";
      toast.error(errorMsg);
    }
  };

  const handleArchiveJob = async (job: JobOfferSummaryRead | JobOfferRead) => {
    try {
      const updated = await api.jobs.update(job.id, { status: "archived" });
      setJobs((prev) => prev.filter((j) => j.id !== updated.id));
      setSelectedJobIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
    } catch {
      toast.error("Nie udało się zarchiwizować oferty.");
    }
  };

  const handleRejectJob = async (job: JobOfferSummaryRead | JobOfferRead) => {
    try {
      const updated = await api.jobs.update(job.id, { status: "rejected" });
      if (!isArchive) {
        setJobs((prev) => prev.filter((j) => j.id !== updated.id));
        setSelectedJobIds((prev) => {
          const next = new Set(prev);
          next.delete(job.id);
          return next;
        });
      } else {
        setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      }
    } catch {
      toast.error("Nie udało się odrzucić oferty.");
    }
  };

  const handleReparse = async (
    job: JobOfferSummaryRead | JobOfferRead,
    mode: "ai" | "traditional" = "ai"
  ) => {
    try {
      setReparsingIds((prev) => new Set(prev).add(job.id));
      const updated = await api.jobs.reparse(job.id, mode);
      setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
    } catch {
      toast.error(
        mode === "ai"
          ? "Błąd podczas parsowania oferty przez AI."
          : "Błąd podczas tradycyjnego parsowania oferty."
      );
    } finally {
      setReparsingIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
    }
  };

  const handleDelete = async (
    job: JobOfferSummaryRead | JobOfferRead,
    anchorRect?: AnchorRect | null
  ) => {
    const companySuffix = job.company_name ? ` z firmy ${job.company_name}` : "";
    const confirmMessage = isArchive
      ? `Oferta „${job.role_title || "Nieokreślone stanowisko"}”${companySuffix} zostanie trwale usunięta. Tej operacji nie można cofnąć.`
      : `Oferta „${job.role_title || "Nieokreślone stanowisko"}”${companySuffix} zostanie usunięta.`;

    setConfirmingDeleteJobId(job.id);
    try {
      await confirm({
        title: isArchive ? "Trwale usunąć ofertę?" : "Usunąć ofertę?",
        description: confirmMessage,
        confirmLabel: isArchive ? "Usuń trwale" : "Usuń ofertę",
        cancelLabel: "Anuluj",
        variant: "destructive",
        anchorRect,
        onConfirm: async () => {
          try {
            await api.jobs.delete(job.id);
            setActiveMenu((prev) => (prev?.job.id === job.id ? null : prev));
            setJobs((prev) => prev.filter((j) => j.id !== job.id));
            setSelectedJobIds((prev) => {
              if (prev.has(job.id)) {
                const next = new Set(prev);
                next.delete(job.id);
                return next;
              }
              return prev;
            });
          } catch {
            toast.error("Nie udało się usunąć oferty.");
          }
        },
      });
    } finally {
      setConfirmingDeleteJobId((prev) => (prev === job.id ? null : prev));
    }
  };

  const handleBatchStatusUpdate = async () => {
    if (selectedJobIds.size === 0) return;
    try {
      setIsBatchProcessing(true);
      const ids = Array.from(selectedJobIds);
      await api.jobs.batchUpdateStatus(ids, bulkStatus);
      if (!isArchive && (bulkStatus === "rejected" || bulkStatus === "archived")) {
        setJobs((prev) => prev.filter((j) => !selectedJobIds.has(j.id)));
      } else {
        setJobs((prev) =>
          prev.map((j) => (selectedJobIds.has(j.id) ? { ...j, status: bulkStatus } : j))
        );
      }
      setSelectedJobIds(new Set());
    } catch {
      toast.error("Nie udało się zaktualizować statusu zaznaczonych ofert.");
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchRestore = async () => {
    if (selectedJobIds.size === 0) return;
    try {
      setIsBatchProcessing(true);
      const ids = Array.from(selectedJobIds);
      await api.jobs.batchUpdateStatus(ids, "ready");
      setJobs((prev) => prev.filter((j) => !selectedJobIds.has(j.id)));
      setSelectedJobIds(new Set());
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error
          ? err.message
          : "Nie udało się przywrócić wybranych ofert. Sprawdź, czy termin zgłoszeń nie upłynął.";
      toast.error(errorMsg);
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchArchive = async () => {
    if (selectedJobIds.size === 0) return;
    try {
      setIsBatchProcessing(true);
      const ids = Array.from(selectedJobIds);
      await api.jobs.batchUpdateStatus(ids, "archived");
      setJobs((prev) => prev.filter((j) => !selectedJobIds.has(j.id)));
      setSelectedJobIds(new Set());
    } catch {
      toast.error("Nie udało się zarchiwizować zaznaczonych ofert.");
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchDelete = (anchorRect?: AnchorRect | null) => {
    if (selectedJobIds.size === 0) return;
    const count = selectedJobIds.size;
    const noun =
      count === 1
        ? "zaznaczoną ofertę"
        : count < 5
        ? "zaznaczone oferty"
        : "zaznaczonych ofert";
    const confirmMessage = isArchive
      ? `Czy na pewno chcesz trwale usunąć ${count} ${noun}? Ta operacja jest nieodwracalna.`
      : `Czy na pewno chcesz usunąć ${count} ${noun}? Ta operacja jest nieodwracalna.`;

    void confirm({
      title: isArchive
        ? "Trwale usunąć zaznaczone oferty?"
        : "Usunąć zaznaczone oferty?",
      description: confirmMessage,
      confirmLabel: isArchive ? "Usuń trwale" : "Usuń zaznaczone",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect,
      onConfirm: async () => {
        try {
          setIsBatchProcessing(true);
          const ids = Array.from(selectedJobIds);
          await api.jobs.batchDelete(ids);
          setJobs((prev) => prev.filter((j) => !selectedJobIds.has(j.id)));
          setSelectedJobIds(new Set());
        } catch {
          toast.error("Nie udało się usunąć zaznaczonych ofert.");
        } finally {
          setIsBatchProcessing(false);
        }
      },
    });
  };

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "rating" || field === "created_at" ? "desc" : "asc");
    }
  };

  // Helper for deadline timestamp
  const getDeadlineTimeDiff = (
    job: JobOfferSummaryRead | JobOfferRead
  ): number => {
    if (!job.application_deadline) return Infinity;
    const trimmed = job.application_deadline.trim();
    let deadlineDate: Date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split("-").map(Number);
      deadlineDate = new Date(y, m - 1, d, 23, 59, 59, 999);
    } else {
      deadlineDate = new Date(trimmed);
    }
    const time = deadlineDate.getTime();
    if (isNaN(time)) return Infinity;
    return time - Date.now();
  };

  // Helper for numeric salary for comparison
  const getSalaryValue = (job: JobOfferSummaryRead | JobOfferRead): number => {
    if (job.salary_max !== null && job.salary_max !== undefined) {
      return job.salary_max;
    }
    if (job.salary_min !== null && job.salary_min !== undefined) {
      return job.salary_min;
    }
    return -1;
  };

  const filteredAndSortedJobs = useMemo(() => {
    return jobs
      .filter((job) => {
        // Search filter
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          const matchTitle = (job.role_title || "").toLowerCase().includes(q);
          const matchCompany = (job.company_name || "").toLowerCase().includes(q);
          const matchSource = (job.source_name || "").toLowerCase().includes(q);
          const matchLocation = (job.locations || []).some((l) =>
            l.toLowerCase().includes(q)
          );
          const matchTech = (
            job.structured_data?.tech_stack || []
          ).some((t) => t.toLowerCase().includes(q));
          if (!matchTitle && !matchCompany && !matchSource && !matchLocation && !matchTech) {
            return false;
          }
        }

        // Work model filter
        if (workModelFilter !== "all" && job.work_model !== workModelFilter) {
          return false;
        }

        // Location filter
        if (locationFilter !== "all") {
          const matchLoc =
            (job.locations &&
              job.locations.some(
                (l) => l.toLowerCase() === locationFilter.toLowerCase()
              )) ||
            (job.location_raw &&
              job.location_raw.toLowerCase().includes(locationFilter.toLowerCase()));
          if (!matchLoc) {
            return false;
          }
        }

        // Status filter
        if (statusFilter !== "all" && job.status !== statusFilter) {
          return false;
        }

        // Tag filter
        if (tagFilter !== "all" && !(job.tags || []).includes(tagFilter)) {
          return false;
        }

        // Language filter
        if (languageFilter !== "all" && (job.language || "pl") !== languageFilter) {
          return false;
        }

        // Rating filter
        if (ratingFilter !== "all") {
          const jobRating = job.rating || 1;
          if (ratingFilter === "4+") {
            if (jobRating < 4) return false;
          } else if (ratingFilter === "3+") {
            if (jobRating < 3) return false;
          } else {
            const targetRating = parseInt(ratingFilter, 10);
            if (!isNaN(targetRating) && jobRating !== targetRating) {
              return false;
            }
          }
        }

        return true;
      })
      .sort((a, b) => {
        let result = 0;

        switch (sortField) {
          case "role_title": {
            const titleA = a.role_title || "";
            const titleB = b.role_title || "";
            result = titleA.localeCompare(titleB, "pl", { sensitivity: "base" });
            break;
          }

          case "match_score": {
            const scoreA = a.match_report?.overall_score ?? null;
            const scoreB = b.match_report?.overall_score ?? null;
            if (scoreA === null && scoreB === null) {
              result = 0;
            } else if (scoreA === null) {
              result = sortDirection === "desc" ? -1 : 1;
            } else if (scoreB === null) {
              result = sortDirection === "desc" ? 1 : -1;
            } else {
              result = scoreA - scoreB;
            }
            break;
          }

          case "rating": {
            const ratingA = a.rating || 1;
            const ratingB = b.rating || 1;
            if (ratingA !== ratingB) {
              result = ratingA - ratingB;
            } else {
              const diffA = getDeadlineTimeDiff(a);
              const diffB = getDeadlineTimeDiff(b);
              let deadlineRes = 0;
              if (diffA === Infinity && diffB === Infinity) deadlineRes = 0;
              else if (diffA === Infinity) deadlineRes = 1;
              else if (diffB === Infinity) deadlineRes = -1;
              else deadlineRes = diffA - diffB;

              result = sortDirection === "desc" ? -deadlineRes : deadlineRes;
            }
            break;
          }

          case "location": {
            const locA =
              a.locations && a.locations.length > 0
                ? a.locations.join(", ")
                : a.location_raw || "";
            const locB =
              b.locations && b.locations.length > 0
                ? b.locations.join(", ")
                : b.location_raw || "";
            if (!locA && !locB) result = 0;
            else if (!locA) result = 1;
            else if (!locB) result = -1;
            else result = locA.localeCompare(locB, "pl", { sensitivity: "base" });
            break;
          }

          case "status": {
            const infoA = getUnifiedJobStatus(a);
            const infoB = getUnifiedJobStatus(b);
            result = infoA.label.localeCompare(infoB.label, "pl", { sensitivity: "base" });
            break;
          }

          case "created_at": {
            const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
            const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
            result = timeA - timeB;
            break;
          }

          case "work_model": {
            const labelA = a.work_model
              ? WORK_MODEL_LABELS[a.work_model] || a.work_model
              : "";
            const labelB = b.work_model
              ? WORK_MODEL_LABELS[b.work_model] || b.work_model
              : "";
            if (!labelA && !labelB) result = 0;
            else if (!labelA) result = 1;
            else if (!labelB) result = -1;
            else result = labelA.localeCompare(labelB, "pl");
            break;
          }

          case "salary": {
            const salA = getSalaryValue(a);
            const salB = getSalaryValue(b);
            if (salA === -1 && salB === -1) result = 0;
            else if (salA === -1) result = 1;
            else if (salB === -1) result = -1;
            else result = salA - salB;
            break;
          }

          case "deadline": {
            const diffA = getDeadlineTimeDiff(a);
            const diffB = getDeadlineTimeDiff(b);
            if (diffA === Infinity && diffB === Infinity) result = 0;
            else if (diffA === Infinity) result = 1;
            else if (diffB === Infinity) result = -1;
            else result = diffA - diffB;
            break;
          }

          default:
            result = 0;
        }

        return sortDirection === "asc" ? result : -result;
      });
  }, [jobs, searchTerm, workModelFilter, statusFilter, locationFilter, tagFilter, ratingFilter, languageFilter, sortField, sortDirection]);

  const visibleJobIds = useMemo(
    () => filteredAndSortedJobs.map((j) => j.id),
    [filteredAndSortedJobs]
  );

  const allVisibleSelected =
    visibleJobIds.length > 0 && visibleJobIds.every((id) => selectedJobIds.has(id));
  const someVisibleSelected =
    visibleJobIds.some((id) => selectedJobIds.has(id)) && !allVisibleSelected;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const handleToggleSelectAll = () => {
    setSelectedJobIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleJobIds.forEach((id) => next.delete(id));
      } else {
        visibleJobIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleToggleSelectJob = (
    jobId: string,
    e: React.MouseEvent | React.ChangeEvent
  ) => {
    e.stopPropagation();
    setSelectedJobIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) {
        next.delete(jobId);
      } else {
        next.add(jobId);
      }
      return next;
    });
  };

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-300 group-hover:text-slate-500" />;
    }
    return sortDirection === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-blue-600 font-bold" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-blue-600 font-bold" />
    );
  };

  return (
    <div className="space-y-4">
      {/* Archive Header Banner */}
      {isArchive && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-none dark:border-transparent dark:bg-neutral-900">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-300">
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Archiwum ofert
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Przeglądaj zarchiwizowane i wygasłe oferty z możliwością ich przywrócenia
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Control Bar: Search & Filters */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-none dark:border-transparent dark:bg-neutral-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-3 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-brand-500 dark:text-brand-400" />
              <Input
                placeholder="Szukaj po stanowisku, firmie, technologii..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 h-9.5 text-xs"
              />
            </div>

            <Button
              size="sm"
              variant={showFilters ? "primary" : "outline"}
              onClick={() => setShowFilters(!showFilters)}
              className="text-xs shrink-0 rounded-xl"
            >
              <Filter className="h-3.5 w-3.5 mr-1.5" />
              Filtry
              {(workModelFilter !== "all" || statusFilter !== "all" || locationFilter !== "all" || tagFilter !== "all" || ratingFilter !== "all" || languageFilter !== "all") && (
                <span className="ml-1.5 rounded-full bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300 px-1.5 py-0.2 text-[10px] font-bold">
                  !
                </span>
              )}
            </Button>

            <ColumnVisibilityMenu
              visibleColumns={visibleColumns}
              onToggleColumn={handleToggleColumn}
              onResetColumns={handleResetColumns}
            />

            {!isArchive && onSwitchView && (
              <JobsViewToggle mode={viewMode} onChange={onSwitchView} />
            )}

            <Button
              size="sm"
              variant="outline"
              onClick={fetchJobs}
              isLoading={isLoading}
              className="text-xs shrink-0 rounded-xl"
              title="Odśwież listę ofert"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>

          {!isArchive && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => setIsAddManualModalOpen(true)}
              className="h-9.5 px-3.5 text-xs shrink-0 rounded-xl"
            >
              <Plus className="h-3.5 w-3.5" />
              Dodaj ofertę
            </Button>
          )}
        </div>

        {/* Collapsible Filters */}
        {showFilters && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-neutral-800/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                Tryb pracy:
              </label>
              <select
                value={workModelFilter}
                onChange={(e) => setWorkModelFilter(e.target.value)}
                className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <option value="all">Wszystkie tryby</option>
                <option value="remote">Tylko zdalnie</option>
                <option value="hybrid">Hybrydowo</option>
                <option value="onsite">Biuro</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                Lokalizacja:
              </label>
              <select
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <option value="all">Wszystkie lokalizacje</option>
                {availableLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            {isArchive ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                  Status w archiwum:
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
                >
                  <option value="all">Wszystkie statusy w archiwum</option>
                  <option value="rejected">Odrzucone</option>
                  <option value="archived">Zarchiwizowane</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                  Status oferty:
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
                >
                  <option value="all">Wszystkie statusy</option>
                  <option value="inbox">Do przetworzenia</option>
                  <option value="ready">Gotowe do aplikacji</option>
                  <option value="applied">Zaaplikowano</option>
                  <option value="interview">Rozmowy rekrutacyjne</option>
                  <option value="offer">Oferty</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                Ranga oferty:
              </label>
              <select
                value={ratingFilter}
                onChange={(e) => setRatingFilter(e.target.value)}
                className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <option value="all">Wszystkie rangi</option>
                <option value="5">★★★★★ (5 gwiazdek)</option>
                <option value="4">★★★★☆ (4 gwiazdki)</option>
                <option value="3">★★★☆☆ (3 gwiazdki)</option>
                <option value="2">★★☆☆☆ (2 gwiazdki)</option>
                <option value="1">★☆☆☆☆ (1 gwiazdka)</option>
                <option value="4+">★★★★☆ i więcej (4+)</option>
                <option value="3+">★★★☆☆ i więcej (3+)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                Tag:
              </label>
              <select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <option value="all">Wszystkie tagi</option>
                {availableTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                Język oferty:
              </label>
              <select
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value)}
                className="w-full text-xs font-medium rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <option value="all">Wszystkie języki</option>
                <option value="pl">Polski (PL)</option>
                <option value="en">Angielski (ENG)</option>
              </select>
            </div>

            <div className="flex items-end">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearchTerm("");
                  setWorkModelFilter("all");
                  setStatusFilter("all");
                  setLocationFilter("all");
                  setTagFilter("all");
                  setRatingFilter("all");
                  setLanguageFilter("all");
                }}
                className="text-xs w-full rounded-xl"
              >
                Wyczyść filtry
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Bulk Actions Bar */}
      {selectedJobIds.size > 0 && (
        <div className="rounded-2xl border-2 border-brand-200 dark:border-brand-900/60 bg-brand-50/90 dark:bg-neutral-900 p-3.5 shadow-none flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white shadow-none">
              {selectedJobIds.size}
            </span>
            <span className="text-xs font-semibold text-brand-950 dark:text-neutral-100">
              Zaznaczono: {selectedJobIds.size}{" "}
              {selectedJobIds.size === 1
                ? "ofertę"
                : selectedJobIds.size < 5
                ? "oferty"
                : "ofert"}
              {visibleJobIds.length > 0 && (
                <span className="font-normal text-brand-700 dark:text-brand-300 ml-1">
                  (z {visibleJobIds.length} widocznych)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setSelectedJobIds(new Set())}
              disabled={isBatchProcessing}
              className="text-xs text-brand-600 dark:text-brand-400 hover:underline font-medium ml-2 disabled:opacity-50 cursor-pointer"
            >
              Odznacz wszystkie
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isArchive ? (
              <Button
                size="sm"
                variant="success"
                onClick={handleBatchRestore}
                isLoading={isBatchProcessing}
                disabled={isBatchProcessing}
                className="h-8.5 text-xs gap-1.5 rounded-xl font-semibold"
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                Przywróć zaznaczone ({selectedJobIds.size})
              </Button>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-neutral-300 hidden sm:inline">
                    Zmień status:
                  </span>
                  <select
                    value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value as JobStatusType)}
                    disabled={isBatchProcessing}
                    className="h-8.5 rounded-xl border border-slate-200 dark:border-transparent bg-white dark:bg-neutral-950 px-3 py-1 text-xs text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <option value="inbox">Do przetworzenia</option>
                    <option value="ready">Gotowe do aplikacji</option>
                    <option value="applied">Zaaplikowano</option>
                    <option value="interview">Rozmowy</option>
                    <option value="offer">Oferta</option>
                    <option value="rejected">Odrzucone</option>
                    <option value="archived">Zarchiwizowane</option>
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleBatchStatusUpdate}
                    isLoading={isBatchProcessing}
                    disabled={isBatchProcessing}
                    className="h-8.5 text-xs rounded-xl"
                  >
                    Zastosuj status
                  </Button>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleBatchArchive}
                  isLoading={isBatchProcessing}
                  disabled={isBatchProcessing}
                  className="h-8.5 text-xs gap-1.5 rounded-xl"
                  title="Przenieś zaznaczone oferty do archiwum"
                >
                  <Archive className="h-3.5 w-3.5" />
                  Zarchiwizuj ({selectedJobIds.size})
                </Button>
              </>
            )}

            <div className="h-4 w-px bg-brand-200 dark:border-neutral-800 mx-1 hidden sm:block" />

            <Button
              size="sm"
              variant="destructive"
              onClick={(e) => handleBatchDelete(toAnchorRect(e.currentTarget))}
              isLoading={isBatchProcessing}
              disabled={isBatchProcessing}
              className="h-8.5 text-xs gap-1.5 rounded-xl"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isArchive ? "Usuń trwale" : "Usuń zaznaczone"} ({selectedJobIds.size})
            </Button>
          </div>
        </div>
      )}

      {/* Main List Container */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-none dark:border-transparent dark:bg-neutral-900 overflow-hidden">
        <div className="overflow-x-auto min-w-full">
          <div
            style={
              {
                "--kf-job-list-cols": gridTemplateColumns,
                "--kf-job-list-min-w": `${tableMinWidthPx}px`,
              } as React.CSSProperties
            }
            className="md:min-w-[var(--kf-job-list-min-w)]"
          >
            {/* Table / List Header */}
            <div className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-3.5 hidden md:grid md:[grid-template-columns:var(--kf-job-list-cols)] gap-4 text-xs font-semibold text-slate-600 select-none dark:bg-neutral-800/80 dark:border-neutral-800 dark:text-neutral-300">
              {/* Checkbox (zaznacz wszystkie) */}
              <div className="flex items-center justify-center">
                <input
                  ref={masterCheckboxRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={handleToggleSelectAll}
                  className="h-4 w-4 rounded-md border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-neutral-700 dark:bg-neutral-950 cursor-pointer"
                  aria-label="Zaznacz wszystkie widoczne oferty"
                  title="Zaznacz wszystkie widoczne oferty"
                />
              </div>

              {/* Dodano (Sortable, narrow, on the far left) */}
              {visibleColumns.created_at && (
                <div
                  onClick={() => handleToggleSort("created_at")}
                  className="flex items-center justify-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-white group text-center"
                >
                  <span>Dodano</span>
                  {renderSortIndicator("created_at")}
                </div>
              )}

              {/* Stanowisko (Sortable, always visible) */}
              <div
                onClick={() => handleToggleSort("role_title")}
                className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
              >
                <span>Stanowisko</span>
                {renderSortIndicator("role_title")}
              </div>

              {/* Dopasowanie (Sortable) */}
              {visibleColumns.match_score && (
                <div
                  onClick={() => handleToggleSort("match_score")}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
                >
                  <span>Dopasowanie</span>
                  {renderSortIndicator("match_score")}
                </div>
              )}

              {/* Ranga (Sortable) */}
              {visibleColumns.rating && (
                <div
                  onClick={() => handleToggleSort("rating")}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
                >
                  <span>Ranga</span>
                  {renderSortIndicator("rating")}
                </div>
              )}

              {/* Firma (NON-SORTABLE by user requirement: "poza nazwą firmy") */}
              {visibleColumns.company && (
                <div className="flex items-center text-slate-500 dark:text-neutral-400 font-medium">
                  <span>Firma</span>
                </div>
              )}

              {/* Lokalizacja firmy (Sortable alfabetycznie) */}
              {visibleColumns.location && (
                <div
                  onClick={() => handleToggleSort("location")}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
                >
                  <span>Lokalizacja</span>
                  {renderSortIndicator("location")}
                </div>
              )}

              {/* Tryb pracy (Sortable) */}
              {visibleColumns.work_model && (
                <div
                  onClick={() => handleToggleSort("work_model")}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
                >
                  <span>Tryb pracy</span>
                  {renderSortIndicator("work_model")}
                </div>
              )}

              {/* Zarobki (Sortable) */}
              {visibleColumns.salary && (
                <div
                  onClick={() => handleToggleSort("salary")}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
                >
                  <span>Zarobki</span>
                  {renderSortIndicator("salary")}
                </div>
              )}

              {/* Status (Sortable) */}
              {visibleColumns.status && (
                <div
                  onClick={() => handleToggleSort("status")}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-slate-900 dark:hover:text-white group"
                >
                  <span>Status</span>
                  {renderSortIndicator("status")}
                </div>
              )}

              {/* Akcje (kolumna pomocnicza zawsze widoczna po prawej) */}
              <div aria-hidden="true" />
            </div>

            {/* List Content */}
            {isLoading && jobs.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500 dark:text-neutral-400">
                <RefreshCw className="h-6 w-6 animate-spin mx-auto text-blue-600 mb-2" />
                Ładowanie ofert pracy...
              </div>
            ) : filteredAndSortedJobs.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-neutral-200">
                  {isArchive && jobs.length === 0
                    ? "Archiwum jest puste"
                    : "Brak ofert spełniających podane kryteria"}
                </p>
                <p className="text-xs text-slate-400 dark:text-neutral-500 mt-1">
                  {isArchive && jobs.length === 0
                    ? "Zarchiwizowane lub wygasłe oferty pracy pojawią się w tym miejscu."
                    : "Zmień filtry wyszukiwania lub dodaj nowe ogłoszenia za pomocą wtyczki przeglądarki."}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-neutral-800">
                {filteredAndSortedJobs.map((job) => {
                  const salaryText = formatSalary(
                    job.salary_min,
                    job.salary_max,
                    job.salary_currency
                  );
                  const createdDateInfo = formatRelativeCreatedDate(job.created_at);
                  const locationDisplay =
                    job.locations && job.locations.length > 0
                      ? job.locations.join(", ")
                      : job.location_raw || "Brak danych";
                  const isReparsing = reparsingIds.has(job.id);
                  const isSelected = selectedJobIds.has(job.id);
                  const isMenuOpen = activeMenu?.job.id === job.id;

                  return (
                    <div
                      key={job.id}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button, input, label, select, a")) {
                          return;
                        }
                        onSelectJob(job);
                      }}
                      className={cn(
                        "group px-6 py-4 hover:bg-slate-50/80 dark:hover:bg-neutral-800/35 transition-colors cursor-pointer grid grid-cols-1 md:[grid-template-columns:var(--kf-job-list-cols)] gap-3 md:gap-4 items-center",
                        isSelected && "ring-2 ring-brand-600 dark:ring-brand-500 bg-brand-50/20 dark:bg-neutral-900"
                      )}
                    >
                      {/* Checkbox (Kolumna 1) */}
                      <div className="flex items-center justify-start md:justify-center">
                        <label
                          className="inline-flex items-center gap-2 cursor-pointer select-none p-1.5 -m-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => handleToggleSelectJob(job.id, e)}
                            className="h-4 w-4 rounded-md border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-neutral-700 dark:bg-neutral-950 cursor-pointer"
                            aria-label={`Wybierz ofertę ${job.role_title || ""}`}
                          />
                          <span className="md:hidden text-xs font-medium text-slate-600 dark:text-neutral-400">
                            Zaznacz ofertę
                          </span>
                        </label>
                      </div>

                      {/* Dodano (narrow) - po lewej stronie */}
                      {visibleColumns.created_at && (
                        <div className="flex items-center justify-start md:justify-center md:text-center text-xs text-slate-500 dark:text-neutral-400">
                          {createdDateInfo ? (
                            <span
                              className="cursor-help font-medium text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                              title={`Dodano: ${createdDateInfo.fullDate}`}
                            >
                              <span className="md:hidden text-slate-400 dark:text-neutral-500 mr-1.5 font-normal">
                                Dodano:
                              </span>
                              {createdDateInfo.text}
                            </span>
                          ) : (
                            <span className="italic text-slate-400 dark:text-neutral-500">—</span>
                          )}
                        </div>
                      )}

                      {/* Stanowisko (always visible) */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-[0.8rem] text-slate-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors break-words">
                            {job.role_title || "Nieokreślone stanowisko"}
                          </span>

                          {(() => {
                            const lang = job.language === "en" ? "en" : "pl";
                            return (
                              <span
                                className={cn(
                                  "shrink-0 text-[10px] py-0.5 px-2 rounded-full font-bold uppercase tracking-wider",
                                  LANGUAGE_BADGE_STYLES[lang]
                                )}
                                title={`Język oferty: ${LANGUAGE_LABELS[lang]}`}
                              >
                                {LANGUAGE_SHORT_LABELS[lang]}
                              </span>
                            );
                          })()}
                        </div>

                        {/* Tags */}
                        {job.tags && job.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {job.tags.map((t) => (
                              <span
                                key={t}
                                className="inline-flex items-center text-[10px] px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300 font-mono border border-transparent hover:border-brand-300 dark:hover:border-brand-700 transition-colors"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Mobile-only match score view */}
                        {visibleColumns.match_score && job.match_report && (
                          <div className="md:hidden flex items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-neutral-400 font-medium">
                            <span className="text-slate-500 dark:text-neutral-400">Dopasowanie:</span>
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border",
                                getMatchScoreBadgeClasses(job.match_report.overall_score)
                              )}
                            >
                              <Target className="h-3 w-3 shrink-0" />
                              {job.match_report.overall_score}%
                            </span>
                          </div>
                        )}

                        {/* Mobile-only rating view */}
                        {visibleColumns.rating && (
                          <div className="md:hidden flex items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-neutral-400 font-medium">
                            <span className="text-slate-500 dark:text-neutral-400">Ranga:</span>
                            <RatingStars
                              rating={job.rating || 1}
                              size="xs"
                            />
                          </div>
                        )}

                        {/* Mobile-only company view */}
                        {visibleColumns.company && (
                          <div className="md:hidden flex items-start gap-1.5 mt-1 text-xs text-slate-500 dark:text-neutral-400 font-medium">
                            <Building className="h-3.5 w-3.5 text-brand-500 shrink-0 mt-0.5" />
                            <span className="break-words">{job.company_name || "Nieznana firma"}</span>
                          </div>
                        )}

                        {/* Mobile-only location view */}
                        {visibleColumns.location && (
                          <div className="md:hidden flex items-start gap-1.5 mt-1 text-xs text-slate-500 dark:text-neutral-400 font-medium">
                            <MapPin className="h-3.5 w-3.5 text-brand-500 shrink-0 mt-0.5" />
                            <span className="break-words">{locationDisplay}</span>
                          </div>
                        )}
                      </div>

                      {/* Dopasowanie */}
                      {visibleColumns.match_score && (
                        <div className="hidden md:flex items-center">
                          {job.match_report ? (
                            (() => {
                              const dateStr = formatMatchDate(job.match_report.generated_at);
                              const tooltipText = dateStr
                                ? `Dopasowanie kandydata: ${job.match_report.overall_score}% (baza wiedzy z dnia ${dateStr})`
                                : `Dopasowanie kandydata: ${job.match_report.overall_score}%`;
                              return (
                                <span
                                  title={tooltipText}
                                  className={cn(
                                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border",
                                    getMatchScoreBadgeClasses(job.match_report.overall_score)
                                  )}
                                >
                                  <Target className="h-3 w-3 shrink-0" />
                                  {job.match_report.overall_score}%
                                </span>
                              );
                            })()
                          ) : (
                            <span
                              className="text-xs text-slate-400 dark:text-neutral-600"
                              title="Brak obliczonego dopasowania"
                            >
                              —
                            </span>
                          )}
                        </div>
                      )}

                      {/* Ranga */}
                      {visibleColumns.rating && (
                        <div className="hidden md:flex items-center">
                          <RatingStars
                            rating={job.rating || 1}
                            size="xs"
                          />
                        </div>
                      )}

                      {/* Firma */}
                      {visibleColumns.company && (
                        <div className="hidden md:flex items-start gap-1.5 text-xs text-slate-600 dark:text-neutral-400 font-medium min-w-0">
                          <Building className="h-3.5 w-3.5 text-brand-500 shrink-0 mt-0.5" />
                          <span className="break-words" title={job.company_name || undefined}>
                            {job.company_name || "Nieznana firma"}
                          </span>
                        </div>
                      )}

                      {/* Lokalizacja firmy */}
                      {visibleColumns.location && (
                        <div className="hidden md:flex items-start gap-1.5 text-xs text-slate-600 dark:text-neutral-400 font-medium min-w-0">
                          <MapPin className="h-3.5 w-3.5 text-brand-500 shrink-0 mt-0.5" />
                          <span
                            className="break-words line-clamp-2"
                            title={locationDisplay !== "Brak danych" ? locationDisplay : undefined}
                          >
                            {locationDisplay}
                          </span>
                        </div>
                      )}

                      {/* Tryb pracy */}
                      {visibleColumns.work_model && (
                        <div className="flex items-center">
                          {job.work_model ? (
                            (() => {
                              const hasDetails = hasMeaningfulWorkModelDetails(
                                job.work_model,
                                job.work_model_details
                              );
                              if (!hasDetails) {
                                return (
                                  <Badge variant="outline" className="text-xs">
                                    <span>{WORK_MODEL_LABELS[job.work_model] || job.work_model}</span>
                                  </Badge>
                                );
                              }
                              return (
                                <Badge
                                  variant="outline"
                                  className="text-xs cursor-help"
                                  onMouseEnter={(e) =>
                                    setWorkModelTooltip({
                                      text: job.work_model_details!,
                                      rect: e.currentTarget.getBoundingClientRect(),
                                    })
                                  }
                                  onMouseLeave={() => setWorkModelTooltip(null)}
                                >
                                  <span>{WORK_MODEL_LABELS[job.work_model] || job.work_model}</span>
                                  <HelpCircle className="h-3 w-3 inline-block shrink-0 text-slate-400 hover:text-slate-600 dark:hover:text-neutral-200 transition-colors" />
                                </Badge>
                              );
                            })()
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-neutral-500 italic">Brak danych</span>
                          )}
                        </div>
                      )}

                      {/* Zarobki */}
                      {visibleColumns.salary && (
                        <div className="flex items-center">
                          {salaryText ? (
                            (() => {
                              const isNonMonthly = job.salary_period && job.salary_period !== "month";
                              const periodLabel = getSalaryPeriodLabel(job.salary_period);
                              if (!isNonMonthly) {
                                return (
                                  <span className="font-bold text-xs text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50 px-3 py-1 rounded-full border border-emerald-200/60 dark:border-emerald-800/60 inline-flex items-center gap-1.5">
                                    {salaryText}
                                  </span>
                                );
                              }
                              return (
                                <span
                                  className="font-bold text-xs text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50 px-3 py-1 rounded-full border border-emerald-200/60 dark:border-emerald-800/60 inline-flex items-center gap-1.5 cursor-help"
                                  onMouseEnter={(e) =>
                                    setSalaryTooltip({
                                      text: periodLabel,
                                      rect: e.currentTarget.getBoundingClientRect(),
                                    })
                                  }
                                  onMouseLeave={() => setSalaryTooltip(null)}
                                >
                                  <span>{salaryText}</span>
                                  <HelpCircle className="h-3 w-3 inline-block shrink-0 text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-200 transition-colors" />
                                </span>
                              );
                            })()
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-neutral-500 italic">Brak danych</span>
                          )}
                        </div>
                      )}

                      {/* Ujednolicony Status */}
                      {visibleColumns.status && (
                        <div className="flex items-center">
                          {(() => {
                            const statusInfo = getUnifiedJobStatus(
                              job,
                              isReparsing,
                              jobRealtimeHints?.[job.id]?.message
                            );
                            return (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border-2 shadow-none",
                                  statusInfo.badgeClass
                                )}
                                title={statusInfo.detailText}
                              >
                                {statusInfo.iconType === "clock" && <Clock className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "send" && <Send className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "users" && <Users className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "award" && <Award className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "x-circle" && <XCircle className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "archive" && <Archive className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "inbox" && <Inbox className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "alert" && <AlertTriangle className="h-3 w-3 shrink-0" />}
                                {statusInfo.iconType === "refresh" && <RefreshCw className="h-3 w-3 animate-spin shrink-0" />}
                                <span>{statusInfo.label}</span>
                              </span>
                            );
                          })()}
                        </div>
                      )}

                      {/* Actions Menu Trigger & Quick Actions (always visible on the right) */}
                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        {isArchive && (
                          (() => {
                            const isExpired = isDeadlineExpiredWithoutApplication(job);
                            if (isExpired) {
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectJob(job);
                                  }}
                                  title="Termin zgłoszeń minął. Otwórz szczegóły oferty i wybierz status 'Zaaplikowano' lub dalszy, aby ją przywrócić."
                                  className="p-1.5 rounded-xl text-slate-300 dark:text-neutral-600 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-help"
                                >
                                  <ArchiveRestore className="h-4 w-4" />
                                </button>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRestoreJob(job);
                                }}
                                title="Przywróć ofertę do gotowych do aplikacji"
                                className="p-1.5 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
                              >
                                <ArchiveRestore className="h-4 w-4" />
                              </button>
                            );
                          })()
                        )}

                        <button
                          type="button"
                          data-menu-trigger={job.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (activeMenu?.job.id === job.id) {
                              setActiveMenu(null);
                            } else {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setActiveMenu({ job, rect });
                            }
                          }}
                          className={cn(
                            "p-1.5 rounded-xl transition-colors cursor-pointer",
                            isMenuOpen
                              ? "text-brand-600 bg-brand-50 dark:text-brand-400 dark:bg-neutral-800"
                              : "text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-neutral-500 dark:hover:text-neutral-300 dark:hover:bg-neutral-800"
                          )}
                          title="Opcje oferty"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer info banner */}
        <div className="bg-slate-50/80 border-t border-slate-200/80 px-6 py-3 flex items-center justify-between text-xs text-slate-500 rounded-b-2xl dark:bg-neutral-800/80 dark:border-neutral-800 dark:text-neutral-400">
          <span>
            Wyświetlono {filteredAndSortedJobs.length} z {jobs.length} ofert
          </span>
          <span className="hidden sm:inline">
            Kliknij nagłówek kolumny, aby zmienić porządek sortowania
          </span>
        </div>
      </div>

      {/* Context Menu Portal (Rendered to document.body outside scroll container) */}
      {activeMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              right: `${Math.max(8, window.innerWidth - activeMenu.rect.right)}px`,
              ...(window.innerHeight - activeMenu.rect.bottom < 280
                ? { bottom: `${window.innerHeight - activeMenu.rect.top + 4}px` }
                : { top: `${activeMenu.rect.bottom + 4}px` }),
              zIndex: 9999,
            }}
            className="w-52 rounded-2xl border border-slate-200/80 bg-white py-2 shadow-xl dark:border-transparent dark:bg-neutral-900 animate-in fade-in zoom-in-95 duration-100"
            onClick={(e) => e.stopPropagation()}
          >
            {isArchive ? (
              <>
                {(() => {
                  const isExpired = isDeadlineExpiredWithoutApplication(activeMenu.job);
                  if (isExpired) {
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const currentJob = activeMenu.job;
                          setActiveMenu(null);
                          onSelectJob(currentJob);
                        }}
                        title="Termin zgłoszeń minął. Otwórz szczegóły oferty i wybierz status 'Zaaplikowano' lub dalszy, aby ją przywrócić."
                        className="w-full px-4 py-2 text-left text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer font-medium"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                        Przywróć (wymaga szczegółów)
                      </button>
                    );
                  }
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const currentJob = activeMenu.job;
                        setActiveMenu(null);
                        handleRestoreJob(currentJob);
                      }}
                      className="w-full px-4 py-2 text-left text-xs text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-neutral-800 flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      Przywróć do aktualnych
                    </button>
                  );
                })()}

                <button
                  type="button"
                  onClick={() => {
                    const currentJob = activeMenu.job;
                    setActiveMenu(null);
                    onSelectJob(currentJob);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                >
                  Szczegóły oferty
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const currentJob = activeMenu.job;
                    setActiveMenu(null);
                    onSelectJob(currentJob);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                >
                  Szczegóły oferty
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const currentJob = activeMenu.job;
                    setActiveMenu(null);
                    onGenerateCV(currentJob);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                  Generuj CV
                </button>

                {activeMenu.job.status === "applied" && (
                  <button
                    type="button"
                    onClick={() => {
                      const currentJob = activeMenu.job;
                      setActiveMenu(null);
                      setFollowUpJob(currentJob);
                    }}
                    className="w-full px-4 py-2 text-left text-xs text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-neutral-800 flex items-center gap-2 font-medium cursor-pointer"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Generuj follow-up
                  </button>
                )}

                {(activeMenu.job.status === "inbox" || activeMenu.job.status === "failed_parsing") &&
                  !reparsingIds.has(activeMenu.job.id) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const currentJob = activeMenu.job;
                        setActiveMenu(null);
                        handleReparse(currentJob, "ai");
                      }}
                      className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                      Parsuj przez AI
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const currentJob = activeMenu.job;
                        setActiveMenu(null);
                        handleReparse(currentJob, "traditional");
                      }}
                      className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                    >
                      <Cpu className="h-3.5 w-3.5 text-slate-600 dark:text-neutral-400" />
                      Auto-parsuj tradycyjne
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const currentJob = activeMenu.job;
                    setActiveMenu(null);
                    handleArchiveJob(currentJob);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-stone-600 dark:text-neutral-300 hover:bg-stone-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                >
                  <Archive className="h-3.5 w-3.5" />
                  Zarchiwizuj ofertę
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const currentJob = activeMenu.job;
                    setActiveMenu(null);
                    handleRejectJob(currentJob);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer font-medium"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Odrzuć ofertę
                </button>
              </>
            )}

            {isExternalHttpUrl(activeMenu.job.source_url) && (
              <a
                href={normalizeJobOfferUrl(activeMenu.job.source_url)}
                target="_blank"
                rel="noreferrer"
                className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                onClick={() => setActiveMenu(null)}
              >
                <ExternalLink className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500" />
                Otwórz ogłoszenie
              </a>
            )}

            <div className="my-1.5 border-t border-slate-100 dark:border-neutral-800" />

            <button
              type="button"
              onClick={(e) => {
                const anchorRect = toAnchorRect(e.currentTarget);
                void handleDelete(activeMenu.job, anchorRect);
              }}
              className={cn(
                "w-full px-4 py-2 text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer font-medium",
                confirmingDeleteJobId === activeMenu.job.id &&
                  "bg-rose-50 dark:bg-rose-950/40"
              )}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isArchive ? "Usuń trwale" : "Usuń ofertę"}
            </button>
          </div>,
          document.body
        )}

      {/* Work Model Details Tooltip Portal */}
      {workModelTooltip &&
        createPortal(
          (() => {
            const rect = workModelTooltip.rect;
            const tooltipWidth = 260;
            const badgeCenter = rect.left + rect.width / 2;
            let left = badgeCenter - tooltipWidth / 2;
            if (left < 12) left = 12;
            if (left + tooltipWidth > window.innerWidth - 12) {
              left = Math.max(12, window.innerWidth - tooltipWidth - 12);
            }

            const fitsAbove = rect.top >= 90;

            return (
              <div
                style={{
                  position: "fixed",
                  left: `${left}px`,
                  width: `${tooltipWidth}px`,
                  zIndex: 9999,
                  ...(fitsAbove
                    ? { bottom: `${window.innerHeight - rect.top + 6}px` }
                    : { top: `${rect.bottom + 6}px` }),
                }}
                className="pointer-events-none rounded-2xl border border-slate-200/80 bg-white p-3 text-xs shadow-xl dark:border-transparent dark:bg-neutral-900 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-neutral-200 mb-1">
                  <HelpCircle className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                  <span>Szczegóły trybu pracy</span>
                </div>
                <p className="text-slate-600 dark:text-neutral-300 leading-relaxed break-words whitespace-pre-wrap">
                  {workModelTooltip.text}
                </p>
              </div>
            );
          })(),
          document.body
        )}

      {/* Salary Period Tooltip Portal */}
      {salaryTooltip &&
        createPortal(
          (() => {
            const rect = salaryTooltip.rect;
            const tooltipWidth = 260;
            const badgeCenter = rect.left + rect.width / 2;
            let left = badgeCenter - tooltipWidth / 2;
            if (left < 12) left = 12;
            if (left + tooltipWidth > window.innerWidth - 12) {
              left = Math.max(12, window.innerWidth - tooltipWidth - 12);
            }

            const fitsAbove = rect.top >= 90;

            return (
              <div
                style={{
                  position: "fixed",
                  left: `${left}px`,
                  width: `${tooltipWidth}px`,
                  zIndex: 9999,
                  ...(fitsAbove
                    ? { bottom: `${window.innerHeight - rect.top + 6}px` }
                    : { top: `${rect.bottom + 6}px` }),
                }}
                className="pointer-events-none rounded-2xl border border-slate-200/80 bg-white p-3 text-xs shadow-xl dark:border-transparent dark:bg-neutral-900 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-neutral-200 mb-1">
                  <HelpCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Okres wynagrodzenia</span>
                </div>
                <p className="text-slate-600 dark:text-neutral-300 leading-relaxed break-words whitespace-pre-wrap">
                  {salaryTooltip.text}
                </p>
              </div>
            );
          })(),
          document.body
        )}

      {/* Follow-up Generator Modal */}
      {followUpJob && (
        <FollowUpModal
          job={followUpJob}
          isOpen={!!followUpJob}
          onClose={() => setFollowUpJob(null)}
        />
      )}

      {/* Manual Job Creation Modal */}
      {!isArchive && (
        <AddManualJobModal
          isOpen={isAddManualModalOpen}
          onClose={() => setIsAddManualModalOpen(false)}
          onCreated={(created) =>
            setJobs((prev) => [
              created,
              ...prev.filter((j) => j.id !== created.id),
            ])
          }
        />
      )}
    </div>
  );
};
