import React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  FileText,
  Code,
  Briefcase,
  GraduationCap,
  Award,
  Languages,
  BookOpen,
  Trophy,
  Heart,
  ShieldCheck,
  FolderPlus,
  ChevronRight,
  Sparkles,
  Trash2,
  GripVertical,
} from "lucide-react";
import { cn } from "../../../lib/utils";

export interface CVSectionCardProps {
  id: string;
  type: string;
  title?: string;
  summaryLabel?: string | null;
  isSelected: boolean;
  isGroupedDragGhost: boolean;
  canRefine: boolean;
  canRemove: boolean;
  onSelectOrOpen: (id: string, event: React.MouseEvent<HTMLElement>) => void;
  onOpenByKeyboard: (id: string) => void;
  onRefine: (id: string) => void;
  onRemove?: (id: string, anchorEl: HTMLElement | null) => void;
}

export const getSectionIcon = (type: string) => {
  const iconClass = "h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0";
  switch (type) {
    case "summary":
      return <FileText className={iconClass} />;
    case "skills":
      return <Code className={iconClass} />;
    case "experience":
      return <Briefcase className={iconClass} />;
    case "projects":
      return <Code className={iconClass} />;
    case "education":
      return <GraduationCap className={iconClass} />;
    case "certificates":
      return <Award className={iconClass} />;
    case "languages":
      return <Languages className={iconClass} />;
    case "trainings":
      return <BookOpen className={iconClass} />;
    case "achievements":
      return <Trophy className={iconClass} />;
    case "interests":
      return <Heart className={iconClass} />;
    case "clause":
      return (
        <ShieldCheck className="h-4 w-4 text-slate-500 dark:text-neutral-400 shrink-0" />
      );
    default:
      return <FolderPlus className={iconClass} />;
  }
};

const CVSectionCardComponent: React.FC<CVSectionCardProps> = ({
  id,
  type,
  title,
  summaryLabel,
  isSelected,
  isGroupedDragGhost,
  canRefine,
  canRemove,
  onSelectOrOpen,
  onOpenByKeyboard,
  onRefine,
  onRemove,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    isDragging,
  } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
  };

  const displayTitle = title?.trim() || id;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpenByKeyboard(id);
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-cv-section-id={id}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected || undefined}
      onClick={(e) => onSelectOrOpen(id, e)}
      onKeyDown={handleKeyDown}
      className={cn(
        "group rounded-xl border bg-white dark:bg-neutral-900 shadow-none transition-colors select-none cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
        isSelected
          ? "border-brand-500/80 bg-brand-50/50 dark:bg-brand-950/35 dark:border-brand-500/60 ring-1 ring-brand-500/30"
          : "border-slate-200/80 dark:border-transparent hover:border-slate-300 hover:bg-stone-50/60 dark:hover:bg-neutral-800/65",
        (isDragging || isGroupedDragGhost) &&
          "opacity-35 ring-2 ring-brand-500/50"
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        {/* Left: Drag Handle + Icon + Static Title + Summary */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Przeciągnij sekcję ${displayTitle}`}
            title="Przeciągnij, aby zmienić kolejność lub stronę"
            className="p-1 -ml-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 cursor-grab active:cursor-grabbing touch-none transition-colors shrink-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <GripVertical className="h-4 w-4" />
          </button>

          <div className="shrink-0">{getSectionIcon(type)}</div>

          <span className="font-semibold text-sm text-slate-900 dark:text-neutral-100 truncate">
            {displayTitle}
          </span>

          {summaryLabel && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400 shrink-0">
              {summaryLabel}
            </span>
          )}
        </div>

        {/* Right: Always-visible AI + Delete + Open indicator */}
        <div className="flex items-center justify-end gap-1 shrink-0">
          {canRefine && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRefine(id);
              }}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-xs font-semibold text-brand-600 dark:text-brand-400 bg-brand-50/80 hover:bg-brand-100 dark:bg-brand-950/45 dark:hover:bg-brand-900/55 border border-brand-200/70 dark:border-transparent transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              title="Udoskonal treść tej sekcji z pomocą AI"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">AI</span>
            </button>
          )}

          {canRemove && onRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(id, e.currentTarget);
              }}
              className="h-7 w-7 flex items-center justify-center text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
              title="Usuń sekcję"
              aria-label={`Usuń sekcję ${displayTitle}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <ChevronRight
            aria-hidden="true"
            className="h-4 w-4 text-slate-300 group-hover:text-slate-600 dark:text-neutral-600 dark:group-hover:text-neutral-300 transition-colors shrink-0 ml-0.5"
          />
        </div>
      </div>
    </div>
  );
};

export const CVSectionCard = React.memo(CVSectionCardComponent);

CVSectionCard.displayName = "CVSectionCard";
