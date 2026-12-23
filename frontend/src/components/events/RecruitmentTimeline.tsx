import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Clock,
  MapPin,
  User,
  Plus,
  Trash2,
  Edit2,
  CheckCircle2,
  Circle,
  Link2,
  FileText,
  Send,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { api } from "../../lib/api";
import type {
  EventType,
  JobOfferRead,
  JobOfferSummaryRead,
  RecruitmentEventCreate,
  RecruitmentEventRead,
  RecruitmentEventUpdate,
} from "../../types";
import { EVENT_TYPE_LABELS } from "../../lib/constants";
import { formatDateTime, toSafeExternalUrl } from "../../lib/formatters";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import {
  toAnchorRect,
  useConfirm,
  useToast,
  type AnchorRect,
} from "../ui/FeedbackProvider";
import { Input } from "../ui/Input";
import { Textarea } from "../ui/Textarea";
import { Select } from "../ui/Select";
import { Modal } from "../ui/Modal";
import { StatusTransitionModal } from "../modals/StatusTransitionModal";

interface RecruitmentTimelineProps {
  jobOfferId: string;
  job?: JobOfferSummaryRead | JobOfferRead | null;
  onEventsCountChange?: (count: number) => void;
  onJobUpdated?: (updatedJob: JobOfferRead) => void;
  refreshTrigger?: number;
}

type TimelineItem =
  | { kind: "application"; scheduled_at: string }
  | { kind: "event"; scheduled_at: string; event: RecruitmentEventRead };

