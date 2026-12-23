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
  ChevronDown,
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
  isExpanded: boolean;
  canRefine: boolean;
  canRemove: boolean;
  onToggleExpand: (id: string) => void;
  onUpdateTitle: (id: string, title: string) => void;
  onRefine: (id: string) => void;
  onRemove?: (id: string) => void;
  children: React.ReactNode;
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
      return <ShieldCheck className="h-4 w-4 text-slate-500 dark:text-neutral-400 shrink-0" />;
    default:
      return <FolderPlus className={iconClass} />;
  }
};

interface BlockPropHolder {
  block?: unknown;
}

function areSectionCardPropsEqual(
  prev: CVSectionCardProps,
  next: CVSectionCardProps
): boolean {
  if (
    prev.id !== next.id ||
    prev.type !== next.type ||
    prev.title !== next.title ||
    prev.summaryLabel !== next.summaryLabel ||
    prev.isExpanded !== next.isExpanded ||
    prev.canRefine !== next.canRefine ||
    prev.canRemove !== next.canRemove ||
    prev.onToggleExpand !== next.onToggleExpand ||
    prev.onUpdateTitle !== next.onUpdateTitle ||
    prev.onRefine !== next.onRefine ||
    prev.onRemove !== next.onRemove
  ) {
    return false;
  }

  if (prev.children === next.children) {
    return true;
  }

  if (
    React.isValidElement<BlockPropHolder>(prev.children) &&
    React.isValidElement<BlockPropHolder>(next.children)
  ) {
    return (
      prev.children.type === next.children.type &&
      prev.children.props.block === next.children.props.block
    );
  }

  return false;
}

const CVSectionCardComponent: React.FC<CVSectionCardProps> = ({
  id,
  type,
  title,
  summaryLabel,
  isExpanded,
  canRefine,
  canRemove,
  onToggleExpand,
  onUpdateTitle,
  onRefine,
  onRemove,
  children,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-cv-section-id={id}
      className={cn(
        "rounded-2xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 kf-panel-glow shadow-none transition-opacity",
        isDragging && "opacity-35 ring-2 ring-brand-500/50"
      )}
    >
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-5 sm:py-4">
        {/* Left: Drag Handle + Icon + Editable Title + Summary Pill */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Przeciągnij sekcję ${title || id}`}
            title="Przeciągnij, aby zmienić kolejność lub stronę"
            className="p-1.5 -ml-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 cursor-grab active:cursor-grabbing touch-none transition-colors shrink-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <GripVertical className="h-4 w-4" />
          </button>

          <div className="shrink-0">{getSectionIcon(type)}</div>

          <input
            type="text"
            data-cv-field={`section-title:${id}`}
            value={title || ""}
            onChange={(e) => onUpdateTitle(id, e.target.value)}
            aria-label="Nagłówek sekcji"
            className="font-semibold text-sm text-slate-900 dark:text-neutral-100 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-brand-500 focus:outline-none px-1 py-0.5 truncate min-w-0 flex-1 transition-colors"
            title="Kliknij, aby edytować nagłówek sekcji"
          />

          {!isExpanded && summaryLabel && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400 shrink-0 select-none">
              {summaryLabel}
            </span>
          )}
        </div>

        {/* Right: Actions and Expand/Collapse */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {canRefine && (
            <button
              type="button"
              onClick={() => onRefine(id)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-xs font-semibold text-brand-600 dark:text-brand-400 bg-brand-50/70 hover:bg-brand-100/80 dark:bg-brand-950/40 dark:hover:bg-brand-900/50 border border-brand-200/70 dark:border-transparent transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              title="Udoskonal treść tej sekcji z pomocą AI"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">AI</span>
            </button>
          )}

          {canRemove && onRemove && (
            <button
              type="button"
              onClick={() => onRemove(id)}
              className="h-8 w-8 flex items-center justify-center text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
              title="Usuń sekcję"
              aria-label="Usuń sekcję"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleExpand(id)}
            aria-expanded={isExpanded}
            className="h-8 w-9 rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50 hover:bg-stone-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-slate-600 hover:text-slate-900 dark:text-neutral-300 dark:hover:text-white transition-colors cursor-pointer flex items-center justify-center shrink-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            title={isExpanded ? "Zwiń sekcję" : "Rozwiń sekcję"}
            aria-label={isExpanded ? "Zwiń sekcję" : "Rozwiń sekcję"}
          >
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform duration-200",
                isExpanded && "rotate-180"
              )}
            />
          </button>
        </div>
      </div>

      {/* Expandable Section Form */}
      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-in-out",
          isExpanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0 pointer-events-none"
        )}
      >
        <div className="overflow-hidden min-h-0">
          <div className="border-t border-slate-100 dark:border-neutral-800/80 px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};

export const CVSectionCard = React.memo(
  CVSectionCardComponent,
  areSectionCardPropsEqual
);

CVSectionCard.displayName = "CVSectionCard";
