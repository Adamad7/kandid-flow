import React, { useEffect, useState, useRef, useCallback, useMemo } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  ArrowLeft,
  Sparkles,
  Save,
  Check,
  AlertCircle,
  FileText,
  Palette,
  Plus,
  Download,
  GripVertical,
  FolderPlus,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { useDebounce } from "../../hooks/useDebounce";
import type {
  CVLayoutSchema,
  CandidateContactInfo,
  SummarySectionBlock,
  SkillsSectionBlock,
  ExperienceSectionBlock,
  ProjectsSectionBlock,
  EducationSectionBlock,
  CertificatesSectionBlock,
  LanguagesSectionBlock,
  TrainingsSectionBlock,
  AchievementsSectionBlock,
  InterestsSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  CandidateSectionBlock,
} from "../../types";
import { Button } from "../ui/Button";
import { useToast } from "../ui/FeedbackProvider";
import { Textarea } from "../ui/Textarea";
import { Modal } from "../ui/Modal";
import { CVLivePreview } from "./CVLivePreview";
import { CVStylePanel, DEFAULT_CV_STYLING } from "./CVStylePanel";
import { ThemeToggle } from "../ui/ThemeToggle";
import { CVPageContainer, NewPageDropZone } from "./CVPageContainer";
import {
  NEW_PAGE_DROP_ID,
  splitSectionsIntoPages,
  flattenPagesToSections,
  getSectionSummaryLabel,
} from "./pageLayoutUtils";
import {
  STANDARD_SECTION_OPTIONS,
  createCustomSectionBlock,
  normalizeLayoutSchema,
  type StandardSectionOption,
} from "./sectionTemplates";
import {
  CVHeaderCard,
  CVSectionCard,
  SummarySectionForm,
  SkillsSectionForm,
  ExperienceSectionForm,
  ProjectsSectionForm,
  EducationSectionForm,
  CertificatesSectionForm,
  LanguagesSectionForm,
  TrainingsSectionForm,
  AchievementsSectionForm,
  InterestsSectionForm,
  ClauseSectionForm,
  CustomSectionForm,
} from "./sections";
import { getSectionIcon } from "./sections/CVSectionCard";

export interface CVEditorProps {
  /** Initial layout schema loaded into the editor */
  initialLayoutSchema: CVLayoutSchema;
  /** Optional external language sync (e.g. preset language selector in header) */
  language?: "pl" | "en";
  /** Back button label (e.g. "Wróć do ofert" or "Wróć do szablonów") */
  backLabel: string;
  /** Back navigation callback */
  onBack: () => void;
  /** Left header title slot (e.g. job title/company or editable preset title input) */
  headerTitleSlot: React.ReactNode;
  /** Optional right header controls rendered before ThemeToggle (e.g. version switcher or language selector) */
  headerControlsSlot?: React.ReactNode;
  /** Optional suggested job title shown in CVHeaderCard ("Użyj z oferty") */
  suggestedJobTitle?: string | null;
  /** Optional jobOfferId forwarded to Typst preview and PDF export */
  jobOfferId?: string | null;
  /** Filename for exported PDF */
  pdfFileName: string | ((layout: CVLayoutSchema) => string);
  /** Primary save button label (default: "Zapisz") */
  saveLabel?: string;
  /** Save handler; return false to suppress the "Zapisano" indicator (e.g. validation failure) */
  onSave: (layoutSchema: CVLayoutSchema) => Promise<boolean | void>;
  /** Optional inline AI block refinement handler; hides AI controls when omitted */
  onRefineBlock?: (
    blockId: string,
    instruction: string,
    currentBlock: CandidateSectionBlock | null
  ) => Promise<CandidateSectionBlock>;
  /** Allow removing any section, not just custom ones (default: true) */
  allowRemoveAnySection?: boolean;
  /** Optional async candidate identity prefill (applied once if user hasn't edited header yet) */
  prefillCandidate?: {
    fullName?: string | null;
    contactInfo?: CandidateContactInfo | null;
  } | null;
}

