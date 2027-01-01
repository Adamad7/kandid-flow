import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  Search,
  Star,
} from "lucide-react";
import type {
  AchievementsSectionBlock,
  CandidateProfileRead,
  CandidateSectionBlock,
  CertificatesSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  EducationSectionBlock,
  ExperienceSectionBlock,
  InterestsSectionBlock,
  LanguagesSectionBlock,
  ProjectsSectionBlock,
  SkillCategoryItem,
  SkillsSectionBlock,
  SummarySectionBlock,
  TrainingsSectionBlock,
} from "../../types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import {
  findMatchingKBStandardSection,
  findMatchingSkillCategoryInCV,
  formatDateRange,
  getNonEmptyKBCustomSections,
  isAchievementInCV,
  isCertificateInCV,
  isCustomLineInCV,
  isEducationInCV,
  isExperienceInCV,
  isInterestInCV,
  isLanguageInCV,
  isProjectInCV,
  isSectionNonEmpty,
  isSkillTagInCV,
  isStandardSectionType,
  isTrainingInCV,
  mergeCustomIntoBlock,
  mergeInterestsIntoBlock,
  mergeListItemsIntoBlock,
  mergeSkillsIntoBlock,
  mergeTextIntoBlock,
  normalizeText,
  type KBImportMode,
} from "./kbImportUtils";

export interface KBSectionImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetSection: CandidateSectionBlock | null;
  kbProfile: CandidateProfileRead | null;
  isLoadingKB: boolean;
  kbError: string | null;
  onRetryKB: () => void;
  onApplyImport: (updatedSection: CandidateSectionBlock, summaryText: string) => void;
}

interface FlatListEntry {
  index: number;
  title: string;
  subtitle?: string;
  meta?: string;
  description?: string;
  tags?: string[];
  isFlagship?: boolean;
  isInCV: boolean;
  searchHaystack: string;
}

