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
  AlertTriangle,
  FileText,
  Palette,
  Plus,
  Download,
  GripVertical,
  X,
  Target,
  ArrowRight,
  RotateCcw,
  Loader2,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { useDebounce } from "../../hooks/useDebounce";
import type {
  CVLayoutSchema,
  CVRefineBlockResponse,
  CVRefineTurn,
  CVSectionFallbackWarning,
  CVVisualAuditResponse,
  CandidateContactInfo,
  CandidateProfileRead,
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
import { toAnchorRect, useConfirm, useToast } from "../ui/FeedbackProvider";
import { Textarea } from "../ui/Textarea";
import { Modal } from "../ui/Modal";
import { CVLivePreview } from "./CVLivePreview";
import { CVStylePanel, DEFAULT_CV_STYLING } from "./CVStylePanel";
import { CVMatchAndAuditPanel } from "./CVMatchAndAuditPanel";
import { KBAddSectionModal } from "./KBAddSectionModal";
import { KBSectionImportModal } from "./KBSectionImportModal";
import { KBContactImportModal } from "./KBContactImportModal";
import {
  computeContactFieldDiffs,
  prepareClonedKBSectionForCV,
  type ContactFieldDiff,
  type ContactFieldKey,
} from "./kbImportUtils";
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
  type SectionFocusTarget,
} from "./sections";
import { getSectionIcon } from "./sections/CVSectionCard";

const QUICK_ACTIONS_BY_SECTION: Record<string, string[]> = {
  summary: [
    "Skróć do 2–3 konkretnych zdań bez ogólników",
    "Mocniej podkreśl dopasowanie do wymagań oferty",
    "Użyj bardziej technicznego, konkretnego języka",
  ],
  skills: [
    "Uporządkuj priorytetowo pod kluczowe wymagania oferty",
    "Zgrupuj umiejętności w bardziej przejrzyste kategorie",
    "Wyselekcjonuj najważniejsze technologie pod to stanowisko",
  ],
  experience: [
    "Przeformułuj punkty w metodzie XYZ (efekt i kontekst)",
    "Skróć opisy i usuń zbędne powtórzenia",
    "Uwypuklij technologie i odpowiedzialności z oferty pracy",
  ],
  projects: [
    "Opisz jako sales pitch + zwięzły technical overview (wartość i architektura)",
    "Podkreśl architekturę i technologie pasujące do oferty",
    "Skondensuj opis i usuń zbędne detale implementacyjne",
  ],
  default: [
    "Skróć i uczyń bardziej zwięzłym",
    "Dostosuj słownictwo bezpośrednio pod ofertę pracy",
    "Popraw styl, konkretność i klarowność wypowiedzi",
  ],
};