export const CVEditor: React.FC<CVEditorProps> = ({
  initialLayoutSchema,
  language,
  backLabel,
  onBack,
  headerTitleSlot,
  headerControlsSlot,
  suggestedJobTitle,
  jobOfferId = null,
  pdfFileName,
  saveLabel = "Zapisz",
  onSave,
  onRefineBlock,
  allowRemoveAnySection = true,
  prefillCandidate,
}) => {
  const toast = useToast();

  // Core Layout Schema State
  const [layoutSchema, setLayoutSchema] = useState<CVLayoutSchema>(() =>
    normalizeLayoutSchema(initialLayoutSchema, {
      fallbackLanguage: language || "pl",
      fallbackJobTitle: suggestedJobTitle ?? null,
    })
  );

  const hasEditedHeaderRef = useRef(false);

  // Sync language when controlled externally (e.g. preset language dropdown)
  useEffect(() => {
    if (!language) return;
    setLayoutSchema((prev) =>
      prev.language === language ? prev : { ...prev, language }
    );
  }, [language]);

  // Gently apply async candidate identity prefill if user hasn't edited header yet
  useEffect(() => {
    if (!prefillCandidate || hasEditedHeaderRef.current) return;
    setLayoutSchema((prev) => {
      const nextFullName =
        prefillCandidate.fullName && (!prev.full_name || prev.full_name === "Jan Kowalski")
          ? prefillCandidate.fullName
          : prev.full_name;
      const existingContact = prev.contact_info || {};
      const hasExistingContact = Object.values(existingContact).some(
        (v) => typeof v === "string" && v.trim().length > 0
      );
      const nextContact =
        !hasExistingContact && prefillCandidate.contactInfo
          ? prefillCandidate.contactInfo
          : prev.contact_info;

      if (nextFullName === prev.full_name && nextContact === prev.contact_info) {
        return prev;
      }

      return {
        ...prev,
        full_name: nextFullName,
        contact_info: nextContact,
      };
    });
  }, [prefillCandidate]);

  // Debounced layout schema for Live Preview (Typst SVG isolation)
  const debouncedLayoutSchema = useDebounce(layoutSchema, 300);

  // Left Panel Mode: "data" (Content & Page Layout) or "style" (Typography, Margins, Spacing)
  const [leftPanelMode, setLeftPanelMode] = useState<"data" | "style">("data");

  // Collapsed / Expanded sections tracking (Default: all collapsed for clean draggable overview)
  const [expandedSectionIds, setExpandedSectionIds] = useState<Set<string>>(
    new Set()
  );
  const [isHeaderExpanded, setIsHeaderExpanded] = useState<boolean>(false);
  const [isAddSectionOpen, setIsAddSectionOpen] = useState<boolean>(false);

  // Pending empty page created by clicking "Dodaj Stronę N" before a section is dropped into it
  const [hasPendingEmptyPage, setHasPendingEmptyPage] = useState<boolean>(false);

  // Active dragged section ID for DragOverlay
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Inline AI Refinement Modal State
  const [refiningBlockId, setRefiningBlockId] = useState<string | null>(null);
  const [refinementInstruction, setRefinementInstruction] = useState("");
  const [isRefining, setIsRefining] = useState(false);
  const [refinementError, setRefinementError] = useState<string | null>(null);

  // Responsive mobile view tab ("edit" | "preview")
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");

  // Draggable Split-View State (desktop)
  const [splitRatio, setSplitRatio] = useState<number>(50);
  const [isDraggingSplitter, setIsDraggingSplitter] = useState<boolean>(false);
  const workspaceContainerRef = useRef<HTMLDivElement>(null);
  const currentRatioRef = useRef<number>(50);
  const rafIdRef = useRef<number | null>(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Splitter mouse dragging with requestAnimationFrame (zero re-renders during mousemove)
  useEffect(() => {
    if (!isDraggingSplitter) return;

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (e: MouseEvent) => {
      const container = workspaceContainerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const width = rect.width;

      if (width > 0) {
        const rawRatio = (offsetX / width) * 100;
        const clampedRatio = Math.max(25, Math.min(75, rawRatio));
        const rounded = Math.round(clampedRatio * 10) / 10;
        currentRatioRef.current = rounded;

        if (rafIdRef.current === null) {
          rafIdRef.current = requestAnimationFrame(() => {
            if (workspaceContainerRef.current) {
              workspaceContainerRef.current.style.setProperty(
                "--split-ratio",
                `${currentRatioRef.current}%`
              );
            }
            rafIdRef.current = null;
          });
        }
      }
    };

    const handleMouseUp = () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setIsDraggingSplitter(false);
      setSplitRatio(currentRatioRef.current);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDraggingSplitter]);

  const handleSplitterMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    currentRatioRef.current = splitRatio;
    setIsDraggingSplitter(true);
  };

  const activeLanguage: "pl" | "en" =
    (language || layoutSchema.language) === "en" ? "en" : "pl";

  const handleSave = async () => {
    try {
      setIsSaving(true);
      setSaveSuccess(false);

      const result = await onSave(layoutSchema);
      if (result !== false) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      }
    } catch {
      toast.error("Błąd podczas zapisywania zmian.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      const blob = await api.cv.exportPdf({
        sections: layoutSchema.sections.map((s) => s.id),
        job_offer_id: jobOfferId,
        language: activeLanguage,
        layout_schema: layoutSchema,
      });

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        typeof pdfFileName === "function"
          ? pdfFileName(layoutSchema)
          : pdfFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error("Nie udało się pobrać pliku PDF.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Inline AI Block Refinement
  const openRefineModal = useCallback((blockId: string) => {
    setRefiningBlockId(blockId);
    setRefinementInstruction("");
    setRefinementError(null);
  }, []);

  const executeBlockRefinement = async (instructionToRun?: string) => {
    if (!refiningBlockId || !onRefineBlock) return;
    const finalInstruction = instructionToRun || refinementInstruction;
    if (!finalInstruction.trim()) {
      setRefinementError("Podaj instrukcję dla modelu AI.");
      return;
    }

    try {
      setIsRefining(true);
      setRefinementError(null);

      const currentBlock =
        layoutSchema.sections.find((s) => s.id === refiningBlockId) || null;

      const refinedBlock = await onRefineBlock(
        refiningBlockId,
        finalInstruction,
        currentBlock
      );

      setLayoutSchema((prev) => ({
        ...prev,
        sections: prev.sections.map((sec) =>
          sec.id === refiningBlockId ? refinedBlock : sec
        ),
      }));

      setRefiningBlockId(null);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch {
      setRefinementError(
        "Błąd podczas udoskonalania sekcji przez AI. Spróbuj ponownie z inną instrukcją."
      );
    } finally {
      setIsRefining(false);
    }
  };

  // ==========================================
  // Page-Grouped Sections & Drag-and-Drop
  // ==========================================
  const pages = useMemo(
    () => splitSectionsIntoPages(layoutSchema.sections, hasPendingEmptyPage),
    [layoutSchema.sections, hasPendingEmptyPage]
  );

  const totalContentSections = useMemo(
    () => layoutSchema.sections.filter((s) => s.type !== "pagebreak").length,
    [layoutSchema.sections]
  );

  const missingStandardSections = useMemo(() => {
    const existingTypes = new Set(layoutSchema.sections.map((s) => s.type));
    return STANDARD_SECTION_OPTIONS.filter(
      (opt) => !existingTypes.has(opt.type)
    );
  }, [layoutSchema.sections]);

  const activeDraggedSection = useMemo(
    () =>
      activeDragId
        ? layoutSchema.sections.find((s) => s.id === activeDragId) ?? null
        : null,
    [activeDragId, layoutSchema.sections]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const findPageIndexForId = useCallback(
    (id: string, currentPages: ReturnType<typeof splitSectionsIntoPages>) => {
      const containerIdx = currentPages.findIndex((p) => p.id === id);
      if (containerIdx !== -1) return containerIdx;
      return currentPages.findIndex((p) => p.sections.some((s) => s.id === id));
    },
    []
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const draggedId = String(event.active.id);
    setActiveDragId(draggedId);
    // Collapse the dragged section so drag movement across pages stays crisp
    setExpandedSectionIds((prev) => {
      if (!prev.has(draggedId)) return prev;
      const next = new Set(prev);
      next.delete(draggedId);
      return next;
    });
  }, []);

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const { active, over } = event;
      if (!over) return;

      const activeId = String(active.id);
      const overId = String(over.id);

      if (overId === NEW_PAGE_DROP_ID || activeId === overId) {
        return;
      }

      setLayoutSchema((prev) => {
        const currentPages = splitSectionsIntoPages(
          prev.sections,
          hasPendingEmptyPage
        );
        const sourcePageIdx = findPageIndexForId(activeId, currentPages);
        const targetPageIdx = findPageIndexForId(overId, currentPages);

        if (
          sourcePageIdx === -1 ||
          targetPageIdx === -1 ||
          sourcePageIdx === targetPageIdx
        ) {
          return prev;
        }

        const sourcePage = currentPages[sourcePageIdx];
        const targetPage = currentPages[targetPageIdx];
        const activeSectionIdx = sourcePage.sections.findIndex(
          (s) => s.id === activeId
        );
        if (activeSectionIdx === -1) return prev;

        const [movedSection] = sourcePage.sections.splice(activeSectionIdx, 1);

        const overSectionIdx = targetPage.sections.findIndex(
          (s) => s.id === overId
        );
        const insertIndex =
          overSectionIdx >= 0 ? overSectionIdx : targetPage.sections.length;

        targetPage.sections.splice(insertIndex, 0, movedSection);

        if (hasPendingEmptyPage && targetPageIdx === currentPages.length - 1) {
          setHasPendingEmptyPage(false);
        }

        return {
          ...prev,
          sections: flattenPagesToSections(currentPages),
        };
      });
    },
    [findPageIndexForId, hasPendingEmptyPage]
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      setActiveDragId(null);

      if (!over) return;

      const activeId = String(active.id);
      const overId = String(over.id);

      if (overId === NEW_PAGE_DROP_ID) {
        setLayoutSchema((prev) => {
          const currentPages = splitSectionsIntoPages(
            prev.sections,
            hasPendingEmptyPage
          );
          const sourcePageIdx = findPageIndexForId(activeId, currentPages);
          if (sourcePageIdx === -1) return prev;

          const sourcePage = currentPages[sourcePageIdx];
          const sectionIdx = sourcePage.sections.findIndex(
            (s) => s.id === activeId
          );
          if (sectionIdx === -1) return prev;

          // If it's the only section on the last page, no need to create another page
          if (
            sourcePageIdx === currentPages.length - 1 &&
            sourcePage.sections.length === 1
          ) {
            return prev;
          }

          const [movedSection] = sourcePage.sections.splice(sectionIdx, 1);
          currentPages.push({
            id: `cv-page-${currentPages.length}`,
            pageNumber: currentPages.length + 1,
            sections: [movedSection],
          });

          return {
            ...prev,
            sections: flattenPagesToSections(currentPages),
          };
        });
        setHasPendingEmptyPage(false);
        return;
      }

      if (activeId === overId) return;

      setLayoutSchema((prev) => {
        const currentPages = splitSectionsIntoPages(
          prev.sections,
          hasPendingEmptyPage
        );
        const sourcePageIdx = findPageIndexForId(activeId, currentPages);
        const targetPageIdx = findPageIndexForId(overId, currentPages);

        if (sourcePageIdx === -1 || targetPageIdx === -1) return prev;

        if (sourcePageIdx === targetPageIdx) {
          const page = currentPages[sourcePageIdx];
          const oldIdx = page.sections.findIndex((s) => s.id === activeId);
          const newIdx = page.sections.findIndex((s) => s.id === overId);
          if (oldIdx !== -1 && newIdx !== -1 && oldIdx !== newIdx) {
            page.sections = arrayMove(page.sections, oldIdx, newIdx);
            return {
              ...prev,
              sections: flattenPagesToSections(currentPages),
            };
          }
          return prev;
        }

        const sourcePage = currentPages[sourcePageIdx];
        const targetPage = currentPages[targetPageIdx];
        const activeIdx = sourcePage.sections.findIndex(
          (s) => s.id === activeId
        );
        if (activeIdx === -1) return prev;

        const [movedSection] = sourcePage.sections.splice(activeIdx, 1);
        const overIdx = targetPage.sections.findIndex((s) => s.id === overId);
        const insertIdx = overIdx >= 0 ? overIdx : targetPage.sections.length;
        targetPage.sections.splice(insertIdx, 0, movedSection);

        if (hasPendingEmptyPage && targetPageIdx === currentPages.length - 1) {
          setHasPendingEmptyPage(false);
        }

        return {
          ...prev,
          sections: flattenPagesToSections(currentPages),
        };
      });
    },
    [findPageIndexForId, hasPendingEmptyPage]
  );

  const handleDragCancel = useCallback(() => {
    setActiveDragId(null);
  }, []);

  const handleMergePageWithPrevious = useCallback(
    (pageIndex: number) => {
      if (pageIndex <= 0) return;
      if (hasPendingEmptyPage && pageIndex === pages.length - 1) {
        setHasPendingEmptyPage(false);
        return;
      }
      setLayoutSchema((prev) => {
        const currentPages = splitSectionsIntoPages(prev.sections, false);
        if (pageIndex >= currentPages.length) return prev;
        currentPages[pageIndex - 1].sections.push(
          ...currentPages[pageIndex].sections
        );
        currentPages.splice(pageIndex, 1);
        return {
          ...prev,
          sections: flattenPagesToSections(currentPages),
        };
      });
    },
    [hasPendingEmptyPage, pages.length]
  );

  const handleAddEmptyPage = useCallback(() => {
    if (!hasPendingEmptyPage) {
      setHasPendingEmptyPage(true);
    }
  }, [hasPendingEmptyPage]);

  // ==========================================
  // Section CRUD & Expand/Collapse Handlers
  // ==========================================
  const updateSectionBlock = useCallback((updated: CandidateSectionBlock) => {
    setLayoutSchema((prev) => ({
      ...prev,
      sections: prev.sections.map((sec) =>
        sec.id === updated.id ? updated : sec
      ),
    }));
  }, []);

  const updateSectionTitle = useCallback((sectionId: string, title: string) => {
    setLayoutSchema((prev) => ({
      ...prev,
      sections: prev.sections.map((sec) =>
        sec.id === sectionId ? { ...sec, title } : sec
      ),
    }));
  }, []);

  const removeSection = useCallback((sectionId: string) => {
    setLayoutSchema((prev) => {
      const remaining = prev.sections.filter((sec) => sec.id !== sectionId);
      const cleaned = flattenPagesToSections(
        splitSectionsIntoPages(remaining, false)
      );
      return {
        ...prev,
        sections: cleaned,
      };
    });
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      next.delete(sectionId);
      return next;
    });
  }, []);

  const addStandardSection = useCallback(
    (option: StandardSectionOption) => {
      const newBlock = option.createBlock(activeLanguage);
      setLayoutSchema((prev) => ({
        ...prev,
        sections: [...prev.sections, newBlock],
      }));
      setExpandedSectionIds((prev) => new Set(prev).add(newBlock.id));
      setIsAddSectionOpen(false);
    },
    [activeLanguage]
  );

  const addCustomSection = useCallback(() => {
    const newBlock = createCustomSectionBlock(activeLanguage);
    setLayoutSchema((prev) => ({
      ...prev,
      sections: [...prev.sections, newBlock],
    }));
    setExpandedSectionIds((prev) => new Set(prev).add(newBlock.id));
    setIsAddSectionOpen(false);
  }, [activeLanguage]);

  const toggleSectionExpanded = useCallback((sectionId: string) => {
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) {
        next.delete(sectionId);
      } else {
        next.add(sectionId);
      }
      return next;
    });
  }, []);

  const expandAllSections = useCallback(() => {
    setLayoutSchema((prev) => {
      const allIds = prev.sections
        .filter((s) => s.type !== "pagebreak")
        .map((s) => s.id)
        .filter(Boolean);
      setExpandedSectionIds(new Set(allIds));
      return prev;
    });
  }, []);

  const collapseAllSections = useCallback(() => {
    setExpandedSectionIds(new Set());
  }, []);

  // Candidate Details Handlers
  const handleUpdateFullName = useCallback((name: string) => {
    hasEditedHeaderRef.current = true;
    setLayoutSchema((prev) => ({ ...prev, full_name: name }));
  }, []);

  const handleUpdateJobTitle = useCallback((title: string) => {
    hasEditedHeaderRef.current = true;
    setLayoutSchema((prev) => ({ ...prev, job_title: title }));
  }, []);

  const handleApplySuggestedJobTitle = useCallback(() => {
    if (suggestedJobTitle) {
      hasEditedHeaderRef.current = true;
      setLayoutSchema((prev) => ({ ...prev, job_title: suggestedJobTitle }));
    }
  }, [suggestedJobTitle]);

  const handleUpdateContactInfo = useCallback(
    (field: keyof CandidateContactInfo, value: string) => {
      hasEditedHeaderRef.current = true;
      setLayoutSchema((prev) => ({
        ...prev,
        contact_info: {
          ...(prev.contact_info || {}),
          [field]: value || null,
        },
      }));
    },
    []
  );

  const handleToggleHeaderExpand = useCallback(() => {
    setIsHeaderExpanded((prev) => !prev);
  }, []);

  const handleTargetElementClick = useCallback(
    (targetId: string) => {
      if (mobileTab === "preview") {
        setMobileTab("edit");
      }

      if (leftPanelMode === "style") {
        setLeftPanelMode("data");
      }

      let sectionId: string | undefined;
      if (targetId.startsWith("header:")) {
        setIsHeaderExpanded(true);
      } else if (targetId.startsWith("section-")) {
        const parts = targetId.split(":");
        if (parts.length > 1) {
          sectionId = parts[1];
          setExpandedSectionIds((prev) => {
            const next = new Set(prev);
            next.add(sectionId!);
            return next;
          });
        }
      }

      setTimeout(() => {
        requestAnimationFrame(() => {
          let el = document.querySelector(
            `[data-cv-field="${targetId}"]`
          ) as HTMLElement | null;
          if (!el && sectionId) {
            el = document.querySelector(
              `[data-cv-section-id="${sectionId}"]`
            ) as HTMLElement | null;
          }

          if (!el) return;

          el.scrollIntoView({ behavior: "smooth", block: "center" });

          const inputEl = (
            el.matches("input, textarea")
              ? el
              : el.querySelector("input, textarea")
          ) as HTMLInputElement | HTMLTextAreaElement | null;

          if (inputEl) {
            inputEl.focus();
            const pulseClasses = [
              "ring-2",
              "ring-brand-500",
              "ring-offset-2",
              "dark:ring-offset-neutral-900",
            ];
            inputEl.classList.add(...pulseClasses);
            setTimeout(() => {
              inputEl.classList.remove(...pulseClasses);
            }, 1500);
          }
        });
      }, 60);
    },
    [mobileTab, leftPanelMode]
  );

  const renderSectionForm = (sec: CandidateSectionBlock) => {
    switch (sec.type) {
      case "summary":
        return (
          <SummarySectionForm
            block={sec as SummarySectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "skills":
        return (
          <SkillsSectionForm
            block={sec as SkillsSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "experience":
        return (
          <ExperienceSectionForm
            block={sec as ExperienceSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "projects":
        return (
          <ProjectsSectionForm
            block={sec as ProjectsSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "education":
        return (
          <EducationSectionForm
            block={sec as EducationSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "certificates":
        return (
          <CertificatesSectionForm
            block={sec as CertificatesSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "languages":
        return (
          <LanguagesSectionForm
            block={sec as LanguagesSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "trainings":
        return (
          <TrainingsSectionForm
            block={sec as TrainingsSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "achievements":
        return (
          <AchievementsSectionForm
            block={sec as AchievementsSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "interests":
        return (
          <InterestsSectionForm
            block={sec as InterestsSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      case "clause":
        return (
          <ClauseSectionForm
            block={sec as ClauseSectionBlock}
            onChange={updateSectionBlock}
          />
        );
      default:
        return (
          <CustomSectionForm
            block={sec as CustomSectionBlock}
            onChange={updateSectionBlock}
          />
        );
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-background dark:bg-neutral-950 overflow-hidden">
      {/* Top Navbar */}
      <header className="border-b border-slate-200/80 dark:border-transparent bg-white/95 dark:bg-neutral-900/95 px-5 py-3 shrink-0 flex items-center justify-between gap-4 shadow-none backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            size="sm"
            variant="ghost"
            onClick={onBack}
            className="text-xs h-8 text-slate-600 dark:text-neutral-400 dark:hover:text-white rounded-xl shrink-0"
          >
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            {backLabel}
          </Button>

          <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800 shrink-0" />

          <div className="min-w-0 flex-1">{headerTitleSlot}</div>
        </div>

        {/* Center / Right controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          {headerControlsSlot}

          <ThemeToggle />

          {/* Mobile Edit/Preview Tabs (visible < lg) */}
          <div className="flex lg:hidden bg-stone-100 dark:bg-neutral-950 rounded-xl p-0.5 border border-slate-200/80 dark:border-transparent">
            <button
              type="button"
              onClick={() => setMobileTab("edit")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mobileTab === "edit"
                  ? "bg-white text-slate-900 dark:bg-neutral-800 dark:text-white"
                  : "bg-transparent text-slate-600 dark:bg-neutral-950 dark:text-neutral-400"
              }`}
            >
              Edycja
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("preview")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mobileTab === "preview"
                  ? "bg-white text-slate-900 dark:bg-neutral-800 dark:text-white"
                  : "bg-transparent text-slate-600 dark:bg-neutral-950 dark:text-neutral-400"
              }`}
            >
              Podgląd
            </button>
          </div>

          {saveSuccess && (
            <span className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-transparent">
              <Check className="h-3.5 w-3.5" />
              Zapisano
            </span>
          )}

          <Button
            size="sm"
            variant="primary"
            onClick={handleSave}
            isLoading={isSaving}
            className="text-xs h-8 rounded-xl font-semibold"
          >
            <Save className="h-3.5 w-3.5 mr-1.5" />
            {saveLabel}
          </Button>

          <Button
            size="sm"
            variant="success"
            onClick={handleExportPdf}
            isLoading={isExportingPdf}
            className="text-xs h-8 rounded-xl font-bold"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            PDF
          </Button>
        </div>
      </header>

      {/* Main Split-View Workspace */}
      <div
        ref={workspaceContainerRef}
        style={
          isDesktop
            ? ({ "--split-ratio": `${splitRatio}%` } as React.CSSProperties)
            : undefined
        }
        className={`flex-1 flex flex-col lg:flex-row overflow-hidden relative ${
          isDraggingSplitter ? "select-none" : ""
        }`}
      >
        {/* Left Pane: Dynamic Block-Level Form Editor & Page Layout */}
        <div
          style={isDesktop ? { width: "var(--split-ratio, 50%)" } : undefined}
          className={`h-full overflow-y-auto p-4 sm:p-6 space-y-5 ${
            mobileTab === "preview" ? "hidden lg:block" : "block"
          } ${isDraggingSplitter ? "pointer-events-none select-none" : ""}`}
        >
          {/* Segmented Mode Switcher: Content & Layout vs Styling */}
          <div className="flex items-center bg-stone-100 dark:bg-neutral-900 p-1 rounded-xl border border-slate-200/80 dark:border-transparent shadow-none">
            <button
              type="button"
              onClick={() => setLeftPanelMode("data")}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                leftPanelMode === "data"
                  ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                  : "bg-transparent dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
              }`}
            >
              <FileText className="h-4 w-4" />
              <span>Treść i układ stron</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftPanelMode("style")}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                leftPanelMode === "style"
                  ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                  : "bg-transparent dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
              }`}
            >
              <Palette className="h-4 w-4" />
              <span>Stylizacja</span>
            </button>
          </div>

          {leftPanelMode === "style" ? (
            <CVStylePanel
              styling={layoutSchema.styling || DEFAULT_CV_STYLING}
              onChange={(newStyling) =>
                setLayoutSchema((prev) => ({
                  ...prev,
                  styling: newStyling,
                }))
              }
            />
          ) : (
            <>
              {/* Candidate Full Name and Contact Info (Memoized) */}
              <CVHeaderCard
                fullName={layoutSchema.full_name}
                jobTitle={layoutSchema.job_title}
                contactInfo={layoutSchema.contact_info || null}
                suggestedJobTitle={suggestedJobTitle}
                isExpanded={isHeaderExpanded}
                onToggleExpand={handleToggleHeaderExpand}
                onUpdateFullName={handleUpdateFullName}
                onUpdateJobTitle={handleUpdateJobTitle}
                onApplySuggestedJobTitle={handleApplySuggestedJobTitle}
                onUpdateContactInfo={handleUpdateContactInfo}
              />

              {/* Sections Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
                    Sekcje i podział na strony ({totalContentSections})
                  </span>
                  <p className="text-[11px] text-slate-400 dark:text-neutral-500">
                    Chwyć uchwyt po lewej, aby zmienić kolejność lub przenieść sekcję na inną stronę.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={expandAllSections}
                    className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                  >
                    Rozwiń wszystkie
                  </button>
                  <span className="text-slate-300 dark:text-neutral-700">•</span>
                  <button
                    type="button"
                    onClick={collapseAllSections}
                    className="text-xs font-semibold text-slate-500 dark:text-neutral-400 hover:underline cursor-pointer"
                  >
                    Zwiń wszystkie
                  </button>
                </div>
              </div>

              {/* Page-Grouped Draggable Section Lists */}
              <DndContext
                sensors={sensors}
                collisionDetection={closestCorners}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
              >
                <div className="space-y-5">
                  {pages.map((page, pageIndex) => (
                    <CVPageContainer
                      key={page.id}
                      page={page}
                      pageIndex={pageIndex}
                      totalPages={pages.length}
                      isDraggingAny={activeDragId !== null}
                      onMergeWithPrevious={handleMergePageWithPrevious}
                    >
                      {page.sections.map((sec) => {
                        const isCustomOrOther =
                          sec.type === "custom" ||
                          ![
                            "summary",
                            "skills",
                            "experience",
                            "projects",
                            "education",
                            "certificates",
                            "clause",
                          ].includes(sec.type);

                        return (
                          <CVSectionCard
                            key={sec.id}
                            id={sec.id}
                            type={sec.type}
                            title={sec.title}
                            summaryLabel={getSectionSummaryLabel(sec)}
                            isExpanded={expandedSectionIds.has(sec.id)}
                            canRefine={Boolean(onRefineBlock) && sec.type !== "clause"}
                            canRemove={allowRemoveAnySection || isCustomOrOther}
                            onToggleExpand={toggleSectionExpanded}
                            onUpdateTitle={updateSectionTitle}
                            onRefine={openRefineModal}
                            onRemove={removeSection}
                          >
                            {renderSectionForm(sec)}
                          </CVSectionCard>
                        );
                      })}
                    </CVPageContainer>
                  ))}

                  {/* Drop zone / button to add a new page */}
                  {!hasPendingEmptyPage && (
                    <NewPageDropZone
                      nextPageNumber={pages.length + 1}
                      isDraggingAny={activeDragId !== null}
                      onAddEmptyPage={handleAddEmptyPage}
                    />
                  )}
                </div>

                {/* Compact Floating Overlay while Dragging */}
                <DragOverlay>
                  {activeDraggedSection ? (
                    <div className="rounded-2xl border border-brand-400/70 dark:border-brand-500/50 bg-white dark:bg-neutral-900 px-4 py-3.5 shadow-xl flex items-center gap-2.5 cursor-grabbing">
                      <GripVertical className="h-4 w-4 text-brand-500 shrink-0" />
                      {getSectionIcon(activeDraggedSection.type)}
                      <span className="font-semibold text-sm text-slate-900 dark:text-neutral-100 truncate">
                        {activeDraggedSection.title || activeDraggedSection.id}
                      </span>
                      {getSectionSummaryLabel(activeDraggedSection) && (
                        <span className="ml-auto inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 shrink-0">
                          {getSectionSummaryLabel(activeDraggedSection)}
                        </span>
                      )}
                    </div>
                  ) : null}
                </DragOverlay>
              </DndContext>

              {/* Add Section Picker (Standard Missing Sections + Custom Section) */}
              <div className="pt-1 pb-6 space-y-3">
                {!isAddSectionOpen ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsAddSectionOpen(true)}
                    className="rounded-2xl border-dashed border-slate-300 dark:border-neutral-800 dark:bg-neutral-900/60 hover:border-brand-500 dark:hover:border-brand-400 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50/40 dark:hover:bg-neutral-900 py-3 text-xs font-semibold w-full shadow-none"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1.5" />
                    Dodaj sekcję do CV
                  </Button>
                ) : (
                  <div className="rounded-2xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-5 sm:p-6 space-y-3.5 kf-panel-glow shadow-none">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-200">
                          Wybierz sekcję do dodania
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
                          Nowa sekcja zostanie dodana na końcu ostatniej strony i automatycznie rozwinięta.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsAddSectionOpen(false)}
                        className="h-8 w-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                        aria-label="Zamknij wybór sekcji"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {missingStandardSections.map((opt) => (
                        <button
                          key={opt.type}
                          type="button"
                          onClick={() => addStandardSection(opt)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200/80 dark:border-transparent bg-stone-50 hover:bg-brand-50 hover:border-brand-300 hover:text-brand-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          {getSectionIcon(opt.type)}
                          <span>{opt.label}</span>
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={addCustomSection}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-dashed border-brand-300 dark:border-brand-500/40 bg-brand-50/50 hover:bg-brand-100/70 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-900/50 transition-colors cursor-pointer"
                      >
                        <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                        <span>Własna sekcja</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Draggable Splitter Bar (desktop only) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-valuenow={splitRatio}
          aria-label="Zmień szerokość paneli"
          onMouseDown={handleSplitterMouseDown}
          className={`hidden lg:flex w-2 shrink-0 items-center justify-center cursor-col-resize hover:bg-brand-500/15 active:bg-brand-500/25 transition-colors z-20 group select-none border-x border-slate-200/60 dark:border-transparent bg-stone-100/70 dark:bg-neutral-900/70 ${
            isDraggingSplitter
              ? "bg-brand-500/20 dark:bg-brand-900/40 ring-1 ring-brand-500/30"
              : ""
          }`}
          title="Przeciągnij, aby zmienić szerokość paneli"
        >
          <div
            className={`w-0.5 h-12 rounded-full transition-colors ${
              isDraggingSplitter
                ? "bg-brand-600 dark:bg-brand-400"
                : "bg-slate-300 dark:bg-neutral-700 group-hover:bg-brand-500 dark:group-hover:bg-brand-400"
            }`}
          />
        </div>

        {/* Right Pane: Live Typst SVG Preview */}
        <div
          style={
            isDesktop
              ? { width: "calc(100% - var(--split-ratio, 50%))" }
              : undefined
          }
          className={`w-full h-full overflow-hidden ${
            mobileTab === "edit" ? "hidden lg:block" : "block"
          } ${isDraggingSplitter ? "pointer-events-none select-none" : ""}`}
        >
          <CVLivePreview
            layoutSchema={debouncedLayoutSchema}
            jobOfferId={jobOfferId}
            language={activeLanguage}
            onElementClick={handleTargetElementClick}
          />
        </div>
      </div>

      {/* Inline AI Refinement Modal (only when onRefineBlock is provided) */}
      {onRefineBlock && refiningBlockId && (
        <Modal
          isOpen={!!refiningBlockId}
          onClose={() => setRefiningBlockId(null)}
          title="Udoskonal sekcję za pomocą AI"
          description={`Wprowadź polecenie lub wybierz szybką akcję dla sekcji „${
            layoutSchema.sections.find((s) => s.id === refiningBlockId)?.title ||
            refiningBlockId
          }”`}
          maxWidth="md"
        >
          <div className="space-y-4">
            {refinementError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-transparent p-3 text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{refinementError}</span>
              </div>
            )}

            {/* Quick Action Pills */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-neutral-400 uppercase tracking-wider">
                Szybkie modyfikacje
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  "Skróć i uczyń bardziej zwięzłym",
                  "Zmień nacisk na umiejętności DevOps i chmurę",
                  "Przeformułuj osiągnięcia z mierzalnymi metrykami",
                  "Dostosuj słownictwo bezpośrednio pod ofertę pracy",
                ].map((action, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setRefinementInstruction(action)}
                    className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200 hover:bg-brand-50 hover:border-brand-300 dark:hover:bg-neutral-700 text-left transition-colors cursor-pointer shadow-none"
                  >
                    {action}
                  </button>
                ))}
              </div>
            </div>

            <Textarea
              label="Twoja własna instrukcja dla AI"
              value={refinementInstruction}
              onChange={(e) => setRefinementInstruction(e.target.value)}
              placeholder="np. Podkreśl doświadczenie w architekturze mikroserwisowej i usuń wzmianki o starszych technologiach..."
              rows={3}
            />

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-neutral-800">
              <Button
                variant="outline"
                onClick={() => setRefiningBlockId(null)}
                disabled={isRefining}
                className="rounded-xl"
              >
                Anuluj
              </Button>
              <Button
                variant="primary"
                onClick={() => executeBlockRefinement()}
                isLoading={isRefining}
                className="rounded-xl font-semibold"
              >
                <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                Zastosuj udoskonalenie AI
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
