import React from "react";
import {
  Award,
  BookOpen,
  Briefcase,
  Cpu,
  FileCode,
  FolderGit2,
  GraduationCap,
  Heart,
  Languages,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  User,
  FileText,
} from "lucide-react";
import type { CustomSectionBlock } from "../../types";
import { cn } from "../../lib/utils";
import type { KBTabId } from "./kbHelpers";

export interface KBSidebarItem {
  id: KBTabId;
  label: string;
  count?: number;
  icon: React.ComponentType<{ className?: string }>;
}

export interface KBSidebarGroup {
  id: string;
  label: string;
  items: KBSidebarItem[];
}

export interface KBSidebarProps {
  activeTab: KBTabId;
  onSelectTab: (tabId: KBTabId) => void;
  sectionTitles: Record<string, string>;
  sectionCounts: Record<string, number>;
  customSections: CustomSectionBlock[];
  onAddCustomSection: () => void;
}

export function getSectionIconComponent(
  sectionIdOrType: string
): React.ComponentType<{ className?: string }> {
  switch (sectionIdOrType) {
    case "contact":
      return User;
    case "summary":
      return FileText;
    case "experience":
      return Briefcase;
    case "projects":
      return FolderGit2;
    case "skills":
      return Cpu;
    case "education":
      return GraduationCap;
    case "certificates":
      return Award;
    case "languages":
      return Languages;
    case "trainings":
      return BookOpen;
    case "achievements":
      return Trophy;
    case "interests":
      return Heart;
    case "clause":
      return ShieldCheck;
    case "defaults":
      return SlidersHorizontal;
    default:
      return FileCode;
  }
}