export const RecruitmentTimeline: React.FC<RecruitmentTimelineProps> = ({
  jobOfferId,
  job,
  onEventsCountChange,
  onJobUpdated,
  refreshTrigger,
}) => {
  const [events, setEvents] = useState<RecruitmentEventRead[]>([]);
  const confirm = useConfirm();
  const toast = useToast();
  const [currentJob, setCurrentJob] = useState<
    JobOfferSummaryRead | JobOfferRead | null
  >(job || null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<RecruitmentEventRead | null>(null);
  const [isApplicationModalOpen, setIsApplicationModalOpen] = useState(false);

  const [formData, setFormData] = useState<{
    event_type: EventType;
    title: string;
    scheduled_at: string;
    location_or_link: string;
    interviewers: string;
    notes: string;
    is_completed: boolean;
  }>({
    event_type: "interview",
    title: "",
    scheduled_at: "",
    location_or_link: "",
    interviewers: "",
    notes: "",
    is_completed: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (job) {
      setCurrentJob(job);
    } else if (jobOfferId) {
      api.jobs.get(jobOfferId).then(setCurrentJob).catch(() => {});
    }
  }, [job, jobOfferId]);

  const prevJobOfferIdRef = useRef<string | null>(null);

  const fetchEvents = async (silent: boolean = false) => {
    try {
      if (!silent) {
        setIsLoading(true);
      }
      setError(null);
      const data = await api.events.list({ job_offer_id: jobOfferId });
      setEvents(data);
      if (onEventsCountChange) onEventsCountChange(data.length);
    } catch (err) {
      console.error("Failed to fetch recruitment events:", err);
      setError("Nie udało się pobrać etapów rekrutacji.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (jobOfferId) {
      const isSameJob = prevJobOfferIdRef.current === jobOfferId;
      prevJobOfferIdRef.current = jobOfferId;
      fetchEvents(isSameJob && events.length > 0);
    }
  }, [jobOfferId, refreshTrigger]);

  const timelineItems = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = events.map((ev) => ({
      kind: "event",
      scheduled_at: ev.scheduled_at,
      event: ev,
    }));
    if (currentJob?.applied_at) {
      items.push({
        kind: "application",
        scheduled_at: currentJob.applied_at,
      });
    }
    return items.sort(
      (a, b) =>
        new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
    );
  }, [events, currentJob?.applied_at]);

  const openAddModal = () => {
    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + 1);
    nextDate.setHours(10, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    const defaultDateStr = `${nextDate.getFullYear()}-${pad(
      nextDate.getMonth() + 1
    )}-${pad(nextDate.getDate())}T${pad(nextDate.getHours())}:${pad(
      nextDate.getMinutes()
    )}`;

    setEditingEvent(null);
    setFormData({
      event_type: "interview",
      title: "Rozmowa rekrutacyjna",
      scheduled_at: defaultDateStr,
      location_or_link: "",
      interviewers: "",
      notes: "",
      is_completed: false,
    });
    setIsModalOpen(true);
  };

  const openEditModal = (ev: RecruitmentEventRead) => {
    setEditingEvent(ev);
    const dateObj = new Date(ev.scheduled_at);
    const pad = (n: number) => String(n).padStart(2, "0");
    const dateStr = !isNaN(dateObj.getTime())
      ? `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(
          dateObj.getDate()
        )}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`
      : "";

    setFormData({
      event_type: ev.event_type,
      title: ev.title,
      scheduled_at: dateStr,
      location_or_link: ev.location_or_link || "",
      interviewers: ev.interviewers || "",
      notes: ev.notes || "",
      is_completed: ev.is_completed,
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title || !formData.scheduled_at) {
      toast.warning("Proszę podać tytuł etapu oraz datę i godzinę spotkania.");
      return;
    }

    try {
      setIsSubmitting(true);
      const isoScheduledAt = new Date(formData.scheduled_at).toISOString();

      if (editingEvent) {
        const updatePayload: RecruitmentEventUpdate = {
          event_type: formData.event_type,
          title: formData.title,
          scheduled_at: isoScheduledAt,
          location_or_link: formData.location_or_link || null,
          interviewers: formData.interviewers || null,
          notes: formData.notes || null,
          is_completed: formData.is_completed,
        };
        await api.events.update(editingEvent.id, updatePayload);
      } else {
        const createPayload: RecruitmentEventCreate = {
          job_offer_id: jobOfferId,
          event_type: formData.event_type,
          title: formData.title,
          scheduled_at: isoScheduledAt,
          location_or_link: formData.location_or_link || null,
          interviewers: formData.interviewers || null,
          notes: formData.notes || null,
          is_completed: formData.is_completed,
        };
        await api.events.create(createPayload);
      }

      setIsModalOpen(false);
      await fetchEvents();
    } catch {
      toast.error("Błąd podczas zapisywania etapu rekrutacji.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (
    ev: RecruitmentEventRead,
    anchorRect?: AnchorRect | null
  ) => {
    void confirm({
      title: "Usunąć etap rekrutacji?",
      description: `Etap „${ev.title}” zostanie usunięty z osi czasu rekrutacji.`,
      confirmLabel: "Usuń etap",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect,
      onConfirm: async () => {
        try {
          await api.events.delete(ev.id);
          await fetchEvents();
        } catch {
          toast.error("Nie udało się usunąć wydarzenia.");
        }
      },
    });
  };

  const handleToggleComplete = async (ev: RecruitmentEventRead) => {
    try {
      await api.events.update(ev.id, { is_completed: !ev.is_completed });
      await fetchEvents(true);
    } catch {
      toast.error("Błąd podczas aktualizacji statusu etapu.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Oś czasu rekrutacji ({timelineItems.length})
          </h4>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Śledź zaplanowane etapy, rozmowy i terminy dla tej oferty
          </p>
        </div>
        <Button size="sm" variant="primary" onClick={openAddModal} className="rounded-xl">
          <Plus className="h-4 w-4 mr-1.5" />
          Dodaj etap
        </Button>
      </div>

      {isLoading ? (
        <div className="py-6 text-center text-xs text-slate-400 dark:text-neutral-500">
          Ładowanie etapów...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 dark:border-rose-900/60 dark:bg-rose-950/20 p-5 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-rose-500 dark:text-rose-400 mb-2" />
          <p className="text-sm font-semibold text-rose-800 dark:text-rose-300">
            {error}
          </p>
          <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 mb-3">
            Wystąpił problem podczas pobierania etapów rekrutacji z serwera.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => fetchEvents()}
            className="rounded-xl border-rose-300 hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Spróbuj ponownie
          </Button>
        </div>
      ) : timelineItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200/90 dark:border-neutral-800 p-6 text-center bg-slate-50/40 dark:bg-neutral-900/40">
          <Calendar className="mx-auto h-8 w-8 text-slate-300 dark:text-neutral-600 mb-2" />
          <p className="text-sm font-semibold text-slate-700 dark:text-neutral-300">
            Brak zaplanowanych etapów rekrutacji
          </p>
          <p className="text-xs text-slate-400 dark:text-neutral-500 mt-1 mb-3">
            Dodaj rozmowę, termin zadania rekrutacyjnego lub inne zdarzenie
          </p>
          <Button size="sm" variant="outline" onClick={openAddModal} className="rounded-xl">
            <Plus className="h-3.5 w-3.5 mr-1" />
            Dodaj pierwszy etap
          </Button>
        </div>
      ) : (
        <div className="relative border-l-2 border-brand-200 dark:border-neutral-800 ml-4 space-y-6 py-2">
          {timelineItems.map((item) => {
            if (item.kind === "application") {
              return (
                <div key="virtual-application-submitted" className="relative pl-6 group">
                  <div
                    className="absolute -left-2.5 top-0.5 rounded-full bg-white dark:bg-neutral-900 cursor-default"
                    title="Aplikacja wysłana"
                  >
                    <div className="h-5 w-5 rounded-full bg-brand-50 dark:bg-neutral-900 flex items-center justify-center border-2 border-brand-500">
                      <Send className="h-2.5 w-2.5 text-brand-600 dark:text-brand-400" />
                    </div>
                  </div>

                  <div className="rounded-2xl border-2 border-brand-200 bg-brand-50/30 dark:border-brand-900/60 dark:bg-neutral-900 hover:border-brand-300 p-4 shadow-none transition-colors">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h5 className="font-semibold text-sm text-slate-900 dark:text-white">
                            Wysłano aplikację
                          </h5>
                          <Badge variant="default">Aplikacja</Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-500 dark:text-neutral-400">
                          <span className="flex items-center gap-1 font-semibold text-brand-600 dark:text-brand-400">
                            <Clock className="h-3.5 w-3.5" />
                            {formatDateTime(item.scheduled_at)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setIsApplicationModalOpen(true)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          title="Edytuj datę aplikacji i załączniki"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            const ev = item.event;
            return (
              <div key={ev.id} className="relative pl-6 group">
                {/* Dot */}
                <button
                  type="button"
                  onClick={() => handleToggleComplete(ev)}
                  className="absolute -left-2.5 top-0.5 rounded-full bg-white dark:bg-neutral-900 transition-transform hover:scale-110"
                  title={
                    ev.is_completed
                      ? "Oznacz jako nieukończone"
                      : "Oznacz jako ukończone"
                  }
                >
                  {ev.is_completed ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  ) : (
                    <Circle className="h-5 w-5 text-slate-400 dark:text-neutral-500 hover:text-brand-500" />
                  )}
                </button>

                <div className="rounded-2xl border border-slate-200/80 bg-white hover:border-slate-300 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700 p-4 shadow-none transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h5
                          className={`font-semibold text-sm text-slate-900 dark:text-white ${
                            ev.is_completed
                              ? "line-through text-slate-400 dark:text-neutral-600"
                              : ""
                          }`}
                        >
                          {ev.title}
                        </h5>
                        <Badge variant="info">
                          {EVENT_TYPE_LABELS[ev.event_type] || ev.event_type}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-500 dark:text-neutral-400">
                        <span className="flex items-center gap-1 font-semibold text-brand-600 dark:text-brand-400">
                          <Clock className="h-3.5 w-3.5" />
                          {formatDateTime(ev.scheduled_at)}
                        </span>

                        {ev.location_or_link && (() => {
                          const eventUrl = toSafeExternalUrl(ev.location_or_link);
                          return (
                            <span className="flex items-center gap-1 min-w-0">
                              {eventUrl ? (
                                <a
                                  href={eventUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={eventUrl}
                                  className="flex items-center gap-1 text-brand-600 dark:text-brand-400 hover:underline font-medium min-w-0"
                                >
                                  <Link2 className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate max-w-[260px]">
                                    {ev.location_or_link.trim()}
                                  </span>
                                </a>
                              ) : (
                                <span className="flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5 text-brand-500 shrink-0" />
                                  {ev.location_or_link}
                                </span>
                              )}
                            </span>
                          );
                        })()}

                        {ev.interviewers && (
                          <span className="flex items-center gap-1 text-slate-500 dark:text-neutral-400">
                            <User className="h-3.5 w-3.5" />
                            {ev.interviewers}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(ev)}
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                        title="Edytuj etap"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(ev, toAnchorRect(e.currentTarget))}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-neutral-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/50 rounded-lg cursor-pointer"
                        title="Usuń etap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {ev.notes && (
                    <div className="mt-3 rounded-xl bg-slate-50/80 p-2.5 text-xs text-slate-600 border border-slate-200/80 dark:bg-neutral-950/60 dark:border-transparent dark:text-neutral-300 flex items-start gap-2">
                      <FileText className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 mt-0.5 shrink-0" />
                      <p className="whitespace-pre-line">{ev.notes}</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Application Submission Modal */}
      <StatusTransitionModal
        isOpen={isApplicationModalOpen}
        onClose={() => setIsApplicationModalOpen(false)}
        job={currentJob}
        onSuccess={(updatedJob) => {
          setCurrentJob(updatedJob);
          if (onJobUpdated) onJobUpdated(updatedJob);
        }}
      />

      {/* Add / Edit General Event Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={
          editingEvent ? "Edytuj etap rekrutacji" : "Zaplanuj etap rekrutacji"
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <Select
            label="Typ etapu"
            value={formData.event_type}
            onChange={(e) =>
              setFormData({
                ...formData,
                event_type: e.target.value as EventType,
              })
            }
          >
            <option value="interview">Rozmowa</option>
            <option value="task_deadline">Zadanie / termin</option>
            <option value="other">Inne</option>
          </Select>

          <Input
            label="Tytuł spotkania / etapu"
            value={formData.title}
            onChange={(e) =>
              setFormData({ ...formData, title: e.target.value })
            }
            placeholder="np. Rozmowa techniczna z leadem (live coding)"
            required
          />

          <Input
            label="Data i godzina"
            type="datetime-local"
            value={formData.scheduled_at}
            onChange={(e) =>
              setFormData({ ...formData, scheduled_at: e.target.value })
            }
            required
          />

          <Input
            label="Link do spotkania lub adres"
            value={formData.location_or_link}
            onChange={(e) =>
              setFormData({ ...formData, location_or_link: e.target.value })
            }
            placeholder="np. https://meet.google.com/xyz lub Biuro Warszawa"
          />

          <Input
            label="Osoby rekrutujące"
            value={formData.interviewers}
            onChange={(e) =>
              setFormData({ ...formData, interviewers: e.target.value })
            }
            placeholder="np. Anna Nowak (HR), Piotr Kowalski (Tech Lead)"
          />

          <Textarea
            label="Notatki / Przygotowanie"
            value={formData.notes}
            onChange={(e) =>
              setFormData({ ...formData, notes: e.target.value })
            }
            placeholder="Pytania do zadania, zagadnienia techniczne, przygotowane projekty..."
            rows={3}
          />

          <div className="flex items-center gap-2 pt-2">
            <input
              type="checkbox"
              id="is_completed"
              checked={formData.is_completed}
              onChange={(e) =>
                setFormData({ ...formData, is_completed: e.target.checked })
              }
              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
            />
            <label
              htmlFor="is_completed"
              className="text-sm font-medium text-slate-700 dark:text-neutral-300"
            >
              Oznacz ten etap jako ukończony
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsModalOpen(false)}
              className="rounded-xl"
            >
              Anuluj
            </Button>
            <Button type="submit" variant="primary" isLoading={isSubmitting} className="rounded-xl">
              {editingEvent ? "Zapisz zmiany" : "Zaplanuj etap"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