export const KBSectionImportModal: React.FC<KBSectionImportModalProps> = ({
  isOpen,
  onClose,
  targetSection,
  kbProfile,
  isLoadingKB,
  kbError,
  onRetryKB,
  onApplyImport,
}) => {
  const isTextSection =
    targetSection?.type === "summary" || targetSection?.type === "clause";
  const isSkillsSection = targetSection?.type === "skills";
  const isInterestsSection = targetSection?.type === "interests";
  const isCustomSection =
    Boolean(targetSection) &&
    targetSection!.type !== "pagebreak" &&
    !isStandardSectionType(targetSection!.type);

  const targetHasContent = useMemo(
    () => (targetSection ? isSectionNonEmpty(targetSection) : false),
    [targetSection]
  );

  // Mode: default replace for text sections, append for lists/tags/skills/custom
  const [mode, setMode] = useState<KBImportMode>("append");
  const [searchQuery, setSearchQuery] = useState("");

  // Selection state for standard list sections & interests
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
    () => new Set()
  );

  // 2-level selection state for skills: Map<categoryIndex, Set<skillIndex>>
  const [selectedSkillMap, setSelectedSkillMap] = useState<
    Map<number, Set<number>>
  >(() => new Map());

  // Custom section selection state
  const [selectedCustomId, setSelectedCustomId] = useState<string>("");
  const [includeCustomContent, setIncludeCustomContent] = useState<boolean>(true);
  const [selectedCustomLineIndices, setSelectedCustomLineIndices] = useState<
    Set<number>
  >(() => new Set());

  const kbCustomSections = useMemo<CustomSectionBlock[]>(() => {
    if (!kbProfile) return [];
    return getNonEmptyKBCustomSections(kbProfile.sections || []);
  }, [kbProfile]);

  const kbMatchingSection = useMemo<CandidateSectionBlock | null>(() => {
    if (!kbProfile || !targetSection) return null;
    if (isCustomSection) {
      return (
        kbCustomSections.find((s) => s.id === selectedCustomId) ??
        kbCustomSections[0] ??
        null
      );
    }
    return findMatchingKBStandardSection(
      kbProfile.sections || [],
      targetSection.type
    );
  }, [
    kbProfile,
    targetSection,
    isCustomSection,
    kbCustomSections,
    selectedCustomId,
  ]);

  // Reset modal controls when opened or when target section changes
  useEffect(() => {
    if (!isOpen || !targetSection) return;
    setMode(
      targetSection.type === "summary" || targetSection.type === "clause"
        ? "replace"
        : "append"
    );
    setSearchQuery("");
    setSelectedIndices(new Set());
    setSelectedSkillMap(new Map());
    if (kbCustomSections.length > 0) {
      const sameId = kbCustomSections.find((c) => c.id === targetSection.id);
      const initialCustom = sameId ?? kbCustomSections[0];
      setSelectedCustomId(initialCustom.id);
      setIncludeCustomContent(Boolean(initialCustom.content?.trim()));
      const cvItems =
        "items" in targetSection && Array.isArray(targetSection.items)
          ? (targetSection.items as string[])
          : [];
      const nonDupLines = new Set<number>();
      (initialCustom.items || []).forEach((line, idx) => {
        if (!isCustomLineInCV(line, cvItems)) {
          nonDupLines.add(idx);
        }
      });
      setSelectedCustomLineIndices(nonDupLines);
    } else {
      setSelectedCustomId("");
      setIncludeCustomContent(false);
      setSelectedCustomLineIndices(new Set());
    }
  }, [isOpen, targetSection, kbCustomSections]);

  // When user switches which KB custom section is active in the picker
  const handleSelectCustomSource = (secId: string) => {
    setSelectedCustomId(secId);
    const chosen = kbCustomSections.find((c) => c.id === secId);
    if (!chosen || !targetSection) return;
    setIncludeCustomContent(Boolean(chosen.content?.trim()));
    const cvItems =
      "items" in targetSection && Array.isArray(targetSection.items)
        ? (targetSection.items as string[])
        : [];
    const nonDupLines = new Set<number>();
    (chosen.items || []).forEach((line, idx) => {
      if (!isCustomLineInCV(line, cvItems)) {
        nonDupLines.add(idx);
      }
    });
    setSelectedCustomLineIndices(nonDupLines);
  };

  // Build normalized display entries for standard list sections
  const flatEntries = useMemo<FlatListEntry[]>(() => {
    if (!targetSection || !kbMatchingSection) return [];

    switch (targetSection.type) {
      case "projects": {
        const kbItems = (kbMatchingSection as ProjectsSectionBlock).items || [];
        const cvItems = (targetSection as ProjectsSectionBlock).items || [];
        return kbItems.map((proj, index) => ({
          index,
          title: proj.name || `Projekt #${index + 1}`,
          subtitle: proj.role || undefined,
          meta: formatDateRange(proj.start_date, proj.end_date) || undefined,
          description: proj.description || undefined,
          tags: proj.technologies || [],
          isFlagship: Boolean(proj.is_flagship),
          isInCV: isProjectInCV(proj, cvItems),
          searchHaystack: normalizeText(
            `${proj.name} ${proj.role} ${proj.description} ${(proj.technologies || []).join(" ")}`
          ),
        }));
      }
      case "experience": {
        const kbItems =
          (kbMatchingSection as ExperienceSectionBlock).items || [];
        const cvItems = (targetSection as ExperienceSectionBlock).items || [];
        return kbItems.map((exp, index) => {
          const highlightsCount = (exp.highlights || []).filter(Boolean).length;
          return {
            index,
            title: exp.position || `Stanowisko #${index + 1}`,
            subtitle: [exp.company, exp.location].filter(Boolean).join(" • ") || undefined,
            meta: formatDateRange(exp.start_date, exp.end_date) || undefined,
            description:
              exp.highlights && exp.highlights.length > 0
                ? `${exp.highlights[0]}${highlightsCount > 1 ? ` (+${highlightsCount - 1} pkt)` : ""}`
                : undefined,
            isInCV: isExperienceInCV(exp, cvItems),
            searchHaystack: normalizeText(
              `${exp.position} ${exp.company} ${exp.location} ${(exp.highlights || []).join(" ")}`
            ),
          };
        });
      }
      case "education": {
        const kbItems =
          (kbMatchingSection as EducationSectionBlock).items || [];
        const cvItems = (targetSection as EducationSectionBlock).items || [];
        return kbItems.map((edu, index) => ({
          index,
          title: edu.institution || `Edukacja #${index + 1}`,
          subtitle:
            [edu.degree, edu.field_of_study].filter(Boolean).join(" — ") ||
            undefined,
          meta: formatDateRange(edu.start_date, edu.end_date) || undefined,
          isInCV: isEducationInCV(edu, cvItems),
          searchHaystack: normalizeText(
            `${edu.institution} ${edu.degree} ${edu.field_of_study}`
          ),
        }));
      }
      case "certificates": {
        const kbItems =
          (kbMatchingSection as CertificatesSectionBlock).items || [];
        const cvItems = (targetSection as CertificatesSectionBlock).items || [];
        return kbItems.map((cert, index) => ({
          index,
          title: cert.name || `Certyfikat #${index + 1}`,
          subtitle: cert.issuer || undefined,
          meta: cert.issue_date || undefined,
          isInCV: isCertificateInCV(cert, cvItems),
          searchHaystack: normalizeText(`${cert.name} ${cert.issuer}`),
        }));
      }
      case "languages": {
        const kbItems =
          (kbMatchingSection as LanguagesSectionBlock).items || [];
        const cvItems = (targetSection as LanguagesSectionBlock).items || [];
        return kbItems.map((lang, index) => ({
          index,
          title: lang.name || `Język #${index + 1}`,
          subtitle: lang.level || undefined,
          isInCV: isLanguageInCV(lang, cvItems),
          searchHaystack: normalizeText(`${lang.name} ${lang.level}`),
        }));
      }
      case "trainings": {
        const kbItems =
          (kbMatchingSection as TrainingsSectionBlock).items || [];
        const cvItems = (targetSection as TrainingsSectionBlock).items || [];
        return kbItems.map((trn, index) => ({
          index,
          title: trn.name || `Szkolenie #${index + 1}`,
          subtitle: trn.organizer || undefined,
          meta: trn.date || undefined,
          description: trn.description || undefined,
          isInCV: isTrainingInCV(trn, cvItems),
          searchHaystack: normalizeText(
            `${trn.name} ${trn.organizer} ${trn.description}`
          ),
        }));
      }
      case "achievements": {
        const kbItems =
          (kbMatchingSection as AchievementsSectionBlock).items || [];
        const cvItems = (targetSection as AchievementsSectionBlock).items || [];
        return kbItems.map((ach, index) => ({
          index,
          title: ach.title || `Osiągnięcie #${index + 1}`,
          subtitle: ach.issuer || undefined,
          meta: ach.date || undefined,
          description: ach.description || undefined,
          isInCV: isAchievementInCV(ach, cvItems),
          searchHaystack: normalizeText(
            `${ach.title} ${ach.issuer} ${ach.description}`
          ),
        }));
      }
      default:
        return [];
    }
  }, [targetSection, kbMatchingSection]);

  const normalizedQuery = normalizeText(searchQuery);

  const filteredFlatEntries = useMemo(() => {
    if (!normalizedQuery) return flatEntries;
    return flatEntries.filter((e) => e.searchHaystack.includes(normalizedQuery));
  }, [flatEntries, normalizedQuery]);

  // Skills section data
  const kbSkillCategories = useMemo<SkillCategoryItem[]>(() => {
    if (!isSkillsSection || !kbMatchingSection) return [];
    return (kbMatchingSection as SkillsSectionBlock).items || [];
  }, [isSkillsSection, kbMatchingSection]);

  const cvSkillCategories = useMemo<SkillCategoryItem[]>(() => {
    if (!isSkillsSection || !targetSection) return [];
    return (targetSection as SkillsSectionBlock).items || [];
  }, [isSkillsSection, targetSection]);

  const filteredSkillCategoryIndices = useMemo(() => {
    return kbSkillCategories
      .map((cat, idx) => ({ cat, idx }))
      .filter(({ cat }) => {
        if (!normalizedQuery) return true;
        const hay = normalizeText(
          `${cat.category} ${(cat.skills || []).join(" ")}`
        );
        return hay.includes(normalizedQuery);
      })
      .map(({ idx }) => idx);
  }, [kbSkillCategories, normalizedQuery]);

  // Interests section data
  const kbInterests = useMemo<string[]>(() => {
    if (!isInterestsSection || !kbMatchingSection) return [];
    return ((kbMatchingSection as InterestsSectionBlock).items || []).filter(
      (i) => i.trim().length > 0
    );
  }, [isInterestsSection, kbMatchingSection]);

  const cvInterests = useMemo<string[]>(() => {
    if (!isInterestsSection || !targetSection) return [];
    return (targetSection as InterestsSectionBlock).items || [];
  }, [isInterestsSection, targetSection]);

  // Selection helpers for flat lists
  const toggleFlatIndex = (index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const selectMissingFlat = () => {
    const next = new Set<number>();
    flatEntries.forEach((entry) => {
      if (!entry.isInCV) next.add(entry.index);
    });
    setSelectedIndices(next);
  };

  const selectAllFlat = () => {
    setSelectedIndices(new Set(flatEntries.map((e) => e.index)));
  };

  // Selection helpers for skills (2-level)
  const toggleSkillTag = (catIdx: number, skillIdx: number) => {
    setSelectedSkillMap((prev) => {
      const next = new Map(prev);
      const currentSet = new Set(next.get(catIdx) ?? []);
      if (currentSet.has(skillIdx)) {
        currentSet.delete(skillIdx);
      } else {
        currentSet.add(skillIdx);
      }
      if (currentSet.size === 0) {
        next.delete(catIdx);
      } else {
        next.set(catIdx, currentSet);
      }
      return next;
    });
  };

  const toggleSkillCategory = (catIdx: number) => {
    const cat = kbSkillCategories[catIdx];
    if (!cat) return;
    const totalSkills = (cat.skills || []).length;
    setSelectedSkillMap((prev) => {
      const next = new Map(prev);
      const currentSet = next.get(catIdx);
      if (currentSet && currentSet.size === totalSkills && totalSkills > 0) {
        next.delete(catIdx);
      } else {
        next.set(
          catIdx,
          new Set((cat.skills || []).map((_, idx) => idx))
        );
      }
      return next;
    });
  };

  const selectMissingSkills = () => {
    const next = new Map<number, Set<number>>();
    kbSkillCategories.forEach((cat, catIdx) => {
      const missingIndices = new Set<number>();
      (cat.skills || []).forEach((skill, skillIdx) => {
        if (!isSkillTagInCV(skill, cvSkillCategories)) {
          missingIndices.add(skillIdx);
        }
      });
      if (missingIndices.size > 0) {
        next.set(catIdx, missingIndices);
      }
    });
    setSelectedSkillMap(next);
  };

  const selectAllSkills = () => {
    const next = new Map<number, Set<number>>();
    kbSkillCategories.forEach((cat, catIdx) => {
      if ((cat.skills || []).length > 0) {
        next.set(
          catIdx,
          new Set((cat.skills || []).map((_, idx) => idx))
        );
      }
    });
    setSelectedSkillMap(next);
  };

  const totalSelectedSkillsCount = useMemo(() => {
    let count = 0;
    selectedSkillMap.forEach((set) => {
      count += set.size;
    });
    return count;
  }, [selectedSkillMap]);

  // Selection helpers for interests
  const selectMissingInterests = () => {
    const next = new Set<number>();
    kbInterests.forEach((tag, idx) => {
      if (!isInterestInCV(tag, cvInterests)) {
        next.add(idx);
      }
    });
    setSelectedIndices(next);
  };

  const selectAllInterests = () => {
    setSelectedIndices(new Set(kbInterests.map((_, idx) => idx)));
  };

  // Compute whether confirm action is enabled
  const kbHasData = Boolean(
    kbMatchingSection && isSectionNonEmpty(kbMatchingSection)
  );

  const canConfirm = useMemo(() => {
    if (!targetSection || !kbMatchingSection || !kbHasData) return false;
    if (isTextSection) return true;
    if (isSkillsSection) return totalSelectedSkillsCount > 0;
    if (isInterestsSection) return selectedIndices.size > 0;
    if (isCustomSection) {
      const chosen = kbMatchingSection as CustomSectionBlock;
      const hasSelectedContent =
        includeCustomContent && Boolean(chosen.content?.trim());
      return hasSelectedContent || selectedCustomLineIndices.size > 0;
    }
    return selectedIndices.size > 0;
  }, [
    targetSection,
    kbMatchingSection,
    kbHasData,
    isTextSection,
    isSkillsSection,
    totalSelectedSkillsCount,
    isInterestsSection,
    isCustomSection,
    includeCustomContent,
    selectedCustomLineIndices.size,
    selectedIndices.size,
  ]);

  const handleConfirmImport = () => {
    if (!targetSection || !kbMatchingSection) return;

    const effectiveMode: KBImportMode = targetHasContent ? mode : "replace";

    if (targetSection.type === "summary") {
      const kbSummary = kbMatchingSection as SummarySectionBlock;
      const updated = mergeTextIntoBlock(
        targetSection as SummarySectionBlock,
        kbSummary.content || "",
        effectiveMode
      );
      onApplyImport(
        updated,
        effectiveMode === "replace"
          ? "Zastąpiono podsumowanie treścią z bazy wiedzy."
          : "Dołączono podsumowanie z bazy wiedzy."
      );
      return;
    }

    if (targetSection.type === "clause") {
      const kbClause = kbMatchingSection as ClauseSectionBlock;
      const updated = mergeTextIntoBlock(
        targetSection as ClauseSectionBlock,
        kbClause.content || "",
        effectiveMode
      );
      onApplyImport(
        updated,
        effectiveMode === "replace"
          ? "Zastąpiono klauzulę treścią z bazy wiedzy."
          : "Dołączono treść klauzuli z bazy wiedzy."
      );
      return;
    }

    if (targetSection.type === "skills") {
      const chosenCategories: SkillCategoryItem[] = [];
      kbSkillCategories.forEach((cat, catIdx) => {
        const pickedIndices = selectedSkillMap.get(catIdx);
        if (!pickedIndices || pickedIndices.size === 0) return;
        const pickedSkills = (cat.skills || []).filter((_, sIdx) =>
          pickedIndices.has(sIdx)
        );
        if (pickedSkills.length > 0) {
          chosenCategories.push({
            category: cat.category,
            skills: pickedSkills,
          });
        }
      });
      const updated = mergeSkillsIntoBlock(
        targetSection as SkillsSectionBlock,
        chosenCategories,
        effectiveMode
      );
      onApplyImport(
        updated,
        effectiveMode === "replace"
          ? `Zastąpiono sekcję umiejętności (${chosenCategories.length} kat.).`
          : `Dodano ${totalSelectedSkillsCount} umiej. z bazy wiedzy.`
      );
      return;
    }

    if (targetSection.type === "interests") {
      const chosen = kbInterests.filter((_, idx) => selectedIndices.has(idx));
      const updated = mergeInterestsIntoBlock(
        targetSection as InterestsSectionBlock,
        chosen,
        effectiveMode
      );
      onApplyImport(
        updated,
        effectiveMode === "replace"
          ? `Zastąpiono zainteresowania (${chosen.length} poz.).`
          : `Dodano ${chosen.length} zainteresowań z bazy wiedzy.`
      );
      return;
    }

    if (isCustomSection) {
      const kbCustom = kbMatchingSection as CustomSectionBlock;
      const targetCustom = targetSection as CustomSectionBlock;
      const chosenLines = (kbCustom.items || []).filter((_, idx) =>
        selectedCustomLineIndices.has(idx)
      );
      const chosenContent =
        includeCustomContent && kbCustom.content?.trim()
          ? kbCustom.content
          : null;
      const updated = mergeCustomIntoBlock(
        targetCustom,
        chosenContent,
        chosenLines,
        effectiveMode
      );
      onApplyImport(
        updated,
        effectiveMode === "replace"
          ? `Zastąpiono treść sekcji z „${kbCustom.title || "Własna sekcja"}”.`
          : `Dodano treść z sekcji „${kbCustom.title || "Własna sekcja"}”.`
      );
      return;
    }

    // Standard structured list sections
    const sortedIndices = Array.from(selectedIndices).sort((a, b) => a - b);
    const count = sortedIndices.length;

    switch (targetSection.type) {
      case "projects": {
        const kbItems = (kbMatchingSection as ProjectsSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as ProjectsSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono projekty (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "projekt" : "projekty/ów"} z bazy wiedzy.`
        );
        return;
      }
      case "experience": {
        const kbItems =
          (kbMatchingSection as ExperienceSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as ExperienceSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono doświadczenie (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "stanowisko" : "stanowisk(a)"} z bazy wiedzy.`
        );
        return;
      }
      case "education": {
        const kbItems =
          (kbMatchingSection as EducationSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as EducationSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono edukację (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "wpis" : "wpisy/ów"} edukacji z bazy wiedzy.`
        );
        return;
      }
      case "certificates": {
        const kbItems =
          (kbMatchingSection as CertificatesSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as CertificatesSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono certyfikaty (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "certyfikat" : "certyfikaty/ów"} z bazy wiedzy.`
        );
        return;
      }
      case "languages": {
        const kbItems =
          (kbMatchingSection as LanguagesSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as LanguagesSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono języki (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "język" : "języki/ów"} z bazy wiedzy.`
        );
        return;
      }
      case "trainings": {
        const kbItems =
          (kbMatchingSection as TrainingsSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as TrainingsSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono szkolenia (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "szkolenie" : "szkolenia/eń"} z bazy wiedzy.`
        );
        return;
      }
      case "achievements": {
        const kbItems =
          (kbMatchingSection as AchievementsSectionBlock).items || [];
        const picked = sortedIndices.map((i) => kbItems[i]).filter(Boolean);
        onApplyImport(
          mergeListItemsIntoBlock(
            targetSection as AchievementsSectionBlock,
            picked,
            effectiveMode
          ),
          effectiveMode === "replace"
            ? `Zastąpiono osiągnięcia (${count} z bazy wiedzy).`
            : `Dodano ${count} ${count === 1 ? "osiągnięcie" : "osiągnięcia/ęć"} z bazy wiedzy.`
        );
        return;
      }
    }
  };

  if (!targetSection) return null;

  const showSearch =
    (isSkillsSection && kbSkillCategories.length > 0) ||
    (!isTextSection && !isInterestsSection && !isCustomSection && flatEntries.length >= 4);

  const primaryButtonLabel = (() => {
    const effectiveMode: KBImportMode = targetHasContent ? mode : "replace";
    if (isTextSection) {
      return effectiveMode === "replace"
        ? "Zastąp treść sekcji"
        : "Dołącz treść na końcu";
    }
    if (isSkillsSection) {
      return effectiveMode === "replace"
        ? `Zastąp sekcję (${totalSelectedSkillsCount} umiej.)`
        : `Dodaj wybrane (${totalSelectedSkillsCount} umiej.)`;
    }
    if (isCustomSection) {
      return effectiveMode === "replace"
        ? "Zastąp zawartość sekcji"
        : "Dołącz wybrane do sekcji";
    }
    const count = selectedIndices.size;
    return effectiveMode === "replace"
      ? `Zastąp sekcję (${count})`
      : `Dodaj wybrane (${count})`;
  })();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Dodaj z bazy wiedzy — ${targetSection.title || targetSection.id}`}
      description="Wybrane elementy zostaną skopiowane niezależnie do tego CV. Późniejsza edycja nie wpłynie na bazę wiedzy."
      maxWidth="2xl"
    >
      <div className="space-y-4">
        {isLoadingKB && !kbProfile ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-neutral-400">
            <Loader2 className="h-5 w-5 animate-spin text-brand-600 dark:text-brand-400" />
            <span>Wczytywanie bazy wiedzy...</span>
          </div>
        ) : kbError && !kbProfile ? (
          <div className="rounded-xl border border-rose-200/80 dark:border-transparent bg-rose-50/70 dark:bg-rose-950/35 p-4 flex flex-col items-center text-center gap-3">
            <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                Nie udało się wczytać bazy wiedzy
              </p>
              <p className="text-[11px] text-rose-700/90 dark:text-rose-300/80">
                {kbError}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={onRetryKB}
              className="text-xs h-8 rounded-xl"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Spróbuj ponownie
            </Button>
          </div>
        ) : !kbHasData ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-neutral-800 px-4 py-8 text-center space-y-2">
            <Database className="h-6 w-6 mx-auto text-slate-400 dark:text-neutral-500" />
            <p className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
              Brak zapisanych danych w tej sekcji bazy wiedzy
            </p>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 max-w-md mx-auto">
              Uzupełnij odpowiadającą sekcję w widoku „Baza wiedzy”, aby móc
              wstawiać z niej gotowe elementy do dowolnego CV.
            </p>
          </div>
        ) : (
          <>
            {/* Mode Switcher (only shown when current CV section already has content) */}
            {targetHasContent && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-neutral-800">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                  Sposób wstawienia
                </span>
                <div className="inline-flex items-center bg-stone-100 dark:bg-neutral-950 p-1 rounded-xl border border-slate-200/80 dark:border-transparent">
                  <button
                    type="button"
                    onClick={() => setMode("append")}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                      mode === "append"
                        ? "bg-white dark:bg-neutral-800 text-brand-600 dark:text-brand-400 font-bold"
                        : "bg-transparent dark:bg-neutral-950 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
                    }`}
                  >
                    {isTextSection ? "Dołącz na końcu" : "Dołącz do obecnych"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("replace")}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                      mode === "replace"
                        ? "bg-white dark:bg-neutral-800 text-amber-700 dark:text-amber-300 font-bold"
                        : "bg-transparent dark:bg-neutral-950 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-semibold"
                    }`}
                  >
                    {isTextSection ? "Zastąp treść" : "Zastąp całą sekcję"}
                  </button>
                </div>
              </div>
            )}

            {/* Search & Quick Selection Controls */}
            {!isTextSection && !isCustomSection && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {showSearch ? (
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Szukaj w bazie wiedzy..."
                      className="h-8 w-full rounded-xl border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-950 pl-8 pr-3 text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors"
                    />
                  </div>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-neutral-400">
                    Zaznacz elementy do wstawienia:
                  </span>
                )}

                <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      if (isSkillsSection) selectMissingSkills();
                      else if (isInterestsSection) selectMissingInterests();
                      else selectMissingFlat();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-brand-50/80 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300 dark:hover:bg-brand-900/60 transition-colors cursor-pointer"
                  >
                    Zaznacz brakujące
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isSkillsSection) selectAllSkills();
                      else if (isInterestsSection) selectAllInterests();
                      else selectAllFlat();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-stone-100 text-slate-700 hover:bg-stone-200/80 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                  >
                    Zaznacz wszystko
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIndices(new Set());
                      setSelectedSkillMap(new Map());
                    }}
                    className="px-2 py-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Wyczyść
                  </button>
                </div>
              </div>
            )}

            {/* 1. Text Section Preview (Summary / Clause) */}
            {isTextSection && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                  Treść w bazie wiedzy
                </div>
                <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50/80 dark:bg-neutral-950 p-3.5 text-xs leading-relaxed text-slate-800 dark:text-neutral-200 whitespace-pre-wrap max-h-[40vh] overflow-y-auto">
                  {((kbMatchingSection as SummarySectionBlock | ClauseSectionBlock)
                    .content || "").trim()}
                </div>
              </div>
            )}

            {/* 2. Skills Section (2-Level Category + Individual Skill Tags) */}
            {isSkillsSection && (
              <div className="space-y-2.5 max-h-[48vh] overflow-y-auto pr-0.5">
                {filteredSkillCategoryIndices.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400 dark:text-neutral-500">
                    Brak pasujących kategorii lub umiejętności.
                  </p>
                ) : (
                  filteredSkillCategoryIndices.map((catIdx) => {
                    const cat = kbSkillCategories[catIdx];
                    const skills = cat.skills || [];
                    const selectedSet = selectedSkillMap.get(catIdx);
                    const selectedCount = selectedSet?.size ?? 0;
                    const allSelected =
                      skills.length > 0 && selectedCount === skills.length;
                    const someSelected =
                      selectedCount > 0 && selectedCount < skills.length;
                    const matchingCVCat = findMatchingSkillCategoryInCV(
                      cat.category,
                      cvSkillCategories
                    );

                    return (
                      <div
                        key={catIdx}
                        className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                          matchingCVCat
                            ? "border-emerald-200/90 bg-emerald-50/40 dark:border-transparent dark:bg-emerald-950/20"
                            : "border-slate-200/80 bg-stone-50/70 dark:border-transparent dark:bg-neutral-800/75"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              ref={(el) => {
                                if (el) el.indeterminate = someSelected;
                              }}
                              onChange={() => toggleSkillCategory(catIdx)}
                              className="h-4 w-4 rounded border-slate-300 dark:border-neutral-600 accent-brand-600 cursor-pointer"
                            />
                            <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 truncate">
                              {cat.category || `Kategoria #${catIdx + 1}`}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                              ({selectedCount}/{skills.length})
                            </span>
                          </label>

                          {matchingCVCat && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200/90 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-transparent">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              {targetHasContent && mode === "append"
                                ? "Już w CV • scali tagi"
                                : "Już w CV"}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {skills.map((skill, skillIdx) => {
                            const isPicked = Boolean(selectedSet?.has(skillIdx));
                            const tagInCV = isSkillTagInCV(
                              skill,
                              cvSkillCategories
                            );
                            return (
                              <button
                                key={skillIdx}
                                type="button"
                                aria-pressed={isPicked}
                                onClick={() => toggleSkillTag(catIdx, skillIdx)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                                  isPicked
                                    ? "bg-brand-600 text-white border-brand-600 dark:bg-brand-600 dark:text-white dark:border-transparent"
                                    : tagInCV
                                      ? "bg-emerald-50 text-emerald-900 border-emerald-300/80 hover:border-brand-400 dark:bg-emerald-950/45 dark:text-emerald-200 dark:border-transparent dark:hover:bg-emerald-900/55"
                                      : "bg-white text-slate-700 border-slate-200/90 hover:border-brand-400 dark:bg-neutral-900 dark:text-neutral-200 dark:border-transparent dark:hover:bg-neutral-700"
                                }`}
                              >
                                {isPicked && <Check className="h-3 w-3 shrink-0" />}
                                <span>{skill}</span>
                                {tagInCV && (
                                  <span
                                    className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                                      isPicked
                                        ? "bg-white/25 text-white"
                                        : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/80 dark:text-emerald-200"
                                    }`}
                                  >
                                    <Check className="h-2.5 w-2.5 shrink-0" />
                                    w CV
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* 3. Interests Section (Tag Chips) */}
            {isInterestsSection && (
              <div className="flex flex-wrap gap-2 max-h-[45vh] overflow-y-auto p-1">
                {kbInterests.map((tag, idx) => {
                  const isPicked = selectedIndices.has(idx);
                  const inCV = isInterestInCV(tag, cvInterests);
                  return (
                    <button
                      key={idx}
                      type="button"
                      aria-pressed={isPicked}
                      onClick={() => toggleFlatIndex(idx)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                        isPicked
                          ? "bg-brand-600 text-white border-brand-600 dark:bg-brand-600 dark:text-white dark:border-transparent"
                          : inCV
                            ? "bg-emerald-50 text-emerald-900 border-emerald-300/80 hover:border-brand-400 dark:bg-emerald-950/45 dark:text-emerald-200 dark:border-transparent dark:hover:bg-emerald-900/55"
                            : "bg-stone-50 text-slate-700 border-slate-200/90 hover:border-brand-400 dark:bg-neutral-800 dark:text-neutral-200 dark:border-transparent dark:hover:bg-neutral-700"
                      }`}
                    >
                      {isPicked && <Check className="h-3.5 w-3.5 shrink-0" />}
                      <span>{tag}</span>
                      {inCV && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            isPicked
                              ? "bg-white/25 text-white"
                              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/80 dark:text-emerald-200"
                          }`}
                        >
                          <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                          Już w CV
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* 4. Custom Section Picker */}
            {isCustomSection && kbMatchingSection && (
              <div className="space-y-3">
                {kbCustomSections.length > 1 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                      Wybierz własną sekcję z bazy wiedzy
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {kbCustomSections.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => handleSelectCustomSource(sec.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            sec.id === kbMatchingSection.id
                              ? "bg-brand-600 text-white border-brand-600 dark:border-transparent"
                              : "bg-stone-50 text-slate-700 border-slate-200 dark:bg-neutral-800 dark:text-neutral-200 dark:border-transparent hover:bg-brand-50 dark:hover:bg-neutral-700"
                          }`}
                        >
                          {sec.title || "Własna sekcja"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(() => {
                  const kbCustom = kbMatchingSection as CustomSectionBlock;
                  const targetCustom = targetSection as CustomSectionBlock;
                  const kbLines = (kbCustom.items || []).filter(
                    (l) => l.trim().length > 0
                  );
                  return (
                    <div className="space-y-3 max-h-[45vh] overflow-y-auto pr-0.5">
                      {kbCustom.content?.trim() && (
                        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50/80 dark:bg-neutral-800/75 p-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeCustomContent}
                            onChange={(e) =>
                              setIncludeCustomContent(e.target.checked)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-neutral-600 accent-brand-600 cursor-pointer"
                          />
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 dark:text-neutral-100">
                              Treść opisowa
                            </div>
                            <p className="text-xs text-slate-600 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
                              {kbCustom.content.trim()}
                            </p>
                          </div>
                        </label>
                      )}

                      {kbLines.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                            Punkty listy ({kbLines.length})
                          </div>
                          <div className="space-y-1.5">
                            {kbLines.map((line, idx) => {
                              const checked = selectedCustomLineIndices.has(idx);
                              const inCV = isCustomLineInCV(
                                line,
                                targetCustom.items || []
                              );
                              return (
                                <label
                                  key={idx}
                                  className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 cursor-pointer transition-colors ${
                                    checked
                                      ? "border-brand-400 bg-brand-50/50 dark:border-brand-500/50 dark:bg-brand-950/35"
                                      : inCV
                                        ? "border-emerald-200/90 bg-emerald-50/45 hover:bg-emerald-50/80 dark:border-transparent dark:bg-emerald-950/25 dark:hover:bg-emerald-950/40"
                                        : "border-slate-200/80 bg-stone-50/70 hover:bg-stone-100/80 dark:border-transparent dark:bg-neutral-800/75 dark:hover:bg-neutral-800"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setSelectedCustomLineIndices((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(idx)) next.delete(idx);
                                        else next.add(idx);
                                        return next;
                                      });
                                    }}
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-neutral-600 accent-brand-600 cursor-pointer"
                                  />
                                  <span className="text-xs text-slate-800 dark:text-neutral-200 flex-1">
                                    {line}
                                  </span>
                                  {inCV && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200/90 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-transparent shrink-0">
                                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                                      Już w CV
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* 5. Standard Structured List Sections (Projects, Experience, Education, etc.) */}
            {!isTextSection &&
              !isSkillsSection &&
              !isInterestsSection &&
              !isCustomSection && (
                <div className="space-y-2 max-h-[48vh] overflow-y-auto pr-0.5">
                  {filteredFlatEntries.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400 dark:text-neutral-500">
                      Brak pasujących elementów.
                    </p>
                  ) : (
                    filteredFlatEntries.map((entry) => {
                      const isChecked = selectedIndices.has(entry.index);
                      return (
                        <label
                          key={entry.index}
                          className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-colors ${
                            isChecked
                              ? "border-brand-400 bg-brand-50/50 dark:bg-brand-950/35 dark:border-brand-500/50"
                              : entry.isInCV
                                ? "border-emerald-200/90 bg-emerald-50/45 hover:bg-emerald-50/80 dark:border-transparent dark:bg-emerald-950/25 dark:hover:bg-emerald-950/40"
                                : "border-slate-200/80 bg-stone-50/70 hover:bg-stone-100/70 dark:border-transparent dark:bg-neutral-800/75 dark:hover:bg-neutral-800"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleFlatIndex(entry.index)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-neutral-600 accent-brand-600 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-bold text-slate-900 dark:text-neutral-100 truncate">
                                  {entry.title}
                                </span>
                                {entry.isFlagship && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 shrink-0">
                                    <Star className="h-2.5 w-2.5 fill-current" />
                                    Flagowy
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {entry.meta && (
                                  <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                                    {entry.meta}
                                  </span>
                                )}
                                {entry.isInCV && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200/90 dark:bg-emerald-950/75 dark:text-emerald-300 dark:border-transparent">
                                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                                    Już w CV
                                  </span>
                                )}
                              </div>
                            </div>

                            {entry.subtitle && (
                              <div className="text-[11px] font-medium text-slate-600 dark:text-neutral-300">
                                {entry.subtitle}
                              </div>
                            )}

                            {entry.description && (
                              <p className="text-[11px] text-slate-500 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                                {entry.description}
                              </p>
                            )}

                            {entry.tags && entry.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {entry.tags.slice(0, 8).map((tag, tagIdx) => (
                                  <span
                                    key={tagIdx}
                                    className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-white text-slate-600 border border-slate-200/70 dark:bg-neutral-900 dark:text-neutral-300 dark:border-transparent"
                                  >
                                    {tag}
                                  </span>
                                ))}
                                {entry.tags.length > 8 && (
                                  <span className="text-[10px] text-slate-400 dark:text-neutral-500 self-center">
                                    +{entry.tags.length - 8}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              )}

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-neutral-800">
              <Button
                variant="outline"
                size="sm"
                onClick={onClose}
                className="rounded-xl text-xs h-8"
              >
                Anuluj
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmImport}
                disabled={!canConfirm}
                className="rounded-xl text-xs h-8 font-semibold"
              >
                <Check className="h-3.5 w-3.5 mr-1.5" />
                {primaryButtonLabel}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
