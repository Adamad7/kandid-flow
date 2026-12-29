import React from "react";
import { ChevronsDownUp, ChevronsUpDown, Plus, Star } from "lucide-react";
import type {
  AchievementItem,
  CertificateItem,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  TrainingItem,
} from "../../../types";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Textarea } from "../../ui/Textarea";
import { DateInput } from "../../ui/DateInput";
import { TagChipInput } from "../../cv-editor/sections/TagChipInput";
import {
  KBCollapsibleItem,
  useKBCollapsibleList,
} from "../KBCollapsibleItem";
import {
  formatDateRange,
  formatPolishCount,
  moveArrayItem,
} from "../kbHelpers";

interface ListToolbarProps {
  summary: string;
  itemCount: number;
  allExpanded: boolean;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  addLabel: string;
  onAdd: () => void;
}

const ListToolbar: React.FC<ListToolbarProps> = ({
  summary,
  itemCount,
  allExpanded,
  onExpandAll,
  onCollapseAll,
  addLabel,
  onAdd,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
    <p className="text-xs text-slate-500 dark:text-neutral-400">{summary}</p>
    <div className="flex items-center gap-2">
      {itemCount > 1 && (
        <button
          type="button"
          onClick={allExpanded ? onCollapseAll : onExpandAll}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          {allExpanded ? (
            <>
              <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Zwiń wszystkie</span>
            </>
          ) : (
            <>
              <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Rozwiń wszystkie</span>
            </>
          )}
        </button>
      )}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={onAdd}
        className="text-xs h-8"
      >
        <Plus className="h-3.5 w-3.5" />
        {addLabel}
      </Button>
    </div>
  </div>
);

interface EmptyListStateProps {
  message: string;
  addLabel: string;
  onAdd: () => void;
}

const EmptyListState: React.FC<EmptyListStateProps> = ({
  message,
  addLabel,
  onAdd,
}) => (
  <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-8 text-center space-y-3">
    <p className="text-sm text-slate-500 dark:text-neutral-400">{message}</p>
    <Button type="button" size="sm" variant="primary" onClick={onAdd}>
      <Plus className="h-3.5 w-3.5" />
      {addLabel}
    </Button>
  </div>
);

/* ============================================================================
 * 1. Experience Section
 * ==========================================================================*/

export interface KBExperienceSectionProps {
  items: ExperienceItem[];
  onChange: (items: ExperienceItem[]) => void;
}

export const KBExperienceSection: React.FC<KBExperienceSectionProps> = ({
  items,
  onChange,
}) => {
  const {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  } = useKBCollapsibleList(items.length);

  const handleAdd = () => {
    const newIdx = items.length;
    onChange([
      ...items,
      {
        position: "Stanowisko",
        company: "Nazwa Firmy",
        location: "",
        start_date: "2024",
        end_date: "present",
        highlights: ["Główny zakres obowiązków i osiągnięcia"],
      },
    ]);
    expandItem(newIdx);
  };

  const handleUpdate = <K extends keyof ExperienceItem>(
    index: number,
    field: K,
    value: ExperienceItem[K]
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    swapExpanded(fromIndex, toIndex);
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  return (
    <div className="space-y-3">
      <ListToolbar
        summary={formatPolishCount(
          items.length,
          "stanowisko",
          "stanowiska",
          "stanowisk"
        )}
        itemCount={items.length}
        allExpanded={allExpanded}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        addLabel="Dodaj stanowisko"
        onAdd={handleAdd}
      />

      {items.length === 0 ? (
        <EmptyListState
          message="Brak wpisów doświadczenia zawodowego."
          addLabel="Dodaj stanowisko"
          onAdd={handleAdd}
        />
      ) : (
        <div className="space-y-2">
          {items.map((exp, idx) => {
            const subtitleParts = [
              exp.company.trim(),
              exp.location.trim(),
              formatDateRange(exp.start_date, exp.end_date),
            ].filter(Boolean);

            return (
              <KBCollapsibleItem
                key={idx}
                title={exp.position}
                fallbackTitle={`Stanowisko #${idx + 1}`}
                subtitle={subtitleParts.join(" · ")}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMove(idx, idx - 1)}
                onMoveDown={() => handleMove(idx, idx + 1)}
                onRemove={(anchorEl) =>
                  void confirmAndRemove(
                    idx,
                    exp.position.trim() || `Stanowisko #${idx + 1}`,
                    anchorEl,
                    () => onChange(items.filter((_, i) => i !== idx))
                  )
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Input
                    label="Stanowisko / Rola"
                    value={exp.position}
                    onChange={(e) =>
                      handleUpdate(idx, "position", e.target.value)
                    }
                    placeholder="np. Senior Software Engineer"
                    required
                  />
                  <Input
                    label="Firma"
                    value={exp.company}
                    onChange={(e) =>
                      handleUpdate(idx, "company", e.target.value)
                    }
                    placeholder="np. Tech Corp"
                    required
                  />
                  <Input
                    label="Lokalizacja / Tryb"
                    value={exp.location}
                    onChange={(e) =>
                      handleUpdate(idx, "location", e.target.value)
                    }
                    placeholder="np. Warszawa (Zdalnie)"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <DateInput
                      label="Data rozpoczęcia"
                      value={exp.start_date}
                      onChange={(val) => handleUpdate(idx, "start_date", val)}
                      placeholder="YYYY-MM lub data"
                    />
                    <DateInput
                      label="Data zakończenia"
                      value={exp.end_date}
                      onChange={(val) => handleUpdate(idx, "end_date", val)}
                      placeholder="present lub data"
                    />
                  </div>
                </div>

                <Textarea
                  label="Osiągnięcia i zakres obowiązków (każdy punkt w nowej linii)"
                  value={(exp.highlights || []).join("\n")}
                  onChange={(e) =>
                    handleUpdate(idx, "highlights", e.target.value.split("\n"))
                  }
                  rows={4}
                  placeholder="Wdrożenie klastra Kubernetes...&#10;Zwiększenie pokrycia testami o 40%..."
                />
              </KBCollapsibleItem>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. Projects Section
 * ==========================================================================*/

export interface KBProjectsSectionProps {
  items: ProjectItem[];
  onChange: (items: ProjectItem[]) => void;
}

export const KBProjectsSection: React.FC<KBProjectsSectionProps> = ({
  items,
  onChange,
}) => {
  const {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  } = useKBCollapsibleList(items.length);

  const flagshipCount = items.filter((p) => Boolean(p.is_flagship)).length;
  const summaryParts = [
    formatPolishCount(items.length, "projekt", "projekty", "projektów"),
  ];
  if (flagshipCount > 0) {
    summaryParts.push(
      formatPolishCount(flagshipCount, "flagowy", "flagowe", "flagowych")
    );
  }

  const handleAdd = () => {
    const newIdx = items.length;
    onChange([
      ...items,
      {
        name: "Nowy projekt",
        role: "",
        url: "",
        start_date: "2024",
        end_date: "present",
        description: "",
        technologies: [],
        is_flagship: false,
      },
    ]);
    expandItem(newIdx);
  };

  const handleUpdate = <K extends keyof ProjectItem>(
    index: number,
    field: K,
    value: ProjectItem[K]
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    swapExpanded(fromIndex, toIndex);
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  return (
    <div className="space-y-3">
      <ListToolbar
        summary={summaryParts.join(" · ")}
        itemCount={items.length}
        allExpanded={allExpanded}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        addLabel="Dodaj projekt"
        onAdd={handleAdd}
      />

      {items.length === 0 ? (
        <EmptyListState
          message="Brak dodanych projektów."
          addLabel="Dodaj projekt"
          onAdd={handleAdd}
        />
      ) : (
        <div className="space-y-2">
          {items.map((proj, idx) => {
            const techs = proj.technologies || [];
            const techPreview =
              techs.length > 0
                ? techs.length <= 4
                  ? techs.join(", ")
                  : `${techs.slice(0, 4).join(", ")} +${techs.length - 4}`
                : "";
            const subtitleParts = [
              proj.role.trim(),
              formatDateRange(proj.start_date, proj.end_date),
              techPreview,
            ].filter(Boolean);

            const flagshipButton = (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUpdate(idx, "is_flagship", !proj.is_flagship);
                }}
                aria-pressed={Boolean(proj.is_flagship)}
                aria-label={
                  proj.is_flagship
                    ? "Usuń oznaczenie projektu flagowego"
                    : "Oznacz jako projekt flagowy"
                }
                title={
                  proj.is_flagship
                    ? "Projekt flagowy — AI priorytetowo rozważa go na slot flagowy w CV"
                    : "Oznacz jako projekt flagowy"
                }
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 cursor-pointer",
                  proj.is_flagship
                    ? "bg-amber-50 text-amber-700 border-amber-200/90 hover:bg-amber-100/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-transparent dark:hover:bg-amber-500/25"
                    : "bg-stone-100/90 text-slate-500 border-slate-200/70 hover:text-amber-700 hover:bg-amber-50/70 dark:bg-neutral-800 dark:text-neutral-400 dark:border-transparent dark:hover:bg-neutral-700 dark:hover:text-amber-300"
                )}
              >
                <Star
                  className={cn(
                    "h-3.5 w-3.5",
                    proj.is_flagship
                      ? "fill-amber-400 text-amber-500 dark:fill-amber-400 dark:text-amber-300"
                      : "fill-transparent"
                  )}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {proj.is_flagship ? "Flagowy" : "Flagowy"}
                </span>
              </button>
            );

            return (
              <KBCollapsibleItem
                key={idx}
                title={proj.name}
                fallbackTitle={`Projekt #${idx + 1}`}
                subtitle={subtitleParts.join(" · ")}
                headerActions={flagshipButton}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMove(idx, idx - 1)}
                onMoveDown={() => handleMove(idx, idx + 1)}
                onRemove={(anchorEl) =>
                  void confirmAndRemove(
                    idx,
                    proj.name.trim() || `Projekt #${idx + 1}`,
                    anchorEl,
                    () => onChange(items.filter((_, i) => i !== idx))
                  )
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <Input
                      label="Nazwa projektu"
                      value={proj.name}
                      onChange={(e) => handleUpdate(idx, "name", e.target.value)}
                      placeholder="np. KandidFlow"
                      required
                    />
                  </div>
                  <Input
                    label="Twoja rola"
                    value={proj.role}
                    onChange={(e) => handleUpdate(idx, "role", e.target.value)}
                    placeholder="np. Autor / Główny Architekt"
                  />
                  <Input
                    label="Link do repozytorium / demo"
                    value={proj.url}
                    onChange={(e) => handleUpdate(idx, "url", e.target.value)}
                    placeholder="https://github.com/..."
                  />
                  <DateInput
                    label="Data rozpoczęcia"
                    value={proj.start_date}
                    onChange={(val) => handleUpdate(idx, "start_date", val)}
                    placeholder="YYYY, YYYY-MM lub data"
                  />
                  <DateInput
                    label="Data zakończenia"
                    value={proj.end_date}
                    onChange={(val) => handleUpdate(idx, "end_date", val)}
                    placeholder="present, YYYY-MM lub data"
                  />
                </div>

                <Textarea
                  label="Opis projektu"
                  value={proj.description}
                  onChange={(e) =>
                    handleUpdate(idx, "description", e.target.value)
                  }
                  rows={4}
                  placeholder="Opis celu, architektury, skali i najważniejszych wyzwań..."
                />

                <TagChipInput
                  label="Użyte technologie"
                  value={proj.technologies || []}
                  onChange={(nextTechs) =>
                    handleUpdate(idx, "technologies", nextTechs)
                  }
                  placeholder="np. React, TypeScript, FastAPI, PostgreSQL..."
                />
              </KBCollapsibleItem>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. Education Section
 * ==========================================================================*/

export interface KBEducationSectionProps {
  items: EducationItem[];
  onChange: (items: EducationItem[]) => void;
}

export const KBEducationSection: React.FC<KBEducationSectionProps> = ({
  items,
  onChange,
}) => {
  const {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  } = useKBCollapsibleList(items.length);

  const handleAdd = () => {
    const newIdx = items.length;
    onChange([
      ...items,
      {
        institution: "Uczelnia / Szkoła",
        degree: "",
        field_of_study: "",
        start_date: "2020",
        end_date: "2024",
      },
    ]);
    expandItem(newIdx);
  };

  const handleUpdate = (
    index: number,
    field: keyof EducationItem,
    value: string
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    swapExpanded(fromIndex, toIndex);
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  return (
    <div className="space-y-3">
      <ListToolbar
        summary={formatPolishCount(items.length, "wpis", "wpisy", "wpisów")}
        itemCount={items.length}
        allExpanded={allExpanded}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        addLabel="Dodaj edukację"
        onAdd={handleAdd}
      />

      {items.length === 0 ? (
        <EmptyListState
          message="Brak wpisów edukacji."
          addLabel="Dodaj edukację"
          onAdd={handleAdd}
        />
      ) : (
        <div className="space-y-2">
          {items.map((edu, idx) => {
            const subtitleParts = [
              edu.degree.trim(),
              edu.field_of_study.trim(),
              formatDateRange(edu.start_date, edu.end_date),
            ].filter(Boolean);

            return (
              <KBCollapsibleItem
                key={idx}
                title={edu.institution}
                fallbackTitle={`Edukacja #${idx + 1}`}
                subtitle={subtitleParts.join(" · ")}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMove(idx, idx - 1)}
                onMoveDown={() => handleMove(idx, idx + 1)}
                onRemove={(anchorEl) =>
                  void confirmAndRemove(
                    idx,
                    edu.institution.trim() || `Edukacja #${idx + 1}`,
                    anchorEl,
                    () => onChange(items.filter((_, i) => i !== idx))
                  )
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <Input
                      label="Uczelnia / Szkoła"
                      value={edu.institution}
                      onChange={(e) =>
                        handleUpdate(idx, "institution", e.target.value)
                      }
                      placeholder="np. Politechnika Lubelska"
                      required
                    />
                  </div>
                  <Input
                    label="Tytuł / Stopień"
                    value={edu.degree}
                    onChange={(e) =>
                      handleUpdate(idx, "degree", e.target.value)
                    }
                    placeholder="np. Magister Inżynier"
                  />
                  <Input
                    label="Kierunek studiów"
                    value={edu.field_of_study}
                    onChange={(e) =>
                      handleUpdate(idx, "field_of_study", e.target.value)
                    }
                    placeholder="np. Informatyka"
                  />
                  <DateInput
                    label="Data / Rok rozpoczęcia"
                    value={edu.start_date}
                    onChange={(val) => handleUpdate(idx, "start_date", val)}
                    placeholder="YYYY, YYYY-MM lub data"
                  />
                  <DateInput
                    label="Data / Rok ukończenia"
                    value={edu.end_date}
                    onChange={(val) => handleUpdate(idx, "end_date", val)}
                    placeholder="present, YYYY lub data"
                  />
                </div>
              </KBCollapsibleItem>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. Certificates Section
 * ==========================================================================*/

export interface KBCertificatesSectionProps {
  items: CertificateItem[];
  onChange: (items: CertificateItem[]) => void;
}

export const KBCertificatesSection: React.FC<KBCertificatesSectionProps> = ({
  items,
  onChange,
}) => {
  const {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  } = useKBCollapsibleList(items.length);

  const handleAdd = () => {
    const newIdx = items.length;
    onChange([
      ...items,
      {
        name: "Nowy certyfikat",
        issuer: "",
        issue_date: "2024",
      },
    ]);
    expandItem(newIdx);
  };

  const handleUpdate = (
    index: number,
    field: keyof CertificateItem,
    value: string
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    swapExpanded(fromIndex, toIndex);
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  return (
    <div className="space-y-3">
      <ListToolbar
        summary={formatPolishCount(
          items.length,
          "certyfikat",
          "certyfikaty",
          "certyfikatów"
        )}
        itemCount={items.length}
        allExpanded={allExpanded}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        addLabel="Dodaj certyfikat"
        onAdd={handleAdd}
      />

      {items.length === 0 ? (
        <EmptyListState
          message="Brak dodanych certyfikatów."
          addLabel="Dodaj certyfikat"
          onAdd={handleAdd}
        />
      ) : (
        <div className="space-y-2">
          {items.map((cert, idx) => {
            const subtitleParts = [
              cert.issuer.trim(),
              cert.issue_date.trim(),
            ].filter(Boolean);

            return (
              <KBCollapsibleItem
                key={idx}
                title={cert.name}
                fallbackTitle={`Certyfikat #${idx + 1}`}
                subtitle={subtitleParts.join(" · ")}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMove(idx, idx - 1)}
                onMoveDown={() => handleMove(idx, idx + 1)}
                onRemove={(anchorEl) =>
                  void confirmAndRemove(
                    idx,
                    cert.name.trim() || `Certyfikat #${idx + 1}`,
                    anchorEl,
                    () => onChange(items.filter((_, i) => i !== idx))
                  )
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="sm:col-span-3">
                    <Input
                      label="Nazwa certyfikatu"
                      value={cert.name}
                      onChange={(e) =>
                        handleUpdate(idx, "name", e.target.value)
                      }
                      placeholder="np. AWS Certified Solutions Architect"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Organizacja wydająca"
                      value={cert.issuer}
                      onChange={(e) =>
                        handleUpdate(idx, "issuer", e.target.value)
                      }
                      placeholder="np. AWS, Cisco, Microsoft"
                    />
                  </div>
                  <DateInput
                    label="Data uzyskania"
                    value={cert.issue_date}
                    onChange={(val) => handleUpdate(idx, "issue_date", val)}
                    placeholder="np. 2024, 2024-05"
                  />
                </div>
              </KBCollapsibleItem>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 5. Trainings Section
 * ==========================================================================*/

export interface KBTrainingsSectionProps {
  items: TrainingItem[];
  onChange: (items: TrainingItem[]) => void;
}

export const KBTrainingsSection: React.FC<KBTrainingsSectionProps> = ({
  items,
  onChange,
}) => {
  const {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  } = useKBCollapsibleList(items.length);

  const handleAdd = () => {
    const newIdx = items.length;
    onChange([
      ...items,
      {
        name: "Nowe szkolenie",
        organizer: "",
        date: "2024",
        description: "",
      },
    ]);
    expandItem(newIdx);
  };

  const handleUpdate = (
    index: number,
    field: keyof TrainingItem,
    value: string
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    swapExpanded(fromIndex, toIndex);
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  return (
    <div className="space-y-3">
      <ListToolbar
        summary={formatPolishCount(
          items.length,
          "szkolenie",
          "szkolenia",
          "szkoleń"
        )}
        itemCount={items.length}
        allExpanded={allExpanded}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        addLabel="Dodaj szkolenie"
        onAdd={handleAdd}
      />

      {items.length === 0 ? (
        <EmptyListState
          message="Brak dodanych szkoleń i kursów."
          addLabel="Dodaj szkolenie"
          onAdd={handleAdd}
        />
      ) : (
        <div className="space-y-2">
          {items.map((trn, idx) => {
            const subtitleParts = [
              trn.organizer.trim(),
              trn.date.trim(),
            ].filter(Boolean);

            return (
              <KBCollapsibleItem
                key={idx}
                title={trn.name}
                fallbackTitle={`Szkolenie #${idx + 1}`}
                subtitle={subtitleParts.join(" · ")}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMove(idx, idx - 1)}
                onMoveDown={() => handleMove(idx, idx + 1)}
                onRemove={(anchorEl) =>
                  void confirmAndRemove(
                    idx,
                    trn.name.trim() || `Szkolenie #${idx + 1}`,
                    anchorEl,
                    () => onChange(items.filter((_, i) => i !== idx))
                  )
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="sm:col-span-3">
                    <Input
                      label="Nazwa szkolenia / kursu"
                      value={trn.name}
                      onChange={(e) =>
                        handleUpdate(idx, "name", e.target.value)
                      }
                      placeholder="np. Kubernetes Administrator Bootcamp"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Organizator / Platforma"
                      value={trn.organizer}
                      onChange={(e) =>
                        handleUpdate(idx, "organizer", e.target.value)
                      }
                      placeholder="np. Udemy, Sages, Coursera"
                    />
                  </div>
                  <DateInput
                    label="Data ukończenia"
                    value={trn.date}
                    onChange={(val) => handleUpdate(idx, "date", val)}
                    placeholder="np. 2024, 2024-03"
                  />
                </div>

                <Textarea
                  label="Opis szkolenia / zdobyte umiejętności (opcjonalnie)"
                  value={trn.description}
                  onChange={(e) =>
                    handleUpdate(idx, "description", e.target.value)
                  }
                  placeholder="Krótki opis poruszanych zagadnień i warsztatów..."
                  rows={2}
                />
              </KBCollapsibleItem>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 6. Achievements Section
 * ==========================================================================*/

export interface KBAchievementsSectionProps {
  items: AchievementItem[];
  onChange: (items: AchievementItem[]) => void;
}

export const KBAchievementsSection: React.FC<KBAchievementsSectionProps> = ({
  items,
  onChange,
}) => {
  const {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  } = useKBCollapsibleList(items.length);

  const handleAdd = () => {
    const newIdx = items.length;
    onChange([
      ...items,
      {
        title: "Nowe osiągnięcie",
        issuer: "",
        date: "2024",
        description: "",
      },
    ]);
    expandItem(newIdx);
  };

  const handleUpdate = (
    index: number,
    field: keyof AchievementItem,
    value: string
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    swapExpanded(fromIndex, toIndex);
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  return (
    <div className="space-y-3">
      <ListToolbar
        summary={formatPolishCount(
          items.length,
          "osiągnięcie",
          "osiągnięcia",
          "osiągnięć"
        )}
        itemCount={items.length}
        allExpanded={allExpanded}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        addLabel="Dodaj osiągnięcie"
        onAdd={handleAdd}
      />

      {items.length === 0 ? (
        <EmptyListState
          message="Brak dodanych osiągnięć i wyróżnień."
          addLabel="Dodaj osiągnięcie"
          onAdd={handleAdd}
        />
      ) : (
        <div className="space-y-2">
          {items.map((ach, idx) => {
            const subtitleParts = [
              ach.issuer.trim(),
              ach.date.trim(),
            ].filter(Boolean);

            return (
              <KBCollapsibleItem
                key={idx}
                title={ach.title}
                fallbackTitle={`Osiągnięcie #${idx + 1}`}
                subtitle={subtitleParts.join(" · ")}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMove(idx, idx - 1)}
                onMoveDown={() => handleMove(idx, idx + 1)}
                onRemove={(anchorEl) =>
                  void confirmAndRemove(
                    idx,
                    ach.title.trim() || `Osiągnięcie #${idx + 1}`,
                    anchorEl,
                    () => onChange(items.filter((_, i) => i !== idx))
                  )
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="sm:col-span-3">
                    <Input
                      label="Nazwa osiągnięcia / nagrody"
                      value={ach.title}
                      onChange={(e) =>
                        handleUpdate(idx, "title", e.target.value)
                      }
                      placeholder="np. Laureat 1. miejsca w Hackathonie"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Instytucja przyznająca / Konkurs"
                      value={ach.issuer}
                      onChange={(e) =>
                        handleUpdate(idx, "issuer", e.target.value)
                      }
                      placeholder="np. Politechnika, Tech Summit Polska"
                    />
                  </div>
                  <DateInput
                    label="Data / Rok uzyskania"
                    value={ach.date}
                    onChange={(val) => handleUpdate(idx, "date", val)}
                    placeholder="np. 2024, 2024-10"
                  />
                </div>

                <Textarea
                  label="Opis osiągnięcia i rezultaty (opcjonalnie)"
                  value={ach.description}
                  onChange={(e) =>
                    handleUpdate(idx, "description", e.target.value)
                  }
                  placeholder="Krótki opis kontekstu i wymiernych efektów..."
                  rows={2}
                />
              </KBCollapsibleItem>
            );
          })}
        </div>
      )}
    </div>
  );
};