function formatMovedSectionsBadge(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) return "1 sekcja";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} sekcje`;
  }
  return `${count} sekcji`;
}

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
  /** Primary save button label (used only when autoSave is false; default: "Zapisz") */
  saveLabel?: string;
  /** Enable debounced automatic saving and hide the manual save button (default: true) */
  autoSave?: boolean;
  /** Optional external dependency key (e.g. preset title/language) that also triggers auto-save */
  autoSaveKey?: string;
  /** Save handler; return false to suppress the "Zapisano" indicator (e.g. validation failure) */
  onSave: (layoutSchema: CVLayoutSchema) => Promise<boolean | void>;
  /** Optional inline AI block refinement handler; hides AI controls when omitted */
  onRefineBlock?: (
    blockId: string,
    instruction: string,
    currentBlock: CandidateSectionBlock | null,
    options?: {
      previewOnly?: boolean;
      itemIndex?: number | null;
      conversationHistory?: CVRefineTurn[];
    }
  ) => Promise<CVRefineBlockResponse>;
  /** Optional multimodal PDF recruiter audit handler */
  onRunVisualAudit?: (layoutSchema: CVLayoutSchema) => Promise<CVVisualAuditResponse>;
  /** Optional list of AI sections that fell back to baseline knowledge base or preset */
  generationWarnings?: CVSectionFallbackWarning[];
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
  autoSave = true,
  autoSaveKey = "",
  onSave,
  onRefineBlock,
  onRunVisualAudit,
  generationWarnings = [],
  allowRemoveAnySection = true,
  prefillCandidate,
}) => {
  const toast = useToast();
  const confirm = useConfirm();
  const [isFallbackAlertDismissed, setIsFallbackAlertDismissed] = useState(false);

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
        prefillCandidate.fullName &&
        (!prev.full_name || prev.full_name === "Jan Kowalski")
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

  // Left Panel Mode: "data" (Content & Page Layout), "style" (Typography/Margins), or "match" (Match & Audit)
  const [leftPanelMode, setLeftPanelMode] = useState<"data" | "style" | "match">(
    "data"
  );
  const showMatchTab = Boolean(onRunVisualAudit);

  // 2-Level Navigation State (Level 1 = section overview, Level 2 = focused section editor)
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [sectionFocusTarget, setSectionFocusTarget] =
    useState<SectionFocusTarget | null>(null);
  const focusTokenRef = useRef<number>(1);
  const leftScrollPaneRef = useRef<HTMLDivElement>(null);

  // Header & Contact Info inline accordion on Level 1 (collapsed by default)
  const [isHeaderExpanded, setIsHeaderExpanded] = useState<boolean>(false);
  const [isAddSectionOpen, setIsAddSectionOpen] = useState<boolean>(false);

  // Knowledge Base Import State (shared across Level 1, Level 2 & Contact Header)
  const [kbProfile, setKbProfile] = useState<CandidateProfileRead | null>(null);
  const [isLoadingKB, setIsLoadingKB] = useState<boolean>(false);
  const [kbError, setKbError] = useState<string | null>(null);
  const [kbImportSectionId, setKbImportSectionId] = useState<string | null>(
    null
  );
  const [contactImportDiffs, setContactImportDiffs] = useState<
    ContactFieldDiff[] | null
  >(null);

  // Multi-select state on Level 1 (Ctrl/Cmd + click, Shift + click)
  const [selectedSectionIds, setSelectedSectionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [lastSelectedSectionId, setLastSelectedSectionId] = useState<
    string | null
  >(null);

  // Pending empty page created by clicking "Dodaj Stronę N" before a section is dropped into it
  const [hasPendingEmptyPage, setHasPendingEmptyPage] = useState<boolean>(false);

  // Active dragged section ID(s) for DragOverlay & group drag
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [activeDragIds, setActiveDragIds] = useState<string[]>([]);
  const activeDragIdsRef = useRef<string[]>([]);

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Refs for race-free debounced auto-save
  const layoutSchemaRef = useRef<CVLayoutSchema>(layoutSchema);
  layoutSchemaRef.current = layoutSchema;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const autoSaveKeyRef = useRef(autoSaveKey);
  autoSaveKeyRef.current = autoSaveKey;
  const lastSavedSnapshotRef = useRef<string>(
    `${autoSaveKey}::${JSON.stringify(layoutSchema)}`
  );
  const isSavingRef = useRef(false);
  const queuedSaveRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Inline AI Refinement Modal State
  const [refiningBlockId, setRefiningBlockId] = useState<string | null>(null);
  const [refinementInstruction, setRefinementInstruction] = useState("");
  const [refinementItemIndex, setRefinementItemIndex] = useState<number | null>(
    null
  );
  const [refinementPreview, setRefinementPreview] = useState<{
    originalBlock: CandidateSectionBlock;
    proposedBlock: CandidateSectionBlock;
    explanation: string | null;
  } | null>(null);
  const [refinementTypstSvgs, setRefinementTypstSvgs] = useState<{
    before: string[];
    after: string[];
  } | null>(null);
  const [isCompilingRefinePreview, setIsCompilingRefinePreview] =
    useState(false);
  const [refinementHistory, setRefinementHistory] = useState<CVRefineTurn[]>([]);
  const [isRefining, setIsRefining] = useState(false);
  const [refinementError, setRefinementError] = useState<string | null>(null);

  // Reset left pane scroll to top when switching between Level 1 & Level 2
  useEffect(() => {
    if (leftScrollPaneRef.current) {
      leftScrollPaneRef.current.scrollTop = 0;
    }
  }, [activeSectionId, leftPanelMode]);

  // Clear multi-select on Escape
  useEffect(() => {
    if (selectedSectionIds.size === 0) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedSectionIds(new Set());
        setLastSelectedSectionId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedSectionIds.size]);

  // Compile section-only Typst SVGs for Before & After diff preview whenever proposal updates
  useEffect(() => {
    if (!refinementPreview) {
      setRefinementTypstSvgs(null);
      setIsCompilingRefinePreview(false);
      return;
    }

    let cancelled = false;
    setIsCompilingRefinePreview(true);

    const buildSectionLayout = (block: CandidateSectionBlock): CVLayoutSchema => ({
      ...layoutSchema,
      sections: [block],
    });

    Promise.all([
      api.cv.preview({
        sections: [refinementPreview.originalBlock.id],
        job_offer_id: jobOfferId,
        language: layoutSchema.language || "pl",
        layout_schema: buildSectionLayout(refinementPreview.originalBlock),
        section_only: true,
      }),
      api.cv.preview({
        sections: [refinementPreview.proposedBlock.id],
        job_offer_id: jobOfferId,
        language: layoutSchema.language || "pl",
        layout_schema: buildSectionLayout(refinementPreview.proposedBlock),
        section_only: true,
      }),
    ])
      .then(([beforeRes, afterRes]) => {
        if (!cancelled) {
          setRefinementTypstSvgs({
            before: beforeRes.svg_pages,
            after: afterRes.svg_pages,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRefinementTypstSvgs(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsCompilingRefinePreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refinementPreview, layoutSchema, jobOfferId]);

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

  // Splitter mouse dragging with requestAnimationFrame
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

  const performSave = useCallback(
    async (
      schemaToSave: CVLayoutSchema,
      silentToast = false
    ): Promise<boolean> => {
      const snapshot = `${autoSaveKeyRef.current}::${JSON.stringify(
        schemaToSave
      )}`;
      if (isSavingRef.current) {
        queuedSaveRef.current = true;
        return true;
      }

      try {
        isSavingRef.current = true;
        setIsSaving(true);
        setSaveError(false);

        const result = await onSaveRef.current(schemaToSave);
        if (result !== false) {
          lastSavedSnapshotRef.current = snapshot;
          setSaveSuccess(true);
          if (saveSuccessTimerRef.current !== null) {
            clearTimeout(saveSuccessTimerRef.current);
          }
          saveSuccessTimerRef.current = setTimeout(() => {
            setSaveSuccess(false);
            saveSuccessTimerRef.current = null;
          }, 2500);
          return true;
        }
        return false;
      } catch {
        setSaveError(true);
        if (!silentToast) {
          toast.error("Błąd podczas zapisywania zmian.");
        }
        return false;
      } finally {
        isSavingRef.current = false;
        setIsSaving(false);
        if (queuedSaveRef.current) {
          queuedSaveRef.current = false;
          const latestSnapshot = `${autoSaveKeyRef.current}::${JSON.stringify(
            layoutSchemaRef.current
          )}`;
          if (latestSnapshot !== lastSavedSnapshotRef.current) {
            void performSave(layoutSchemaRef.current, silentToast);
          }
        }
      }
    },
    [toast]
  );

  const handleSave = useCallback(async () => {
    await performSave(layoutSchemaRef.current, false);
  }, [performSave]);

  // Debounced automatic saving whenever layoutSchema or autoSaveKey changes
  useEffect(() => {
    if (!autoSave) return;
    const currentSnapshot = `${autoSaveKey}::${JSON.stringify(layoutSchema)}`;
    if (currentSnapshot === lastSavedSnapshotRef.current) return;

    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      void performSave(layoutSchemaRef.current, true);
    }, 800);

    return () => {
      if (autoSaveTimerRef.current !== null) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [autoSave, autoSaveKey, layoutSchema, performSave]);

  // Flush pending unsaved changes on unmount (e.g. version switch)
  useEffect(() => {
    return () => {
      if (saveSuccessTimerRef.current !== null) {
        clearTimeout(saveSuccessTimerRef.current);
      }
      if (!autoSave) return;
      const latestSnapshot = `${autoSaveKeyRef.current}::${JSON.stringify(
        layoutSchemaRef.current
      )}`;
      if (
        latestSnapshot !== lastSavedSnapshotRef.current &&
        !isSavingRef.current
      ) {
        void onSaveRef.current(layoutSchemaRef.current);
      }
    };
  }, [autoSave]);

  const handleBack = useCallback(async () => {
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (autoSave) {
      const latestSnapshot = `${autoSaveKeyRef.current}::${JSON.stringify(
        layoutSchemaRef.current
      )}`;
      if (latestSnapshot !== lastSavedSnapshotRef.current) {
        await performSave(layoutSchemaRef.current, true);
      }
    }
    onBack();
  }, [autoSave, onBack, performSave]);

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
  const openRefineModal = useCallback(
    (blockId: string, initialInstruction = "") => {
      setRefiningBlockId(blockId);
      setRefinementInstruction(initialInstruction);
      setRefinementItemIndex(null);
      setRefinementPreview(null);
      setRefinementHistory([]);
      setRefinementError(null);
    },
    []
  );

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

      const savedBlock =
        layoutSchema.sections.find((s) => s.id === refiningBlockId) || null;
      const baseBlock = refinementPreview?.proposedBlock || savedBlock;
      if (!savedBlock || !baseBlock) return;

      const res = await onRefineBlock(
        refiningBlockId,
        finalInstruction,
        baseBlock,
        {
          previewOnly: true,
          itemIndex: refinementItemIndex,
          conversationHistory: refinementHistory,
        }
      );

      setRefinementPreview({
        originalBlock: savedBlock,
        proposedBlock: res.refined_block,
        explanation: res.change_explanation ?? null,
      });
      setRefinementHistory((prev) => [
        ...prev.slice(-4),
        {
          instruction: finalInstruction.trim(),
          change_summary: res.change_explanation || "Zaktualizowano treść sekcji.",
        },
      ]);
      setRefinementInstruction("");
    } catch {
      setRefinementError(
        "Błąd podczas udoskonalania sekcji przez AI. Spróbuj ponownie z inną instrukcją."
      );
    } finally {
      setIsRefining(false);
    }
  };

  const applyRefinementPreview = async () => {
    if (!refiningBlockId || !refinementPreview) return;
    const nextLayout: CVLayoutSchema = {
      ...layoutSchema,
      sections: layoutSchema.sections.map((sec) =>
        sec.id === refiningBlockId ? refinementPreview.proposedBlock : sec
      ),
    };
    setLayoutSchema(nextLayout);
    setRefiningBlockId(null);
    setRefinementPreview(null);
    setRefinementHistory([]);
    await performSave(nextLayout, false);
  };

  // ==========================================
  // Page-Grouped Sections, Multi-Select & Drag-and-Drop
  // ==========================================
  const pages = useMemo(
    () => splitSectionsIntoPages(layoutSchema.sections, hasPendingEmptyPage),
    [layoutSchema.sections, hasPendingEmptyPage]
  );

  const orderedContentSectionIds = useMemo(
    () =>
      layoutSchema.sections
        .filter((s) => s.type !== "pagebreak")
        .map((s) => s.id),
    [layoutSchema.sections]
  );

  const totalContentSections = orderedContentSectionIds.length;

  const activeSection = useMemo(
    () =>
      activeSectionId
        ? layoutSchema.sections.find(
            (s) => s.id === activeSectionId && s.type !== "pagebreak"
          ) ?? null
        : null,
    [activeSectionId, layoutSchema.sections]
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

  const activeDragIdSet = useMemo(() => new Set(activeDragIds), [activeDragIds]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 3 },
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

  const handleTileSelectOrOpen = useCallback(
    (sectionId: string, event: React.MouseEvent<HTMLElement>) => {
      if (event.shiftKey) {
        event.preventDefault();
        if (lastSelectedSectionId) {
          const startIdx = orderedContentSectionIds.indexOf(
            lastSelectedSectionId
          );
          const endIdx = orderedContentSectionIds.indexOf(sectionId);
          if (startIdx !== -1 && endIdx !== -1) {
            const [from, to] =
              startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            const range = orderedContentSectionIds.slice(from, to + 1);
            setSelectedSectionIds((prev) => {
              const next = new Set(event.ctrlKey || event.metaKey ? prev : []);
              range.forEach((id) => next.add(id));
              return next;
            });
            return;
          }
        }
        setSelectedSectionIds(new Set([sectionId]));
        setLastSelectedSectionId(sectionId);
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        setSelectedSectionIds((prev) => {
          const next = new Set(prev);
          if (next.has(sectionId)) {
            next.delete(sectionId);
          } else {
            next.add(sectionId);
          }
          return next;
        });
        setLastSelectedSectionId(sectionId);
        return;
      }

      // Plain click -> open Level 2 editor for this section
      setSelectedSectionIds(new Set());
      setLastSelectedSectionId(null);
      setSectionFocusTarget(null);
      setActiveSectionId(sectionId);
    },
    [lastSelectedSectionId, orderedContentSectionIds]
  );

  const handleOpenSectionByKeyboard = useCallback((sectionId: string) => {
    setSelectedSectionIds(new Set());
    setLastSelectedSectionId(null);
    setSectionFocusTarget(null);
    setActiveSectionId(sectionId);
  }, []);

  const handleLevel1BackgroundClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (selectedSectionIds.size === 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-cv-section-id]")) return;
      setSelectedSectionIds(new Set());
      setLastSelectedSectionId(null);
    },
    [selectedSectionIds.size]
  );

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const draggedId = String(event.active.id);
      let idsToMove: string[];

      if (selectedSectionIds.has(draggedId) && selectedSectionIds.size > 1) {
        idsToMove = orderedContentSectionIds.filter((id) =>
          selectedSectionIds.has(id)
        );
      } else {
        idsToMove = [draggedId];
        if (!selectedSectionIds.has(draggedId) && selectedSectionIds.size > 0) {
          setSelectedSectionIds(new Set());
          setLastSelectedSectionId(null);
        }
      }

      activeDragIdsRef.current = idsToMove;
      setActiveDragId(draggedId);
      setActiveDragIds(idsToMove);
    },
    [orderedContentSectionIds, selectedSectionIds]
  );

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      // For multi-select group drag, commit atomically on DragEnd to avoid layout jitter
      if (activeDragIdsRef.current.length > 1) return;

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
      const draggedId = String(active.id);
      const idsToMove =
        activeDragIdsRef.current.length > 0
          ? activeDragIdsRef.current
          : [draggedId];

      activeDragIdsRef.current = [];
      setActiveDragId(null);
      setActiveDragIds([]);

      if (!over) return;

      const overId = String(over.id);

      // Dropping onto "Add new page" drop zone (single or multi-select)
      if (overId === NEW_PAGE_DROP_ID) {
        setLayoutSchema((prev) => {
          const currentPages = splitSectionsIntoPages(
            prev.sections,
            hasPendingEmptyPage
          );
          const idSet = new Set(idsToMove);

          // Avoid creating a new page if the moved items already constitute the entire last page
          const lastPage = currentPages[currentPages.length - 1];
          if (
            lastPage &&
            lastPage.sections.length === idsToMove.length &&
            lastPage.sections.every((s) => idSet.has(s.id))
          ) {
            return prev;
          }

          const movedMap = new Map<string, CandidateSectionBlock>();
          for (const page of currentPages) {
            page.sections = page.sections.filter((sec) => {
              if (idSet.has(sec.id)) {
                movedMap.set(sec.id, sec);
                return false;
              }
              return true;
            });
          }

          const movedSections = idsToMove
            .map((id) => movedMap.get(id))
            .filter((s): s is CandidateSectionBlock => Boolean(s));
          if (movedSections.length === 0) return prev;

          currentPages.push({
            id: `cv-page-${currentPages.length}`,
            pageNumber: currentPages.length + 1,
            sections: movedSections,
          });

          return {
            ...prev,
            sections: flattenPagesToSections(currentPages),
          };
        });
        setHasPendingEmptyPage(false);
        return;
      }

      // Multi-select group drop onto a page or section
      if (idsToMove.length > 1) {
        const idSet = new Set(idsToMove);
        if (idSet.has(overId)) return;

        setLayoutSchema((prev) => {
          const currentPages = splitSectionsIntoPages(
            prev.sections,
            hasPendingEmptyPage
          );
          const targetPageIdx = findPageIndexForId(overId, currentPages);
          if (targetPageIdx === -1) return prev;

          const sourcePageIdx = findPageIndexForId(draggedId, currentPages);
          const flatContentIds = prev.sections
            .filter((s) => s.type !== "pagebreak")
            .map((s) => s.id);
          const activeFlatIdx = flatContentIds.indexOf(draggedId);
          const overFlatIdx = flatContentIds.indexOf(overId);
          const isMovingDownSamePage =
            sourcePageIdx === targetPageIdx &&
            activeFlatIdx !== -1 &&
            overFlatIdx !== -1 &&
            activeFlatIdx < overFlatIdx;

          const movedMap = new Map<string, CandidateSectionBlock>();
          for (const page of currentPages) {
            page.sections = page.sections.filter((sec) => {
              if (idSet.has(sec.id)) {
                movedMap.set(sec.id, sec);
                return false;
              }
              return true;
            });
          }

          const movedSections = idsToMove
            .map((id) => movedMap.get(id))
            .filter((s): s is CandidateSectionBlock => Boolean(s));
          if (movedSections.length === 0) return prev;

          const targetPage = currentPages[targetPageIdx];
          const overIdx = targetPage.sections.findIndex((s) => s.id === overId);
          const insertIdx =
            overIdx === -1
              ? targetPage.sections.length
              : isMovingDownSamePage
                ? overIdx + 1
                : overIdx;

          targetPage.sections.splice(insertIdx, 0, ...movedSections);

          if (
            hasPendingEmptyPage &&
            targetPageIdx === currentPages.length - 1
          ) {
            setHasPendingEmptyPage(false);
          }

          return {
            ...prev,
            sections: flattenPagesToSections(currentPages),
          };
        });
        return;
      }

      // Single-item drop
      if (draggedId === overId) return;

      setLayoutSchema((prev) => {
        const currentPages = splitSectionsIntoPages(
          prev.sections,
          hasPendingEmptyPage
        );
        const sourcePageIdx = findPageIndexForId(draggedId, currentPages);
        const targetPageIdx = findPageIndexForId(overId, currentPages);

        if (sourcePageIdx === -1 || targetPageIdx === -1) return prev;

        if (sourcePageIdx === targetPageIdx) {
          const page = currentPages[sourcePageIdx];
          const oldIdx = page.sections.findIndex((s) => s.id === draggedId);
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
          (s) => s.id === draggedId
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
    activeDragIdsRef.current = [];
    setActiveDragId(null);
    setActiveDragIds([]);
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
  // Section CRUD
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

  const removeSection = useCallback(
    async (sectionId: string, anchorEl: HTMLElement | null = null) => {
      const target = layoutSchemaRef.current.sections.find(
        (s) => s.id === sectionId
      );
      const sectionLabel = target?.title?.trim() || sectionId;

      const ok = await confirm({
        title: "Usunąć sekcję?",
        description: `Czy na pewno chcesz usunąć całą sekcję „${sectionLabel}” z tego CV?`,
        confirmLabel: "Usuń sekcję",
        cancelLabel: "Anuluj",
        variant: "destructive",
        anchorRect: toAnchorRect(anchorEl),
      });

      if (!ok) return;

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
      setSelectedSectionIds((prev) => {
        if (!prev.has(sectionId)) return prev;
        const next = new Set(prev);
        next.delete(sectionId);
        return next;
      });
      setActiveSectionId((prev) => (prev === sectionId ? null : prev));
    },
    [confirm]
  );

  const addStandardSection = useCallback(
    (option: StandardSectionOption) => {
      const newBlock = option.createBlock(activeLanguage);
      setLayoutSchema((prev) => ({
        ...prev,
        sections: [...prev.sections, newBlock],
      }));
      setIsAddSectionOpen(false);
      setSectionFocusTarget(null);
      setActiveSectionId(newBlock.id);
    },
    [activeLanguage]
  );

  const addCustomSection = useCallback(() => {
    const newBlock = createCustomSectionBlock(activeLanguage);
    setLayoutSchema((prev) => ({
      ...prev,
      sections: [...prev.sections, newBlock],
    }));
    setIsAddSectionOpen(false);
    setSectionFocusTarget(null);
    setActiveSectionId(newBlock.id);
  }, [activeLanguage]);

  // ==========================================
  // Knowledge Base Fetching & Independent Cloning
  // ==========================================
  const fetchKBProfile = useCallback(async (): Promise<CandidateProfileRead | null> => {
    try {
      setIsLoadingKB(true);
      setKbError(null);
      const profile = await api.candidate.get();
      setKbProfile(profile);
      return profile;
    } catch (err: unknown) {
      const message =
        err instanceof ApiError
          ? err.status === 404
            ? "Baza wiedzy nie została jeszcze utworzona."
            : err.detail
          : "Nie udało się połączyć z bazą wiedzy.";
      setKbError(message);
      return null;
    } finally {
      setIsLoadingKB(false);
    }
  }, []);

  const showImportToast = useCallback(
    (baseMessage: string) => {
      if (activeLanguage === "en") {
        const suffix = onRefineBlock
          ? " CV jest w języku angielskim — możesz przetłumaczyć sekcję przyciskiem „AI”."
          : " CV jest w języku angielskim — pamiętaj o ewentualnym przetłumaczeniu treści.";
        toast.success(`${baseMessage}${suffix}`);
      } else {
        toast.success(baseMessage);
      }
    },
    [activeLanguage, onRefineBlock, toast]
  );

  const handleOpenAddSectionModal = useCallback(() => {
    setIsAddSectionOpen(true);
    void fetchKBProfile();
  }, [fetchKBProfile]);

  const handleAddSectionFromKB = useCallback(
    (kbSection: CandidateSectionBlock) => {
      const existingIds = new Set(
        layoutSchemaRef.current.sections.map((s) => s.id)
      );
      const cloned = prepareClonedKBSectionForCV(kbSection, existingIds);
      setLayoutSchema((prev) => ({
        ...prev,
        sections: [...prev.sections, cloned],
      }));
      setIsAddSectionOpen(false);
      setSectionFocusTarget(null);
      setActiveSectionId(cloned.id);
      showImportToast(
        `Dodano sekcję „${cloned.title || cloned.id}” z bazy wiedzy.`
      );
    },
    [showImportToast]
  );

  const handleOpenKBSectionImport = useCallback(
    (sectionId: string) => {
      setKbImportSectionId(sectionId);
      void fetchKBProfile();
    },
    [fetchKBProfile]
  );

  const handleApplyKBSectionImport = useCallback(
    (updatedSection: CandidateSectionBlock, summaryText: string) => {
      updateSectionBlock(updatedSection);
      setKbImportSectionId(null);
      showImportToast(summaryText);
    },
    [showImportToast, updateSectionBlock]
  );

  const applyContactKeysFromDiffs = useCallback(
    (diffs: ContactFieldDiff[], selectedKeys: ContactFieldKey[]) => {
      const keySet = new Set(selectedKeys);
      const toApply = diffs.filter((d) => keySet.has(d.key));
      if (toApply.length === 0) return;

      hasEditedHeaderRef.current = true;
      setLayoutSchema((prev) => {
        let nextFullName = prev.full_name;
        const nextContact: CandidateContactInfo = {
          ...(prev.contact_info || {}),
        };

        for (const item of toApply) {
          if (item.key === "full_name") {
            nextFullName = item.kbValue;
          } else {
            nextContact[item.key] = item.kbValue;
          }
        }

        return {
          ...prev,
          full_name: nextFullName,
          contact_info: nextContact,
        };
      });

      toast.success(
        `Uzupełniono dane kontaktowe z bazy wiedzy (${toApply.length}).`
      );
    },
    [toast]
  );

  const handleImportContactFromKB = useCallback(async () => {
    const profile = await fetchKBProfile();
    if (!profile) {
      toast.error("Nie udało się wczytać danych kontaktowych z bazy wiedzy.");
      return;
    }

    const current = layoutSchemaRef.current;
    const diffs = computeContactFieldDiffs(
      current.full_name,
      current.contact_info,
      profile
    );

    if (diffs.length === 0) {
      toast.info("Dane kontaktowe w CV są już zgodne z bazą wiedzy.");
      return;
    }

    const hasConflicts = diffs.some((d) => d.isConflict);
    if (!hasConflicts) {
      applyContactKeysFromDiffs(
        diffs,
        diffs.map((d) => d.key)
      );
      return;
    }

    setContactImportDiffs(diffs);
  }, [applyContactKeysFromDiffs, fetchKBProfile, toast]);

  const kbImportTargetSection = useMemo(
    () =>
      kbImportSectionId
        ? layoutSchema.sections.find(
            (s) => s.id === kbImportSectionId && s.type !== "pagebreak"
          ) ?? null
        : null,
    [kbImportSectionId, layoutSchema.sections]
  );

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

  // Click-to-jump from A4 SVG preview
  const handleTargetElementClick = useCallback(
    (targetId: string) => {
      if (mobileTab === "preview") {
        setMobileTab("edit");
      }

      if (leftPanelMode !== "data") {
        setLeftPanelMode("data");
      }

      let sectionId: string | undefined;
      if (targetId.startsWith("header:")) {
        setActiveSectionId(null);
        setIsHeaderExpanded(true);
      } else if (targetId.startsWith("section-")) {
        const parts = targetId.split(":");
        if (parts.length > 1) {
          sectionId = parts[1];
          setActiveSectionId(sectionId);

          if (parts[0] === "section-item" && parts.length > 2) {
            const parsedIndex = parseInt(parts[2], 10);
            if (!Number.isNaN(parsedIndex) && parsedIndex >= 0) {
              setSectionFocusTarget({
                itemIndex: parsedIndex,
                token: focusTokenRef.current++,
              });
            }
          } else {
            setSectionFocusTarget(null);
          }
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
      }, 90);
    },
    [mobileTab, leftPanelMode]
  );

  const isSectionRemovable = useCallback(
    (sec: CandidateSectionBlock) => {
      if (allowRemoveAnySection) return true;
      return (
        sec.type === "custom" ||
        ![
          "summary",
          "skills",
          "experience",
          "projects",
          "education",
          "certificates",
          "clause",
        ].includes(sec.type)
      );
    },
    [allowRemoveAnySection]
  );

  const renderSectionForm = (sec: CandidateSectionBlock) => {
    const openSectionKBImport = () => handleOpenKBSectionImport(sec.id);

    switch (sec.type) {
      case "summary":
        return (
          <SummarySectionForm
            key={sec.id}
            block={sec as SummarySectionBlock}
            onChange={updateSectionBlock}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "skills":
        return (
          <SkillsSectionForm
            key={sec.id}
            block={sec as SkillsSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "experience":
        return (
          <ExperienceSectionForm
            key={sec.id}
            block={sec as ExperienceSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "projects":
        return (
          <ProjectsSectionForm
            key={sec.id}
            block={sec as ProjectsSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "education":
        return (
          <EducationSectionForm
            key={sec.id}
            block={sec as EducationSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "certificates":
        return (
          <CertificatesSectionForm
            key={sec.id}
            block={sec as CertificatesSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "languages":
        return (
          <LanguagesSectionForm
            key={sec.id}
            block={sec as LanguagesSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "trainings":
        return (
          <TrainingsSectionForm
            key={sec.id}
            block={sec as TrainingsSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "achievements":
        return (
          <AchievementsSectionForm
            key={sec.id}
            block={sec as AchievementsSectionBlock}
            onChange={updateSectionBlock}
            focusTarget={sectionFocusTarget}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "interests":
        return (
          <InterestsSectionForm
            key={sec.id}
            block={sec as InterestsSectionBlock}
            onChange={updateSectionBlock}
            onImportFromKB={openSectionKBImport}
          />
        );
      case "clause":
        return (
          <ClauseSectionForm
            key={sec.id}
            block={sec as ClauseSectionBlock}
            onChange={updateSectionBlock}
            onImportFromKB={openSectionKBImport}
          />
        );
      default:
        return (
          <CustomSectionForm
            key={sec.id}
            block={sec as CustomSectionBlock}
            onChange={updateSectionBlock}
            onImportFromKB={openSectionKBImport}
          />
        );
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-background dark:bg-neutral-950 overflow-hidden">
      {/* Top Navbar */}
      <header className="border-b border-slate-200/80 dark:border-transparent bg-white/95 dark:bg-neutral-900/95 px-4 sm:px-5 py-2.5 shrink-0 flex items-center justify-between gap-3 shadow-none backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            size="sm"
            variant="ghost"
            onClick={handleBack}
            className="text-xs h-8 text-slate-600 dark:text-neutral-400 dark:hover:text-white rounded-xl shrink-0"
          >
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            {backLabel}
          </Button>

          <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800 shrink-0" />

          <div className="min-w-0 flex-1">{headerTitleSlot}</div>
        </div>

        {/* Center / Right controls */}
        <div className="flex items-center gap-2 shrink-0">
          {headerControlsSlot}

          {/* Persistent Discreet Auto-Save Status */}
          {autoSave ? (
            isSaving ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 bg-stone-100 px-2.5 py-1 rounded-full border border-stone-200/70 dark:bg-neutral-800 dark:text-neutral-300 dark:border-transparent whitespace-nowrap">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600 dark:text-brand-400" />
                Zapisywanie…
              </span>
            ) : saveError ? (
              <button
                type="button"
                onClick={handleSave}
                className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-full border border-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50 dark:border-transparent transition-colors cursor-pointer whitespace-nowrap"
              >
                <AlertCircle className="h-3.5 w-3.5" />
                Błąd zapisu — Ponów
              </button>
            ) : (
              <span
                className={`hidden sm:inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full border transition-colors whitespace-nowrap select-none ${
                  saveSuccess
                    ? "text-emerald-700 bg-emerald-50 border-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-transparent"
                    : "text-slate-500 bg-stone-100/80 border-stone-200/60 dark:bg-neutral-800/80 dark:text-neutral-400 dark:border-transparent"
                }`}
                title="Zmiany są zapisywane automatycznie"
              >
                <Check
                  className={`h-3.5 w-3.5 ${
                    saveSuccess
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-emerald-600/80 dark:text-emerald-400/80"
                  }`}
                />
                Zapisano
              </span>
            )
          ) : (
            <>
              {saveSuccess && (
                <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-transparent whitespace-nowrap">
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
            </>
          )}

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
        {/* Left Pane: Pinned Header (Tabs + Level 2 Section Bar) + Scrollable Content */}
        <div
          style={isDesktop ? { width: "var(--split-ratio, 50%)" } : undefined}
          className={`h-full flex flex-col overflow-hidden isolate ${
            mobileTab === "preview" ? "hidden lg:flex" : "flex"
          } ${isDraggingSplitter ? "pointer-events-none select-none" : ""}`}
        >
          {/* Pinned Top Bar of Left Pane */}
          <div className="shrink-0 bg-background/95 dark:bg-neutral-950/95 backdrop-blur-sm border-b border-slate-200/70 dark:border-neutral-800/80 px-4 sm:px-5 py-2.5 space-y-2.5 z-10">
            {/* Segmented Mode Switcher: Content & Layout vs Styling vs Match & Audit */}
            <div className="flex items-center bg-stone-100 dark:bg-neutral-900 p-1 rounded-xl border border-slate-200/80 dark:border-transparent shadow-none">
              <button
                type="button"
                onClick={() => setLeftPanelMode("data")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                  leftPanelMode === "data"
                    ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                    : "bg-transparent dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
                }`}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Treść i układ</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftPanelMode("style")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                  leftPanelMode === "style"
                    ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                    : "bg-transparent dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
                }`}
              >
                <Palette className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Stylizacja</span>
              </button>
              {showMatchTab && (
                <button
                  type="button"
                  onClick={() => setLeftPanelMode("match")}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                    leftPanelMode === "match"
                      ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                      : "bg-transparent dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
                  }`}
                >
                  <Target className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Audyt AI</span>
                </button>
              )}
            </div>

            {/* Minimalist Level 2 Focused Section Header */}
            {leftPanelMode === "data" && activeSection && (
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSectionId(null);
                    setSectionFocusTarget(null);
                  }}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-300 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Wszystkie sekcje</span>
                </button>

                <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800 shrink-0" />

                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {getSectionIcon(activeSection.type)}
                  <input
                    type="text"
                    data-cv-field={`section-title:${activeSection.id}`}
                    value={activeSection.title || ""}
                    onChange={(e) =>
                      updateSectionTitle(activeSection.id, e.target.value)
                    }
                    aria-label="Nazwa sekcji"
                    placeholder="Nazwa sekcji..."
                    className="h-8 min-w-0 flex-1 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-neutral-800 bg-transparent focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 px-2 text-sm font-bold text-slate-900 dark:text-white outline-none focus:outline-none transition-colors"
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {Boolean(onRefineBlock) && activeSection.type !== "clause" && (
                    <button
                      type="button"
                      onClick={() => openRefineModal(activeSection.id)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-brand-600 dark:text-brand-400 bg-brand-50/80 hover:bg-brand-100 dark:bg-brand-950/45 dark:hover:bg-brand-900/55 border border-brand-200/70 dark:border-transparent transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                      title="Udoskonal treść tej sekcji z pomocą AI"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>AI</span>
                    </button>
                  )}

                  {isSectionRemovable(activeSection) && (
                    <button
                      type="button"
                      onClick={(e) =>
                        void removeSection(activeSection.id, e.currentTarget)
                      }
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
                      title="Usuń sekcję"
                      aria-label="Usuń sekcję"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Scrollable Body of Left Pane */}
          <div
            ref={leftScrollPaneRef}
            onClick={
              leftPanelMode === "data" && !activeSection
                ? handleLevel1BackgroundClick
                : undefined
            }
            className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5 space-y-3.5"
          >
            {leftPanelMode === "match" && showMatchTab ? (
              <CVMatchAndAuditPanel
                onRunVisualAudit={
                  onRunVisualAudit
                    ? () => onRunVisualAudit(layoutSchema)
                    : undefined
                }
                availableSectionIds={orderedContentSectionIds}
                onRefineWithSuggestion={(sectionId, suggestedInstruction) => {
                  setLeftPanelMode("data");
                  setActiveSectionId(sectionId);
                  openRefineModal(sectionId, suggestedInstruction);
                }}
              />
            ) : leftPanelMode === "style" ? (
              <CVStylePanel
                styling={layoutSchema.styling || DEFAULT_CV_STYLING}
                onChange={(newStyling) =>
                  setLayoutSchema((prev) => ({
                    ...prev,
                    styling: newStyling,
                  }))
                }
              />
            ) : activeSection ? (
              /* Level 2: Focused Single-Section Editor */
              <div
                data-cv-section-id={activeSection.id}
                className="pb-6"
              >
                {renderSectionForm(activeSection)}
              </div>
            ) : (
              /* Level 1: Header + Section Overview with Pages & Multi-Select Drag & Drop */
              <>
                {/* AI Generation Fallback Warning Alert */}
                {generationWarnings.length > 0 && !isFallbackAlertDismissed && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-200/90 dark:border-transparent bg-amber-50/95 dark:bg-amber-950/35 p-4 space-y-2.5 text-amber-950 dark:text-amber-100 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5 min-w-0">
                          <h3 className="text-xs font-bold text-amber-950 dark:text-amber-100">
                            {generationWarnings.every(
                              (w) =>
                                w.reason === "llm_error" ||
                                w.reason === "validation_error"
                            )
                              ? "Model AI nie wygenerował wybranych sekcji CV"
                              : "Część sekcji nie została wygenerowana przez AI"}
                          </h3>
                          <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200/85">
                            Dla poniższych sekcji użyto danych z bazy wiedzy lub
                            presetu bazowego. Możesz je poprawić ręcznie albo z AI.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsFallbackAlertDismissed(true)}
                        aria-label="Zamknij ostrzeżenie"
                        title="Zamknij ostrzeżenie"
                        className="p-1 rounded-lg text-amber-700 hover:text-amber-950 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:text-amber-100 dark:hover:bg-amber-900/50 transition-colors shrink-0 cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <ul className="divide-y divide-amber-200/70 dark:divide-amber-800/40 border-t border-amber-200/70 dark:border-amber-800/40">
                      {generationWarnings.map((warning) => {
                        const matchingSection = layoutSchema.sections.find(
                          (s) => s.id === warning.section_id
                        );
                        const canQuickRefine =
                          Boolean(onRefineBlock) &&
                          Boolean(matchingSection) &&
                          matchingSection?.type !== "clause";

                        return (
                          <li
                            key={warning.section_id}
                            className="py-2 first:pt-2 last:pb-0 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                                {warning.section_title}
                              </div>
                              <p className="text-[11px] leading-snug text-amber-800/95 dark:text-amber-200/80">
                                {warning.message}
                              </p>
                            </div>
                            {canQuickRefine && (
                              <button
                                type="button"
                                onClick={() =>
                                  openRefineModal(warning.section_id)
                                }
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-amber-300/80 text-amber-900 hover:bg-amber-100/80 dark:bg-amber-900/50 dark:border-transparent dark:text-amber-100 dark:hover:bg-amber-800/70 transition-colors shrink-0 cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300 shrink-0" />
                                <span>Wygeneruj z AI</span>
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {/* Candidate Header & Contact Info (Edited directly on Level 1) */}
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
                  onImportFromKB={() => void handleImportContactFromKB()}
                  isLoadingKB={isLoadingKB}
                />

                {/* Compact Sections List Heading */}
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5 pt-0.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                    Sekcje i strony ({totalContentSections})
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                    Kliknij, aby edytować • Ctrl/Shift + klik zaznacza wiele
                  </span>
                </div>

                {/* Page-Grouped Draggable Section Tiles */}
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCorners}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDragEnd={handleDragEnd}
                  onDragCancel={handleDragCancel}
                >
                  <div className="space-y-3.5">
                    {pages.map((page, pageIndex) => (
                      <CVPageContainer
                        key={page.id}
                        page={page}
                        pageIndex={pageIndex}
                        totalPages={pages.length}
                        isDraggingAny={activeDragId !== null}
                        onMergeWithPrevious={handleMergePageWithPrevious}
                      >
                        {page.sections.map((sec) => (
                          <CVSectionCard
                            key={sec.id}
                            id={sec.id}
                            type={sec.type}
                            title={sec.title}
                            summaryLabel={getSectionSummaryLabel(sec)}
                            isSelected={selectedSectionIds.has(sec.id)}
                            isGroupedDragGhost={
                              activeDragIds.length > 1 &&
                              activeDragIdSet.has(sec.id)
                            }
                            canRefine={
                              Boolean(onRefineBlock) && sec.type !== "clause"
                            }
                            canRemove={isSectionRemovable(sec)}
                            onSelectOrOpen={handleTileSelectOrOpen}
                            onOpenByKeyboard={handleOpenSectionByKeyboard}
                            onRefine={openRefineModal}
                            onRemove={removeSection}
                          />
                        ))}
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

                  {/* Compact Floating Overlay while Dragging (supports multi-select badge) */}
                  <DragOverlay dropAnimation={null}>
                    {activeDraggedSection ? (
                      <div className="relative">
                        {activeDragIds.length > 1 && (
                          <div className="absolute inset-0 translate-x-1 translate-y-1 rounded-xl border border-brand-400/50 bg-brand-50/70 dark:bg-brand-950/60 dark:border-brand-500/40 pointer-events-none" />
                        )}
                        <div className="relative rounded-xl border border-brand-500/70 dark:border-brand-500/60 bg-white dark:bg-neutral-900 px-3 py-2.5 shadow-xl flex items-center gap-2 cursor-grabbing">
                          <GripVertical className="h-4 w-4 text-brand-500 shrink-0" />
                          {getSectionIcon(activeDraggedSection.type)}
                          <span className="font-semibold text-sm text-slate-900 dark:text-neutral-100 truncate">
                            {activeDraggedSection.title ||
                              activeDraggedSection.id}
                          </span>
                          {activeDragIds.length > 1 ? (
                            <span className="ml-auto inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-brand-600 text-white shrink-0">
                              Przenoszenie{" "}
                              {formatMovedSectionsBadge(activeDragIds.length)}
                            </span>
                          ) : getSectionSummaryLabel(activeDraggedSection) ? (
                            <span className="ml-auto inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300 shrink-0">
                              {getSectionSummaryLabel(activeDraggedSection)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </DragOverlay>
                </DndContext>

                {/* Add Section Trigger (Opens unified KB + Empty Templates Modal) */}
                <div className="pt-0.5 pb-5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleOpenAddSectionModal}
                    className="rounded-xl border-dashed border-slate-300 dark:border-neutral-800 dark:bg-neutral-900/60 hover:border-brand-500 dark:hover:border-brand-400 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-brand-50/40 dark:hover:bg-neutral-900 py-2.5 text-xs font-semibold w-full shadow-none"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1.5" />
                    Dodaj sekcję do CV
                  </Button>
                </div>
              </>
            )}
          </div>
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
          className={`w-full h-full overflow-hidden isolate [contain:layout_paint_style] ${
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

      {/* Unified Level 1 Add Section Modal (KB + Empty Templates) */}
      <KBAddSectionModal
        isOpen={isAddSectionOpen}
        onClose={() => setIsAddSectionOpen(false)}
        existingSections={layoutSchema.sections}
        missingStandardSections={missingStandardSections}
        kbProfile={kbProfile}
        isLoadingKB={isLoadingKB}
        kbError={kbError}
        onRetryKB={() => void fetchKBProfile()}
        onAddFromKB={handleAddSectionFromKB}
        onAddStandardEmpty={addStandardSection}
        onAddCustomEmpty={addCustomSection}
      />

      {/* Level 2 Section Import Modal (Items / Categories / Text from KB) */}
      <KBSectionImportModal
        isOpen={Boolean(kbImportTargetSection)}
        onClose={() => setKbImportSectionId(null)}
        targetSection={kbImportTargetSection}
        kbProfile={kbProfile}
        isLoadingKB={isLoadingKB}
        kbError={kbError}
        onRetryKB={() => void fetchKBProfile()}
        onApplyImport={handleApplyKBSectionImport}
      />

      {/* Header Contact Conflict Resolution Modal */}
      <KBContactImportModal
        isOpen={Boolean(contactImportDiffs)}
        onClose={() => setContactImportDiffs(null)}
        diffs={contactImportDiffs ?? []}
        onApply={(selectedKeys) => {
          if (contactImportDiffs) {
            applyContactKeysFromDiffs(contactImportDiffs, selectedKeys);
          }
          setContactImportDiffs(null);
        }}
      />

      {/* Inline AI Refinement Modal with Contextual Actions, Entry Scope & Diff Preview */}
      {onRefineBlock &&
        refiningBlockId &&
        (() => {
          const activeBlock = layoutSchema.sections.find(
            (s) => s.id === refiningBlockId
          );
          const quickActions =
            (activeBlock && QUICK_ACTIONS_BY_SECTION[activeBlock.type]) ||
            QUICK_ACTIONS_BY_SECTION.default;
          const selectableItems: { index: number; label: string }[] =
            activeBlock?.type === "experience" && "items" in activeBlock
              ? activeBlock.items.map((it, idx) => ({
                  index: idx,
                  label:
                    typeof it === "string"
                      ? it
                      : `${it.position} — ${it.company}`,
                }))
              : activeBlock?.type === "projects" && "items" in activeBlock
                ? activeBlock.items.map((it, idx) => ({
                    index: idx,
                    label: typeof it === "string" ? it : it.name,
                  }))
                : [];

          return (
            <Modal
              isOpen={!!refiningBlockId}
              onClose={() => {
                if (!isRefining) {
                  setRefiningBlockId(null);
                  setRefinementPreview(null);
                }
              }}
              title="Udoskonal sekcję za pomocą AI"
              description={`Wprowadź polecenie lub wybierz szybką akcję dla sekcji „${
                activeBlock?.title || refiningBlockId
              }”`}
              maxWidth={refinementPreview ? "5xl" : "md"}
            >
              <div className="space-y-4">
                {refinementError && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-transparent p-3 text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{refinementError}</span>
                  </div>
                )}

                {/* Optional single-item scope selector for experience / projects */}
                {selectableItems.length > 1 && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 dark:text-neutral-400 uppercase tracking-wider">
                      Zakres poprawki
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRefinementItemIndex(null)}
                        className={`text-xs px-2.5 py-1 rounded-xl border transition-colors cursor-pointer ${
                          refinementItemIndex === null
                            ? "bg-brand-600 text-white border-brand-600 dark:bg-brand-600 dark:border-transparent"
                            : "bg-stone-50 text-slate-700 border-slate-200 dark:bg-neutral-800 dark:text-neutral-200 dark:border-transparent hover:bg-brand-50 dark:hover:bg-neutral-700"
                        }`}
                      >
                        Cała sekcja
                      </button>
                      {selectableItems.map((entry) => (
                        <button
                          key={entry.index}
                          type="button"
                          onClick={() => setRefinementItemIndex(entry.index)}
                          className={`text-xs px-2.5 py-1 rounded-xl border transition-colors cursor-pointer max-w-[220px] truncate ${
                            refinementItemIndex === entry.index
                              ? "bg-brand-600 text-white border-brand-600 dark:bg-brand-600 dark:border-transparent"
                              : "bg-stone-50 text-slate-700 border-slate-200 dark:bg-neutral-800 dark:text-neutral-200 dark:border-transparent hover:bg-brand-50 dark:hover:bg-neutral-700"
                          }`}
                          title={entry.label}
                        >
                          {entry.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preview Diff Section */}
                {refinementPreview && (
                  <div className="space-y-3 pt-1">
                    {refinementPreview.explanation && (
                      <div className="rounded-xl bg-brand-50/70 dark:bg-brand-950/40 border border-brand-200/70 dark:border-transparent p-3 text-xs text-brand-900 dark:text-brand-200">
                        <span className="font-bold">Podsumowanie zmian AI: </span>
                        {refinementPreview.explanation}
                      </div>
                    )}

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                          Przed zmianą (podgląd Typst)
                        </span>
                        <div className="rounded-xl bg-white border border-stone-200/90 dark:border-transparent p-2.5 max-h-[300px] overflow-y-auto shadow-none">
                          {isCompilingRefinePreview ? (
                            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                              <span>Renderowanie sekcji w Typst...</span>
                            </div>
                          ) : refinementTypstSvgs?.before?.length ? (
                            <div className="space-y-2 [&_svg]:w-full [&_svg]:h-auto [&_svg]:block">
                              {refinementTypstSvgs.before.map((svg, idx) => (
                                <div
                                  key={idx}
                                  dangerouslySetInnerHTML={{ __html: svg }}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="py-6 text-center text-xs text-slate-400">
                              Nie udało się wyrenderować podglądu Typst.
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <ArrowRight className="h-3 w-3" />
                          Propozycja AI (podgląd Typst)
                        </span>
                        <div className="rounded-xl bg-white border-2 border-emerald-400/60 dark:border-emerald-500/40 p-2.5 max-h-[320px] overflow-y-auto shadow-none">
                          {isCompilingRefinePreview ? (
                            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                              <span>Renderowanie propozycji w Typst...</span>
                            </div>
                          ) : refinementTypstSvgs?.after?.length ? (
                            <div className="space-y-2 [&_svg]:w-full [&_svg]:h-auto [&_svg]:block">
                              {refinementTypstSvgs.after.map((svg, idx) => (
                                <div
                                  key={idx}
                                  dangerouslySetInnerHTML={{ __html: svg }}
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="py-6 text-center text-xs text-slate-400">
                              Nie udało się wyrenderować podglądu Typst.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Contextual Quick Action Pills */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-neutral-400 uppercase tracking-wider">
                    Szybkie modyfikacje
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {quickActions.map((action, idx) => (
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
                  label={
                    refinementPreview
                      ? "Doprecyzuj propozycję dalej (opcjonalnie)"
                      : "Twoja własna instrukcja dla AI"
                  }
                  value={refinementInstruction}
                  onChange={(e) => setRefinementInstruction(e.target.value)}
                  placeholder={
                    refinementPreview
                      ? "np. Skróć jeszcze drugi punkt i mocniej podkreśl FastAPI..."
                      : "np. Podkreśl doświadczenie w architekturze mikroserwisowej i usuń ogólniki..."
                  }
                  rows={refinementPreview ? 2 : 3}
                />

                <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-neutral-800">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setRefiningBlockId(null);
                      setRefinementPreview(null);
                    }}
                    disabled={isRefining}
                    className="rounded-xl"
                  >
                    {refinementPreview ? "Odrzuć" : "Anuluj"}
                  </Button>
                  {refinementPreview && (
                    <Button
                      variant="outline"
                      onClick={() => executeBlockRefinement()}
                      isLoading={isRefining}
                      disabled={!refinementInstruction.trim()}
                      className="rounded-xl"
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                      Doprecyzuj dalej
                    </Button>
                  )}
                  {refinementPreview ? (
                    <Button
                      variant="success"
                      onClick={applyRefinementPreview}
                      isLoading={isSaving}
                      disabled={isRefining}
                      className="rounded-xl font-semibold"
                    >
                      <Check className="h-3.5 w-3.5 mr-1.5" />
                      Zastosuj zmianę
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      onClick={() => executeBlockRefinement()}
                      isLoading={isRefining}
                      className="rounded-xl font-semibold"
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                      Podgląd propozycji AI
                    </Button>
                  )}
                </div>
              </div>
            </Modal>
          );
        })()}
    </div>
  );
};
