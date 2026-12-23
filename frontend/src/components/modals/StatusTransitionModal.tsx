import React, { useState, useEffect } from "react";
import { Send, FileText, Calendar, CheckCircle, Download, Paperclip } from "lucide-react";
import { api } from "../../lib/api";
import type {
  CVVersionRead,
  JobAttachmentRead,
  JobOfferRead,
  JobOfferSummaryRead,
  JobOfferUpdate,
  JobStatusType,
} from "../../types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { useToast } from "../ui/FeedbackProvider";
import { Input } from "../ui/Input";
import { Textarea } from "../ui/Textarea";

interface StatusTransitionModalProps {
  isOpen: boolean;
  onClose: () => void;
  job: JobOfferSummaryRead | JobOfferRead | null;
  onSuccess: (updatedJob: JobOfferRead) => void;
}

export const StatusTransitionModal: React.FC<StatusTransitionModalProps> = ({
  isOpen,
  onClose,
  job,
  onSuccess,
}) => {
  const [appliedAt, setAppliedAt] = useState<string>("");
  const toast = useToast();
  const [cvOption, setCvOption] = useState<"generated" | "external" | "none">("none");
  const [cvVersions, setCvVersions] = useState<CVVersionRead[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");
  const [externalFile, setExternalFile] = useState<File | null>(null);
  const [notes, setNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [existingAttachments, setExistingAttachments] = useState<JobAttachmentRead[]>([]);

  const formatToLocalInput = (dateStr: string) => {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  };

  useEffect(() => {
    if (!isOpen || !job) return;

    setExternalFile(null);
    setNotes("");

    // Load available generated CV versions
    api.cv
      .listVersions(job.id)
      .then((versions) => {
        setCvVersions(versions);
        if (versions.length > 0 && !job.applied_at) {
          setSelectedVersionId(versions[0].id);
          setCvOption("generated");
        }
      })
      .catch(() => {
        // ignore
      });

    // Load external CV attachments linked to this job offer
    api.attachments
      .list(job.id)
      .then((attachments) => {
        setExistingAttachments(
          attachments.filter((att) => att.category === "cv_external")
        );
      })
      .catch(() => {
        setExistingAttachments([]);
      });

    if (job.applied_at) {
      setAppliedAt(formatToLocalInput(job.applied_at));
      setCvOption("none");
    } else {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const localNow = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
        now.getDate()
      )}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
      setAppliedAt(localNow);
    }
  }, [isOpen, job]);

  if (!job) return null;

  const isEditMode = Boolean(job.applied_at);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appliedAt) {
      toast.warning("Proszę podać datę wysłania aplikacji.");
      return;
    }

    try {
      setIsSubmitting(true);
      const isoAppliedAt = new Date(appliedAt).toISOString();

      // 1. Prepare optional note to append to job.notes
      const noteParts: string[] = [];
      if (notes.trim()) {
        noteParts.push(notes.trim());
      }
      if (cvOption === "generated") {
        const chosen = cvVersions.find((v) => v.id === selectedVersionId);
        noteParts.push(
          `Wysłano wersję CV: v${chosen?.version_number || 1} (${chosen?.language.toUpperCase()})`
        );
      } else if (cvOption === "external" && externalFile) {
        noteParts.push(`Wysłano zewnętrzne CV: ${externalFile.name}`);
      }

      // 2. If external file selected, upload it as a job attachment
      if (cvOption === "external" && externalFile) {
        await api.attachments.upload(
          job.id,
          externalFile,
          "cv_external",
          `Zewnętrzne CV wysłane ${appliedAt}`
        );
      }

      // 3. Single PATCH on job offer (applied_at, status if pre-application, optional appended notes)
      const preApplicationStatuses: JobStatusType[] = [
        "inbox",
        "parsing",
        "failed_parsing",
        "ready",
      ];
      const shouldSetAppliedStatus = preApplicationStatuses.includes(job.status);
      const updatePayload: JobOfferUpdate = shouldSetAppliedStatus
        ? { status: "applied", applied_at: isoAppliedAt }
        : { applied_at: isoAppliedAt };

      if (noteParts.length > 0) {
        const appended = noteParts.join("\n");
        const existingNotes = job.notes?.trim() || "";
        updatePayload.notes = existingNotes
          ? `${existingNotes}\n\n${appended}`
          : appended;
      }

      const updated = await api.jobs.update(job.id, updatePayload);
      onSuccess(updated);
      onClose();
    } catch (err) {
      console.error(err);
      toast.error("Wystąpił błąd podczas zapisywania szczegółów aplikacji.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditMode ? "Szczegóły i edycja aplikacji" : "Rejestracja wysłania aplikacji"}
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="rounded-2xl bg-brand-50/60 border-2 border-brand-200/80 p-4 dark:bg-brand-950/40 dark:border-brand-800 flex items-start gap-3">
          <Send className="h-5 w-5 text-brand-600 dark:text-brand-400 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-700 dark:text-neutral-300">
            <p className="font-semibold text-slate-900 dark:text-neutral-100">
              Stanowisko: {job.role_title || "Nieokreślone"} w {job.company_name || "Nieznana firma"}
            </p>
            <p className="mt-0.5 text-slate-600 dark:text-neutral-400">
              {isEditMode
                ? "Edytuj dokładną datę wysłania, dopisz notatkę lub dodaj dokument CV powiązany z tą ofertą."
                : "Zarejestruj dokładną datę oraz opcjonalnie powiąż dokument CV, który trafił do rekrutera."}
            </p>
          </div>
        </div>

        {/* Date & Time Input */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            Dokładna data i godzina wysłania aplikacji:
          </label>
          <Input
            type="datetime-local"
            value={appliedAt}
            onChange={(e) => setAppliedAt(e.target.value)}
            required
            className="text-xs"
          />
        </div>

        {/* Existing External CV Attachments */}
        {existingAttachments.length > 0 && (
          <div className="rounded-xl border border-slate-200/80 dark:border-transparent p-3.5 bg-slate-50/60 dark:bg-neutral-950 space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 flex items-center gap-1.5">
              <Paperclip className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              Dołączone dokumenty CV do tej oferty:
            </label>
            <div className="space-y-1.5">
              {existingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between text-xs bg-white dark:bg-neutral-900 p-2.5 rounded-xl border border-slate-200/80 dark:border-transparent"
                >
                  <span className="font-medium text-slate-800 dark:text-neutral-200 truncate mr-2">
                    {att.file_name} ({(att.file_size_bytes / 1024).toFixed(1)} KB)
                  </span>
                  <a
                    href={att.download_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-400 hover:underline shrink-0 font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Pobierz
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CV Association Option */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-2 flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            {isEditMode ? "Dodaj lub zmień dokument CV:" : "Które CV zostało wysłane?"}
          </label>

          <div className="space-y-2">
            {cvVersions.length > 0 && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200/80 dark:border-transparent hover:bg-slate-50 dark:hover:bg-neutral-800/35 cursor-pointer transition-colors">
                <input
                  type="radio"
                  name="cvOption"
                  value="generated"
                  checked={cvOption === "generated"}
                  onChange={() => setCvOption("generated")}
                  className="text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs text-slate-800 dark:text-neutral-200 font-medium">
                  Zapisz w notatkach wersję wygenerowaną w KandidFlow
                </span>
              </label>
            )}

            {cvOption === "generated" && cvVersions.length > 0 && (
              <div className="pl-6 pt-1">
                <select
                  value={selectedVersionId}
                  onChange={(e) => setSelectedVersionId(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-200 dark:border-transparent bg-white dark:bg-neutral-950 px-3 py-2 text-slate-800 dark:text-neutral-200 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
                >
                  {cvVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      Wersja v{v.version_number} ({v.language.toUpperCase()})
                      {v.change_summary ? ` — ${v.change_summary}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200/80 dark:border-transparent hover:bg-slate-50 dark:hover:bg-neutral-800/35 cursor-pointer transition-colors">
              <input
                type="radio"
                name="cvOption"
                value="external"
                checked={cvOption === "external"}
                onChange={() => setCvOption("external")}
                className="text-brand-600 focus:ring-brand-500"
              />
              <span className="text-xs text-slate-800 dark:text-neutral-200 font-medium">
                Wgraj nowe zewnętrzne CV (PDF / DOCX przygotowane poza aplikacją)
              </span>
            </label>

            {cvOption === "external" && (
              <div className="pl-6 pt-1">
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      setExternalFile(e.target.files[0]);
                    }
                  }}
                  className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 dark:file:bg-brand-950/60 dark:file:text-brand-300"
                />
                {externalFile && (
                  <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                    <CheckCircle className="h-3 w-3" />
                    Wybrano plik: {externalFile.name} ({(externalFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
            )}

            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200/80 dark:border-transparent hover:bg-slate-50 dark:hover:bg-neutral-800/35 cursor-pointer transition-colors">
              <input
                type="radio"
                name="cvOption"
                value="none"
                checked={cvOption === "none"}
                onChange={() => setCvOption("none")}
                className="text-brand-600 focus:ring-brand-500"
              />
              <span className="text-xs text-slate-800 dark:text-neutral-200 font-medium">
                {isEditMode ? "Nie zmieniaj załączonych dokumentów" : "Nie przypisuj dokumentu CV teraz"}
              </span>
            </label>
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
            {isEditMode
              ? "Dopisz notatkę do oferty (opcjonalnie):"
              : "Notatka do zgłoszenia / aplikacji:"}
          </label>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="np. Wysłano przez formularz na stronie kariery, podano stawkę 22k B2B..."
            rows={3}
            className="text-xs"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100 dark:border-neutral-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting} className="rounded-xl font-semibold shadow-none">
            Anuluj
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting} className="rounded-xl font-semibold shadow-none">
            <Send className="h-3.5 w-3.5 mr-1.5" />
            {isEditMode ? "Zapisz zmiany w aplikacji" : "Zapisz i oznacz jako Zaaplikowano"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
