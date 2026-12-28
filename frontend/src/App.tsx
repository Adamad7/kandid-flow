import React, { useState, useRef, useEffect } from "react";
import {
  LayoutDashboard,
  User,
  FileText,
  Settings,
  Briefcase,
  List,
  BarChart3,
  Archive,
} from "lucide-react";
import type {
  BaseCVPresetRead,
  CVVersionRead,
  CVVersionWithJobRead,
  JobOfferRead,
  JobOfferSummaryRead,
} from "./types";
import { KanbanBoard } from "./components/kanban/KanbanBoard";
import { UpcomingEventsWidget } from "./components/events/UpcomingEventsWidget";
import { JobDetailsModal } from "./components/kanban/JobDetailsModal";
import { CVGeneratorModal } from "./components/cv-generator/CVGeneratorModal";
import { JobCVEditor } from "./components/cv-editor/JobCVEditor";
import { KnowledgeBaseEditor } from "./components/profile/KnowledgeBaseEditor";
import { PresetsManager } from "./components/presets/PresetsManager";
import { PresetCVEditor } from "./components/presets/PresetCVEditor";
import { SettingsView } from "./components/settings/SettingsView";
import { JobListView } from "./components/jobs/JobListView";
import type { JobsViewMode } from "./components/jobs/JobsViewToggle";
import { AnalyticsDashboard } from "./components/analytics/AnalyticsDashboard";
import { ThemeToggle } from "./components/ui/ThemeToggle";
import { useToast } from "./components/ui/FeedbackProvider";
import { api } from "./lib/api";
import {
  useRealtime,
  parseJobStatus,
  type JobRealtimeHint,
} from "./hooks/useRealtime";

type ActiveTab = "jobs" | "archive" | "analytics" | "profile" | "presets" | "settings";

const JOBS_VIEW_STORAGE_KEY = "kandid_jobs_view";