export const KBSidebar: React.FC<KBSidebarProps> = ({
  activeTab,
  onSelectTab,
  sectionTitles,
  sectionCounts,
  customSections,
  onAddCustomSection,
}) => {
  const getLabel = (id: string, fallback: string) => {
    const customTitle = sectionTitles[id]?.trim();
    return customTitle || fallback;
  };

  const groups: KBSidebarGroup[] = [
    {
      id: "profile",
      label: "Profil",
      items: [
        {
          id: "contact",
          label: "Dane kontaktowe",
          icon: User,
        },
        {
          id: "summary",
          label: getLabel("summary", "O mnie"),
          icon: FileText,
        },
      ],
    },
    {
      id: "career",
      label: "Doświadczenie i kompetencje",
      items: [
        {
          id: "experience",
          label: getLabel("experience", "Doświadczenie zawodowe"),
          count: sectionCounts["experience"] ?? 0,
          icon: Briefcase,
        },
        {
          id: "projects",
          label: getLabel("projects", "Projekty"),
          count: sectionCounts["projects"] ?? 0,
          icon: FolderGit2,
        },
        {
          id: "skills",
          label: getLabel("skills", "Umiejętności"),
          count: sectionCounts["skills"] ?? 0,
          icon: Cpu,
        },
        {
          id: "education",
          label: getLabel("education", "Edukacja"),
          count: sectionCounts["education"] ?? 0,
          icon: GraduationCap,
        },
      ],
    },
    {
      id: "extra",
      label: "Dodatkowe",
      items: [
        {
          id: "certificates",
          label: getLabel("certificates", "Certyfikaty"),
          count: sectionCounts["certificates"] ?? 0,
          icon: Award,
        },
        {
          id: "languages",
          label: getLabel("languages", "Znajomość języków"),
          count: sectionCounts["languages"] ?? 0,
          icon: Languages,
        },
        {
          id: "trainings",
          label: getLabel("trainings", "Szkolenia"),
          count: sectionCounts["trainings"] ?? 0,
          icon: BookOpen,
        },
        {
          id: "achievements",
          label: getLabel("achievements", "Osiągnięcia"),
          count: sectionCounts["achievements"] ?? 0,
          icon: Trophy,
        },
        {
          id: "interests",
          label: getLabel("interests", "Zainteresowania"),
          count: sectionCounts["interests"] ?? 0,
          icon: Heart,
        },
        {
          id: "clause",
          label: getLabel("clause", "Klauzula RODO"),
          icon: ShieldCheck,
        },
      ],
    },
  ];

  const customItems: KBSidebarItem[] = customSections.map((cs) => ({
    id: cs.id,
    label: cs.title.trim() || "Własna sekcja",
    count: (cs.items || []).filter((item) => item.trim().length > 0).length || undefined,
    icon: FileCode,
  }));

  const allFlatItems: KBSidebarItem[] = [
    ...groups.flatMap((g) => g.items),
    ...customItems,
    {
      id: "defaults",
      label: "Domyślne w CV",
      icon: SlidersHorizontal,
    },
  ];

  const renderNavButton = (item: KBSidebarItem) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectTab(item.id)}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-sm transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
          isActive
            ? "bg-brand-50 text-brand-700 font-semibold dark:bg-brand-500/15 dark:text-brand-300"
            : "bg-transparent text-slate-600 font-medium hover:bg-stone-100 hover:text-slate-900 dark:bg-transparent dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white"
        )}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              isActive
                ? "text-brand-600 dark:text-brand-400"
                : "text-slate-400 dark:text-neutral-500"
            )}
            aria-hidden="true"
          />
          <span className="truncate">{item.label}</span>
        </span>
        {typeof item.count === "number" && (
          <span
            className={cn(
              "text-xs tabular-nums px-1.5 py-0.5 rounded-md shrink-0 font-semibold",
              isActive
                ? "bg-brand-100/90 text-brand-700 dark:bg-brand-500/25 dark:text-brand-200"
                : "bg-stone-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"
            )}
          >
            {item.count}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      {/* Mobile / Tablet Navigation Bar */}
      <div className="lg:hidden mb-4 flex items-center gap-2">
        <label htmlFor="kb-mobile-section-select" className="sr-only">
          Wybierz sekcję bazy wiedzy
        </label>
        <select
          id="kb-mobile-section-select"
          value={activeTab}
          onChange={(e) => onSelectTab(e.target.value)}
          className="flex-1 h-10 rounded-xl border border-slate-200/90 dark:border-transparent bg-white dark:bg-neutral-900 px-3 text-sm font-semibold text-slate-900 dark:text-neutral-100 outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40"
        >
          {groups.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {typeof item.count === "number" ? ` (${item.count})` : ""}
                </option>
              ))}
            </optgroup>
          ))}
          {customItems.length > 0 && (
            <optgroup label="Własne sekcje">
              {customItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {typeof item.count === "number" ? ` (${item.count})` : ""}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Konfiguracja CV">
            {allFlatItems
              .filter((item) => item.id === "defaults")
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
          </optgroup>
        </select>

        <button
          type="button"
          onClick={onAddCustomSection}
          className="h-10 px-3 rounded-xl border border-slate-200/90 dark:border-transparent bg-white dark:bg-neutral-900 text-xs font-semibold text-slate-700 dark:text-neutral-200 hover:bg-stone-100 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
          title="Dodaj własną sekcję"
        >
          <Plus className="h-4 w-4" />
          <span>Własna</span>
        </button>
      </div>

      {/* Desktop Sticky Sidebar */}
      <aside
        aria-label="Nawigacja sekcji bazy wiedzy"
        className="hidden lg:block lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-104px)] lg:overflow-y-auto rounded-2xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-3 space-y-4"
      >
        {groups.map((group) => (
          <div key={group.id} className="space-y-1">
            <p className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
              {group.label}
            </p>
            <nav className="space-y-0.5">{group.items.map(renderNavButton)}</nav>
          </div>
        ))}

        {/* Custom Sections Group */}
        <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-neutral-800/80">
          <p className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
            Własne sekcje
          </p>
          {customItems.length > 0 && (
            <nav className="space-y-0.5">{customItems.map(renderNavButton)}</nav>
          )}
          <button
            type="button"
            onClick={onAddCustomSection}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-500 hover:text-brand-600 hover:bg-brand-50/60 dark:text-neutral-400 dark:hover:text-brand-400 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Dodaj własną sekcję</span>
          </button>
        </div>

        {/* CV Generation Defaults Matrix */}
        <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-neutral-800/80">
          <p className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
            Konfiguracja CV
          </p>
          {renderNavButton({
            id: "defaults",
            label: "Domyślne w CV",
            icon: SlidersHorizontal,
          })}
        </div>
      </aside>
    </>
  );
};
