import React, { useState } from "react";
import { Plus, Sparkles, AlertCircle } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import type {
  JobOfferManualCreate,
  JobOfferRead,
  SalaryPeriodType,
} from "../../types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Textarea } from "../ui/Textarea";
import { Select } from "../ui/Select";
import { RATING_CONFIG, RatingStars } from "../ui/RatingStars";
import { useToast } from "../ui/FeedbackProvider";

interface AddManualJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (createdJob: JobOfferRead) => void;
}

interface FormErrors {
  role_title?: string;
  salary?: string;
  source_url?: string;
  description_text?: string;
  general?: string;
}

const CURRENCY_OPTIONS = [
  { value: "PLN", label: "PLN" },
  { value: "EUR", label: "EUR" },
  { value: "USD", label: "USD" },
  { value: "GBP", label: "GBP" },
];

const PERIOD_OPTIONS: { value: SalaryPeriodType; label: string }[] = [
  { value: "month", label: "Miesięcznie" },
  { value: "day", label: "Dziennie" },
  { value: "hour", label: "Godzinowo" },
];

const HOST_PORT_RE = /^([a-zA-Z0-9.-]+):(\d+)(?:[/?#].*)?$/;
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/;

function normalizeAndValidateOptionalUrl(raw: string): {
  value: string | null;
  error: string | null;
} {
  const clean = raw.trim();
  if (!clean) {
    return { value: null, error: null };
  }
  if (/\s/.test(clean)) {
    return { value: null, error: "Adres URL nie może zawierać spacji." };
  }

  let candidate: string;
  if (clean.includes("://")) {
    const scheme = clean.split("://", 1)[0].toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      return {
        value: null,
        error: "Dozwolone są wyłącznie adresy http:// lub https://.",
      };
    }
    candidate = clean;
  } else {
    const hostPortMatch = HOST_PORT_RE.exec(clean);
    if (
      hostPortMatch &&
      (hostPortMatch[1].includes(".") ||
        hostPortMatch[1].toLowerCase() === "localhost")
    ) {
      candidate = `https://${clean}`;
    } else if (SCHEME_PREFIX_RE.test(clean)) {
      return {
        value: null,
        error: "Dozwolone są wyłącznie adresy http:// lub https://.",
      };
    } else if (!clean.includes(".")) {
      return {
        value: null,
        error: "Podaj poprawny adres URL (np. https://example.com).",
      };
    } else {
      candidate = `https://${clean}`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname
    ) {
      return {
        value: null,
        error: "Podaj poprawny adres URL (http:// lub https://).",
      };
    }
    return { value: parsed.toString(), error: null };
  } catch {
    return {
      value: null,
      error: "Podaj poprawny adres URL (http:// lub https://).",
    };
  }
}

export const AddManualJobModal: React.FC<AddManualJobModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const toast = useToast();

  const [roleTitle, setRoleTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [salaryCurrency, setSalaryCurrency] = useState("PLN");
  const [salaryPeriod, setSalaryPeriod] = useState<SalaryPeriodType>("month");
  const [rating, setRating] = useState(1);
  const [sourceName, setSourceName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [descriptionText, setDescriptionText] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetForm = () => {
    setRoleTitle("");
    setCompanyName("");
    setSalaryMin("");
    setSalaryMax("");
    setSalaryCurrency("PLN");
    setSalaryPeriod("month");
    setRating(1);
    setSourceName("");
    setSourceUrl("");
    setDescriptionText("");
    setNotes("");
    setErrors({});
  };

  const handleClose = () => {
    if (isSubmitting) return;
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: FormErrors = {};
    const trimmedTitle = roleTitle.trim();
    const trimmedDescription = descriptionText.trim();

    if (!trimmedDescription && !trimmedTitle) {
      nextErrors.description_text =
        "Podaj opis oferty lub nazwę stanowiska.";
    }

    let parsedSalaryMin: number | null = null;
    let parsedSalaryMax: number | null = null;

    if (salaryMin.trim() !== "") {
      const val = Number(salaryMin);
      if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
        nextErrors.salary =
          "Minimalne wynagrodzenie musi być nieujemną liczbą całkowitą.";
      } else {
        parsedSalaryMin = val;
      }
    }

    if (salaryMax.trim() !== "") {
      const val = Number(salaryMax);
      if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
        nextErrors.salary =
          "Maksymalne wynagrodzenie musi być nieujemną liczbą całkowitą.";
      } else {
        parsedSalaryMax = val;
      }
    }

    if (
      !nextErrors.salary &&
      parsedSalaryMin !== null &&
      parsedSalaryMax !== null &&
      parsedSalaryMin > parsedSalaryMax
    ) {
      nextErrors.salary =
        "Minimalne wynagrodzenie nie może być większe niż maksymalne.";
    }

    const urlValidation = normalizeAndValidateOptionalUrl(sourceUrl);
    if (urlValidation.error) {
      nextErrors.source_url = urlValidation.error;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const hasSalary = parsedSalaryMin !== null || parsedSalaryMax !== null;
    const payload: JobOfferManualCreate = {
      role_title: trimmedTitle || null,
      company_name: companyName.trim() || null,
      salary_min: parsedSalaryMin,
      salary_max: parsedSalaryMax,
      salary_currency: hasSalary ? salaryCurrency : null,
      salary_period: hasSalary ? salaryPeriod : null,
      rating,
      description_text: trimmedDescription,
      source_url: urlValidation.value,
      source_name: sourceName.trim() || null,
      notes: notes.trim() || null,
    };

    try {
      setIsSubmitting(true);
      setErrors({});
      const createdJob = await api.jobs.createManual(payload);
      onCreated(createdJob);
      toast.success("Dodano ofertę. Trwa automatyczne parsowanie AI.");
      resetForm();
      onClose();
    } catch (err: unknown) {
      const message =
        err instanceof ApiError && err.detail
          ? err.detail
          : "Nie udało się dodać oferty. Sprawdź wprowadzone dane.";
      setErrors({ general: message });
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Dodaj ofertę ręcznie"
      description="Zapisz ogłoszenie spoza automatycznie obsługiwanych portali."
      maxWidth="2xl"
      className="dark:border-transparent"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* AI Auto-fill Info Banner */}
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3.5 py-3 flex items-start gap-3 text-xs text-indigo-950 dark:border-transparent dark:bg-indigo-950/35 dark:text-indigo-200">
          <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Wklej pełną treść ogłoszenia w polu{" "}
            <span className="font-semibold">Opis oferty</span> — AI automatycznie
            wyciągnie i uzupełni brakujące pola (m.in. wymagania, technologie, tryb
            pracy, lokalizację czy stawkę). Jeśli danej informacji nie ma w treści,
            pole pozostanie puste.
          </p>
        </div>

        {errors.general && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-800 dark:border-transparent dark:bg-rose-950/40 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{errors.general}</span>
          </div>
        )}

        {/* Role & Company */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label="Nazwa stanowiska"
            placeholder="np. Junior Python Developer (opcjonalnie)"
            value={roleTitle}
            maxLength={255}
            onChange={(e) => {
              setRoleTitle(e.target.value);
              if (errors.description_text) {
                setErrors((prev) => ({ ...prev, description_text: undefined }));
              }
            }}
            disabled={isSubmitting}
          />
          <Input
            label="Firma"
            placeholder="np. TechCorp Sp. z o.o. (opcjonalnie)"
            value={companyName}
            maxLength={255}
            onChange={(e) => setCompanyName(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        {/* Salary */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
            Zarobki (opcjonalnie)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input
              aria-label="Wynagrodzenie od"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="Od (np. 8000)"
              value={salaryMin}
              onChange={(e) => {
                setSalaryMin(e.target.value);
                if (errors.salary) {
                  setErrors((prev) => ({ ...prev, salary: undefined }));
                }
              }}
              disabled={isSubmitting}
            />
            <Input
              aria-label="Wynagrodzenie do"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="Do (np. 12000)"
              value={salaryMax}
              onChange={(e) => {
                setSalaryMax(e.target.value);
                if (errors.salary) {
                  setErrors((prev) => ({ ...prev, salary: undefined }));
                }
              }}
              disabled={isSubmitting}
            />
            <Select
              aria-label="Waluta wynagrodzenia"
              value={salaryCurrency}
              options={CURRENCY_OPTIONS}
              onChange={(e) => setSalaryCurrency(e.target.value)}
              disabled={isSubmitting}
            />
            <Select
              aria-label="Okres wynagrodzenia"
              value={salaryPeriod}
              options={PERIOD_OPTIONS}
              onChange={(e) =>
                setSalaryPeriod(e.target.value as SalaryPeriodType)
              }
              disabled={isSubmitting}
            />
          </div>
          {errors.salary && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              {errors.salary}
            </p>
          )}
        </div>

        {/* Priority Rating */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
            Priorytet (ranga oferty)
          </span>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2 dark:border-transparent dark:bg-neutral-950">
            <RatingStars
              rating={rating}
              interactive
              size="md"
              onChange={setRating}
              showLabel
            />
            <span className="text-xs text-slate-500 dark:text-neutral-400">
              {RATING_CONFIG[rating]?.label}
            </span>
          </div>
        </div>

        {/* Source Name & Link */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label="Źródło"
            placeholder="np. Facebook, grupa junior/staż z fb, Discord..."
            value={sourceName}
            maxLength={255}
            onChange={(e) => setSourceName(e.target.value)}
            disabled={isSubmitting}
          />
          <Input
            label="Link"
            type="text"
            placeholder="https://... (opcjonalnie)"
            value={sourceUrl}
            error={errors.source_url}
            onChange={(e) => {
              setSourceUrl(e.target.value);
              if (errors.source_url) {
                setErrors((prev) => ({ ...prev, source_url: undefined }));
              }
            }}
            disabled={isSubmitting}
          />
        </div>

        {/* Description */}
        <Textarea
          label="Opis oferty"
          rows={7}
          placeholder="Wklej pełną treść ogłoszenia — AI automatycznie wyciągnie wymagania, technologie, model pracy oraz inne szczegóły..."
          value={descriptionText}
          error={errors.description_text}
          onChange={(e) => {
            setDescriptionText(e.target.value);
            if (errors.description_text) {
              setErrors((prev) => ({ ...prev, description_text: undefined }));
            }
          }}
          disabled={isSubmitting}
        />

        {/* Notes */}
        <Textarea
          label="Notatki"
          rows={2}
          placeholder="Opcjonalne notatki własne (np. kto polecił, kontakt do rekrutera)..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={isSubmitting}
        />

        {/* Footer Actions */}
        <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100 dark:border-neutral-800/80">
          <Button
            type="button"
            variant="ghost"
            onClick={handleClose}
            disabled={isSubmitting}
          >
            Anuluj
          </Button>
          <Button type="submit" variant="primary" isLoading={isSubmitting}>
            <Plus className="h-4 w-4" />
            Dodaj ofertę
          </Button>
        </div>
      </form>
    </Modal>
  );
};