export const App: React.FC = () => {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>("jobs");
  const [jobsViewMode, setJobsViewMode] = useState<JobsViewMode>(() => {
    if (typeof window === "undefined") return "list";
    try {
      const saved = window.localStorage.getItem(JOBS_VIEW_STORAGE_KEY);
      return saved === "kanban" ? "kanban" : "list";
    } catch {
      return "list";
    }
  });

  const handleSwitchJobsView = (mode: JobsViewMode) => {
    setJobsViewMode(mode);
    setActiveTab("jobs");
    try {
      window.localStorage.setItem(JOBS_VIEW_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Selection & Modal States
  const [selectedJob, setSelectedJob] = useState<
    JobOfferRead | JobOfferSummaryRead | null
  >(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  // CV Generator Modal
  const [jobForCVGeneration, setJobForCVGeneration] = useState<
    JobOfferRead | JobOfferSummaryRead | null
  >(null);
  const [isCVGeneratorOpen, setIsCVGeneratorOpen] = useState(false);

  // Active Split-View CV Editor (Job CV or Base Template)
  const [editingCVVersion, setEditingCVVersion] =
    useState<CVVersionRead | null>(null);
  const [editingCVJob, setEditingCVJob] = useState<
    JobOfferRead | JobOfferSummaryRead | null
  >(null);
  const [editingCVBackLabel, setEditingCVBackLabel] =
    useState<string>("Wróć do ofert");
  const [editingPresetSession, setEditingPresetSession] = useState<
    { mode: "create" } | { mode: "edit"; preset: BaseCVPresetRead } | null
  >(null);

  // Refresh trigger counter
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [jobRealtimeHints, setJobRealtimeHints] = useState<
    Record<string, JobRealtimeHint>
  >({});

  // Keep a ref to the selected job and sequence counter for realtime event handlers
  const selectedJobRef = useRef<JobOfferRead | JobOfferSummaryRead | null>(null);
  const selectedJobFetchSeqRef = useRef(0);
  const refreshDebounceTimerRef = useRef<number | null>(null);

  const triggerDebouncedRefresh = () => {
    if (refreshDebounceTimerRef.current !== null) {
      window.clearTimeout(refreshDebounceTimerRef.current);
    }
    refreshDebounceTimerRef.current = window.setTimeout(() => {
      refreshDebounceTimerRef.current = null;
      setRefreshTrigger((prev) => prev + 1);
    }, 250);
  };

  useEffect(() => {
    return () => {
      if (refreshDebounceTimerRef.current !== null) {
        window.clearTimeout(refreshDebounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    selectedJobRef.current = selectedJob;
  }, [selectedJob]);

  // Real-time SSE synchronization
  const { status: realtimeStatus } = useRealtime({
    onEvent: (event) => {
      if (event.event === "ping") return;

      if (
        event.event === "job_created" ||
        event.event === "job_updated" ||
        event.event === "job_deleted"
      ) {
        const jobId = event.payload.job_id;
        const parsedStatus = parseJobStatus(event.payload.status);

        if (jobId) {
          if (
            event.event === "job_deleted" ||
            (parsedStatus && parsedStatus !== "inbox" && parsedStatus !== "parsing")
          ) {
            setJobRealtimeHints((prev) => {
              if (!(jobId in prev)) return prev;
              const next = { ...prev };
              delete next[jobId];
              return next;
            });
          } else if (parsedStatus === "inbox" || parsedStatus === "parsing") {
            setJobRealtimeHints((prev) => ({
              ...prev,
              [jobId]: {
                status: parsedStatus,
                message: event.payload.message ?? null,
                timestamp: event.timestamp,
              },
            }));
          }
        }

        triggerDebouncedRefresh();

        const currentJob = selectedJobRef.current;
        if (currentJob && jobId === currentJob.id) {
          if (event.event === "job_deleted") {
            selectedJobFetchSeqRef.current += 1;
            setIsDetailsOpen(false);
            setSelectedJob(null);
          } else if (event.event === "job_updated") {
            if (parsedStatus) {
              setSelectedJob((prev) =>
                prev && prev.id === currentJob.id
                  ? {
                      ...prev,
                      status: parsedStatus,
                      error_message:
                        parsedStatus === "inbox" || parsedStatus === "parsing"
                          ? null
                          : prev.error_message,
                    }
                  : prev
              );
            }

            const targetJobId = currentJob.id;
            const requestId = ++selectedJobFetchSeqRef.current;
            api.jobs
              .get(targetJobId)
              .then((updated) => {
                if (
                  requestId === selectedJobFetchSeqRef.current &&
                  selectedJobRef.current?.id === targetJobId
                ) {
                  setSelectedJob(updated);
                }
              })
              .catch(() => {
                // Job might have been deleted or unavailable
              });
          }
        }
      }

      if (
        event.event === "jobs_batch_updated" ||
        event.event === "jobs_batch_deleted"
      ) {
        const jobIds = event.payload.job_ids || [];
        const parsedStatus = parseJobStatus(event.payload.status);

        if (jobIds.length > 0) {
          if (
            event.event === "jobs_batch_deleted" ||
            (parsedStatus && parsedStatus !== "inbox" && parsedStatus !== "parsing")
          ) {
            setJobRealtimeHints((prev) => {
              let changed = false;
              const next = { ...prev };
              for (const id of jobIds) {
                if (id in next) {
                  delete next[id];
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
          } else if (parsedStatus === "inbox" || parsedStatus === "parsing") {
            setJobRealtimeHints((prev) => {
              const next = { ...prev };
              for (const id of jobIds) {
                next[id] = {
                  status: parsedStatus,
                  message: event.payload.message ?? null,
                  timestamp: event.timestamp,
                };
              }
              return next;
            });
          }
        }

        triggerDebouncedRefresh();

        const currentJob = selectedJobRef.current;
        if (currentJob && jobIds.includes(currentJob.id)) {
          if (event.event === "jobs_batch_deleted") {
            selectedJobFetchSeqRef.current += 1;
            setIsDetailsOpen(false);
            setSelectedJob(null);
          } else if (event.event === "jobs_batch_updated") {
            if (parsedStatus) {
              setSelectedJob((prev) =>
                prev && prev.id === currentJob.id
                  ? {
                      ...prev,
                      status: parsedStatus,
                      error_message:
                        parsedStatus === "inbox" || parsedStatus === "parsing"
                          ? null
                          : prev.error_message,
                    }
                  : prev
              );
            }

            const targetJobId = currentJob.id;
            const requestId = ++selectedJobFetchSeqRef.current;
            api.jobs
              .get(targetJobId)
              .then((updated) => {
                if (
                  requestId === selectedJobFetchSeqRef.current &&
                  selectedJobRef.current?.id === targetJobId
                ) {
                  setSelectedJob(updated);
                }
              })
              .catch(() => {
                // Job might have been deleted or unavailable
              });
          }
        }
      }
    },
  });

  const handleSelectJob = (job: JobOfferSummaryRead | JobOfferRead) => {
    const requestId = ++selectedJobFetchSeqRef.current;
    setSelectedJob(job);
    setIsDetailsOpen(true);

    if (!("raw_payload" in job)) {
      api.jobs
        .get(job.id)
        .then((fullJob) => {
          if (
            requestId === selectedJobFetchSeqRef.current &&
            selectedJobRef.current?.id === job.id
          ) {
            setSelectedJob(fullJob);
          }
        })
        .catch(() => {
          // Keep summary data if full fetch fails
        });
    }
  };

  const handleSelectJobById = async (jobId: string) => {
    const requestId = ++selectedJobFetchSeqRef.current;
    try {
      const job = await api.jobs.get(jobId);
      if (requestId === selectedJobFetchSeqRef.current) {
        setSelectedJob(job);
        setIsDetailsOpen(true);
      }
    } catch {
      toast.error("Nie udało się pobrać szczegółów oferty.");
    }
  };

  const handleOpenCVGenerator = (job: JobOfferSummaryRead | JobOfferRead) => {
    setJobForCVGeneration(job);
    setIsCVGeneratorOpen(true);
  };

  const handleCVGenerationSuccess = (
    version: CVVersionRead,
    job: JobOfferSummaryRead | JobOfferRead
  ) => {
    setIsCVGeneratorOpen(false);
    setIsDetailsOpen(false);
    if (version.generation_warnings && version.generation_warnings.length > 0) {
      const sectionNames = version.generation_warnings
        .map((w) => w.section_title)
        .join(", ");
      toast.warning(
        `Nie udało się wygenerować przez AI: ${sectionNames}. W zastępstwie użyto danych z bazy wiedzy.`
      );
    }
    // Switch to Split-View CV Editor!
    setEditingCVBackLabel("Wróć do ofert");
    setEditingCVVersion(version);
    setEditingCVJob(job);
  };

  const handleOpenCVVersion = (
    version: CVVersionRead,
    job: JobOfferSummaryRead | JobOfferRead
  ) => {
    setIsDetailsOpen(false);
    setEditingCVBackLabel("Wróć do ofert");
    setEditingCVVersion(version);
    setEditingCVJob(job);
  };

  const handleOpenCVFromHub = async (cv: CVVersionWithJobRead) => {
    try {
      const job = await api.jobs.get(cv.job_offer_id);
      setEditingCVBackLabel("Wróć do Moich CV");
      setEditingCVVersion(cv);
      setEditingCVJob(job);
    } catch {
      toast.error("Nie udało się pobrać powiązanej oferty pracy dla tego CV.");
    }
  };

  const handleJobUpdated = (updatedJob: JobOfferRead) => {
    selectedJobFetchSeqRef.current += 1;
    setSelectedJob((prev) =>
      prev && prev.id === updatedJob.id ? updatedJob : prev
    );
    if (updatedJob.status !== "inbox" && updatedJob.status !== "parsing") {
      setJobRealtimeHints((prev) => {
        if (!(updatedJob.id in prev)) return prev;
        const next = { ...prev };
        delete next[updatedJob.id];
        return next;
      });
    }
    setRefreshTrigger((prev) => prev + 1);
  };

  // If currently in Split-View CV Editor (for a Job Offer):
  if (editingCVVersion && editingCVJob) {
    return (
      <div className="h-screen bg-background dark:bg-neutral-950 flex flex-col transition-colors overflow-hidden">
        <JobCVEditor
          initialVersion={editingCVVersion}
          job={editingCVJob}
          backLabel={editingCVBackLabel}
          onBack={() => {
            setEditingCVVersion(null);
            setEditingCVJob(null);
            setRefreshTrigger((prev) => prev + 1);
          }}
        />
      </div>
    );
  }

  // If currently in Split-View CV Editor (for creating or editing a Base Template):
  if (editingPresetSession) {
    return (
      <div className="h-screen bg-background dark:bg-neutral-950 flex flex-col transition-colors overflow-hidden">
        <PresetCVEditor
          preset={
            editingPresetSession.mode === "edit"
              ? editingPresetSession.preset
              : null
          }
          onBack={() => {
            setEditingPresetSession(null);
            setRefreshTrigger((prev) => prev + 1);
          }}
          onSaved={(saved) => {
            setEditingPresetSession({ mode: "edit", preset: saved });
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-neutral-950 flex flex-col font-sans text-slate-900 dark:text-neutral-100 transition-colors">
      {/* Top Application Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md px-3 lg:px-6 py-3 sm:py-3.5 shadow-none">
        <div className="flex items-center justify-between gap-2 max-w-[1800px] mx-auto">
          {/* Logo & Brand */}
          <div
            className="flex items-center gap-2 sm:gap-2.5 lg:gap-3 shrink-0"
            title="KandidFlow — Automatyzacja rekrutacji IT & Wektorowy generator CV"
          >
            <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-tr from-brand-600 to-brand-400 flex items-center justify-center text-white shadow-none">
              <Briefcase className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="hidden sm:inline min-[820px]:hidden lg:inline text-base lg:text-lg font-black tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  Kandid<span className="text-brand-600 dark:text-brand-400">Flow</span>
                </span>
                <span className="hidden xl:inline-block rounded-full bg-brand-50 dark:bg-brand-950/60 px-2.5 py-0.5 text-[10px] font-bold text-brand-700 dark:text-brand-300 border border-brand-200/70 dark:border-brand-800/70 shrink-0 whitespace-nowrap">
                  v1.1
                </span>

                {/* Real-time SSE Status Badge */}
                {realtimeStatus === "connected" && (
                  <span
                    className="hidden min-[420px]:inline-flex items-center gap-1.5 p-1.5 xl:px-2.5 xl:py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border-2 border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-600 shadow-none whitespace-nowrap shrink-0"
                    title="Połączono ze strumieniem zdarzeń w czasie rzeczywistym"
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="hidden xl:inline">Na żywo</span>
                  </span>
                )}
                {realtimeStatus === "connecting" && (
                  <span
                    className="hidden min-[420px]:inline-flex items-center gap-1.5 p-1.5 xl:px-2.5 xl:py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border-2 border-amber-400 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-600 shadow-none whitespace-nowrap shrink-0"
                    title="Nawiązywanie połączenia na żywo..."
                  >
                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                    <span className="hidden xl:inline">Łączenie...</span>
                  </span>
                )}
                {realtimeStatus === "disconnected" && (
                  <span
                    className="hidden min-[420px]:inline-flex items-center gap-1.5 p-1.5 xl:px-2.5 xl:py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border-2 border-slate-300 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700 shadow-none whitespace-nowrap shrink-0"
                    title="Brak połączenia na żywo (aktywne odpytywanie rezerwowe)"
                  >
                    <span className="h-2 w-2 rounded-full bg-slate-400 dark:bg-neutral-500" />
                    <span className="hidden xl:inline">Offline</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 font-medium hidden xl:block whitespace-nowrap">
                Automatyzacja rekrutacji IT & Wektorowy generator CV
              </p>
            </div>
          </div>

          {/* Right Header: Navigation Tabs + Theme Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-4 shrink-0">
            <nav className="flex items-center gap-0.5 lg:gap-1.5">

              <button
                type="button"
                onClick={() => setActiveTab("jobs")}
                title="Oferty"
                aria-label="Oferty"
                className={`flex items-center gap-1.5 px-1.5 sm:px-2 lg:px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "jobs"
                    ? "bg-brand-600 text-white shadow-none"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                }`}
              >
                {jobsViewMode === "kanban" ? (
                  <LayoutDashboard className="h-4 w-4 shrink-0" />
                ) : (
                  <List className="h-4 w-4 shrink-0" />
                )}
                <span className="hidden min-[820px]:inline">Oferty</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("presets")}
                title="Moje CV"
                aria-label="Moje CV"
                className={`flex items-center gap-1.5 px-1.5 sm:px-2 lg:px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "presets"
                    ? "bg-brand-600 text-white shadow-none"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                }`}
              >
                <FileText className="h-4 w-4 shrink-0" />
                <span className="hidden min-[820px]:inline">Moje CV</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("profile")}
                title="Baza wiedzy"
                aria-label="Baza wiedzy"
                className={`flex items-center gap-1.5 px-1.5 sm:px-2 lg:px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "profile"
                    ? "bg-brand-600 text-white shadow-none"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                }`}
              >
                <User className="h-4 w-4 shrink-0" />
                <span className="hidden min-[820px]:inline">Baza wiedzy</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("analytics")}
                title="Statystyki"
                aria-label="Statystyki"
                className={`flex items-center gap-1.5 px-1.5 sm:px-2 lg:px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "analytics"
                    ? "bg-brand-600 text-white shadow-none"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                }`}
              >
                <BarChart3 className="h-4 w-4 shrink-0" />
                <span className="hidden min-[820px]:inline">Statystyki</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("archive")}
                title="Archiwum"
                aria-label="Archiwum"
                className={`flex items-center gap-1.5 px-1.5 sm:px-2 lg:px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "archive"
                    ? "bg-brand-600 text-white shadow-none"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                }`}
              >
                <Archive className="h-4 w-4 shrink-0" />
                <span className="hidden min-[820px]:inline">Archiwum</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                title="Ustawienia"
                aria-label="Ustawienia"
                className={`flex items-center gap-1.5 px-1.5 sm:px-2 lg:px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === "settings"
                    ? "bg-brand-600 text-white shadow-none"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                }`}
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span className="hidden min-[820px]:inline">Ustawienia</span>
              </button>
            </nav>

            {/* Dark Mode Toggle on the right side */}
            <div className="pl-2 border-l border-slate-200/80 dark:border-neutral-800 flex items-center shrink-0">
              <ThemeToggle />
            </div>
          </div>
        </div>
      </header>

      {/* Main App Container */}
      <main className="flex-1 max-w-[1800px] mx-auto w-full px-4 sm:px-6 py-6">
        {/* Upcoming Interviews / Recruitment Events Widget (shared across List and Kanban modes) */}
        <div className={activeTab === "jobs" ? "mb-6" : "hidden"}>
          <UpcomingEventsWidget
            onSelectJob={handleSelectJobById}
            refreshTrigger={refreshTrigger}
            isActive={activeTab === "jobs"}
          />
        </div>

        {/* Tab Views */}
        <div className={activeTab === "jobs" && jobsViewMode === "kanban" ? "block" : "hidden"}>
          <KanbanBoard
            onSelectJob={handleSelectJob}
            onGenerateCV={handleOpenCVGenerator}
            refreshTrigger={refreshTrigger}
            isActive={activeTab === "jobs" && jobsViewMode === "kanban"}
            jobRealtimeHints={jobRealtimeHints}
            viewMode={jobsViewMode}
            onSwitchView={handleSwitchJobsView}
          />
        </div>

        <div className={activeTab === "jobs" && jobsViewMode === "list" ? "block" : "hidden"}>
          <JobListView
            isArchive={false}
            isActive={activeTab === "jobs" && jobsViewMode === "list"}
            onSelectJob={handleSelectJob}
            onGenerateCV={handleOpenCVGenerator}
            refreshTrigger={refreshTrigger}
            jobRealtimeHints={jobRealtimeHints}
            viewMode={jobsViewMode}
            onSwitchView={handleSwitchJobsView}
          />
        </div>

        <div className={activeTab === "archive" ? "block" : "hidden"}>
          <JobListView
            isArchive={true}
            isActive={activeTab === "archive"}
            onSelectJob={handleSelectJob}
            onGenerateCV={handleOpenCVGenerator}
            refreshTrigger={refreshTrigger}
            jobRealtimeHints={jobRealtimeHints}
          />
        </div>

        <div className={activeTab === "analytics" ? "block" : "hidden"}>
          <AnalyticsDashboard
            onSelectJob={handleSelectJob}
            isActive={activeTab === "analytics"}
            refreshTrigger={refreshTrigger}
          />
        </div>

        <div className={activeTab === "profile" ? "block" : "hidden"}>
          <KnowledgeBaseEditor />
        </div>

        <div className={activeTab === "presets" ? "block" : "hidden"}>
          <PresetsManager
            onCreatePreset={() => setEditingPresetSession({ mode: "create" })}
            onEditPreset={(preset) =>
              setEditingPresetSession({ mode: "edit", preset })
            }
            onOpenCVVersion={(cv) => {
              void handleOpenCVFromHub(cv);
            }}
            refreshTrigger={refreshTrigger}
          />
        </div>

        <div className={activeTab === "settings" ? "block" : "hidden"}>
          <SettingsView />
        </div>
      </main>

      {/* Job Details Modal */}
      <JobDetailsModal
        job={selectedJob}
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        onGenerateCV={handleOpenCVGenerator}
        onOpenCVVersion={handleOpenCVVersion}
        onJobUpdated={handleJobUpdated}
        realtimeHint={selectedJob ? jobRealtimeHints[selectedJob.id] : undefined}
        refreshTrigger={refreshTrigger}
      />

      {/* CV Generator Modal */}
      <CVGeneratorModal
        job={jobForCVGeneration}
        isOpen={isCVGeneratorOpen}
        onClose={() => setIsCVGeneratorOpen(false)}
        onSuccess={handleCVGenerationSuccess}
      />
    </div>
  );
};

export default App;
