import React, { useEffect, useRef, useState } from "react";
import {
  Building2,
  Calendar,
  Clock,
  ExternalLink,
  MapPin,
  CheckCircle2,
  Circle,
  Link2,
  User,
  Plus,
} from "lucide-react";
import { api } from "../../lib/api";
import type { RecruitmentEventRead } from "../../types";
import { EVENT_TYPE_LABELS } from "../../lib/constants";
import { formatDateTime, toSafeExternalUrl } from "../../lib/formatters";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { useToast } from "../ui/FeedbackProvider";

interface UpcomingEventsWidgetProps {
  onSelectJob?: (jobId: string) => void;
  onAddEventClick?: () => void;
  refreshTrigger?: number;
  isActive?: boolean;
}

export const UpcomingEventsWidget: React.FC<UpcomingEventsWidgetProps> = ({
  onSelectJob,
  onAddEventClick,
  refreshTrigger,
  isActive = true,
}) => {
  const [events, setEvents] = useState<RecruitmentEventRead[]>([]);
  const toast = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastFetchedTriggerRef = useRef<number | null>(null);

  const fetchUpcomingEvents = async (silent: boolean = false) => {
    lastFetchedTriggerRef.current = refreshTrigger ?? 0;
    try {
      if (!silent) {
        setIsLoading(true);
      }
      setError(null);
      const data = await api.events.list({
        upcoming_only: true,
        is_completed: false,
        active_jobs_only: true,
        limit: 8,
      });
      setEvents(data);
    } catch {
      setError("Nie udało się pobrać nadchodzących wydarzeń");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isActive) return;
    const currentTrigger = refreshTrigger ?? 0;
    if (
      lastFetchedTriggerRef.current !== null &&
      lastFetchedTriggerRef.current === currentTrigger
    ) {
      return;
    }
    fetchUpcomingEvents(events.length > 0);
  }, [isActive, refreshTrigger]);

  const handleToggleComplete = async (event: RecruitmentEventRead) => {
    try {
      const updated = await api.events.update(event.id, {
        is_completed: !event.is_completed,
      });
      if (updated.is_completed) {
        setEvents((prev) => prev.filter((e) => e.id !== updated.id));
      } else {
        setEvents((prev) =>
          prev.map((e) => (e.id === updated.id ? updated : e))
        );
      }
    } catch {
      toast.error("Błąd podczas aktualizacji statusu etapu.");
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-none dark:border-transparent dark:bg-neutral-900">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
            <Calendar className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white">
              Nadchodzące etapy i rozmowy
            </h3>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Zaplanowane spotkania, testy techniczne i terminy zadań
            </p>
          </div>
        </div>
        {onAddEventClick && (
          <Button
            size="sm"
            variant="outline"
            onClick={onAddEventClick}
            className="text-xs rounded-xl"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Dodaj etap
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="py-6 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
          Ładowanie nadchodzących wydarzeń...
        </div>
      ) : error ? (
        <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 dark:border dark:border-rose-900">
          {error}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200/90 dark:border-neutral-800 py-6 text-center bg-slate-50/40 dark:bg-neutral-900/40">
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Brak zaplanowanych rozmów rekrutacyjnych w najbliższym czasie.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-neutral-800">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="py-3 flex items-start justify-between gap-3 group hover:bg-slate-50/80 dark:hover:bg-neutral-800/35 -mx-2 px-3 rounded-xl transition-colors"
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => handleToggleComplete(ev)}
                  className="mt-0.5 text-slate-400 hover:text-emerald-600 dark:text-neutral-500 dark:hover:text-emerald-400 transition-colors"
                  title={
                    ev.is_completed
                      ? "Oznacz jako nieukończone"
                      : "Oznacz jako ukończone"
                  }
                >
                  {ev.is_completed ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  ) : (
                    <Circle className="h-5 w-5" />
                  )}
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold text-sm text-slate-900 dark:text-white ${
                        ev.is_completed ? "line-through text-slate-400 dark:text-neutral-600" : ""
                      }`}
                    >
                      {ev.title}
                    </span>
                    <Badge variant="info">
                      {EVENT_TYPE_LABELS[ev.event_type] || ev.event_type}
                    </Badge>
                  </div>

                  {(ev.company_name || ev.role_title) && (
                    <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-600 dark:text-neutral-300">
                      <Building2 className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" />
                      <span className="font-medium truncate">
                        {[ev.company_name, ev.role_title].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                  )}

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
              </div>

              {onSelectJob && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onSelectJob(ev.job_offer_id)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-xs rounded-xl"
                >
                  Przejdź do oferty
                  <ExternalLink className="h-3 w-3 ml-1" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
