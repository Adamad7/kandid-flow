import type {
  AchievementItem,
  AchievementsSectionBlock,
  CandidateContactInfo,
  CandidateProfileRead,
  CandidateSectionBlock,
  CertificateItem,
  CertificatesSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  EducationItem,
  EducationSectionBlock,
  ExperienceItem,
  ExperienceSectionBlock,
  InterestsSectionBlock,
  LanguageItem,
  LanguagesSectionBlock,
  ProjectItem,
  ProjectsSectionBlock,
  SkillCategoryItem,
  SkillsSectionBlock,
  SummarySectionBlock,
  TrainingItem,
  TrainingsSectionBlock,
} from "../../types";

export type KBImportMode = "append" | "replace";

const STANDARD_TYPES = new Set<string>([
  "summary",
  "skills",
  "experience",
  "projects",
  "education",
  "certificates",
  "languages",
  "trainings",
  "achievements",
  "interests",
  "clause",
]);

export function cloneValue<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function normalizeText(value?: string | null): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function isStandardSectionType(type: string): boolean {
  return STANDARD_TYPES.has(type);
}

/**
 * Checks whether a CandidateSectionBlock has any meaningful user data.
 */
export function isSectionNonEmpty(section: CandidateSectionBlock): boolean {
  switch (section.type) {
    case "pagebreak":
      return false;
    case "summary":
    case "clause": {
      const textBlock = section as SummarySectionBlock | ClauseSectionBlock;
      return Boolean(textBlock.content?.trim());
    }
    case "interests": {
      const interestsBlock = section as InterestsSectionBlock;
      return (interestsBlock.items || []).some((item) => item.trim().length > 0);
    }
    case "skills": {
      const skillsBlock = section as SkillsSectionBlock;
      return (skillsBlock.items || []).some(
        (cat) =>
          cat.category.trim().length > 0 ||
          (cat.skills || []).some((s) => s.trim().length > 0)
      );
    }
    case "experience": {
      const expBlock = section as ExperienceSectionBlock;
      return (expBlock.items || []).some(
        (item) =>
          Boolean(item.position.trim()) ||
          Boolean(item.company.trim()) ||
          (item.highlights || []).some((h) => h.trim().length > 0)
      );
    }
    case "projects": {
      const projBlock = section as ProjectsSectionBlock;
      return (projBlock.items || []).some(
        (item) =>
          Boolean(item.name.trim()) ||
          Boolean(item.description.trim()) ||
          (item.technologies || []).length > 0
      );
    }
    case "education": {
      const eduBlock = section as EducationSectionBlock;
      return (eduBlock.items || []).some(
        (item) =>
          Boolean(item.institution.trim()) ||
          Boolean(item.degree.trim()) ||
          Boolean(item.field_of_study.trim())
      );
    }
    case "certificates": {
      const certBlock = section as CertificatesSectionBlock;
      return (certBlock.items || []).some(
        (item) => Boolean(item.name.trim()) || Boolean(item.issuer.trim())
      );
    }
    case "languages": {
      const langBlock = section as LanguagesSectionBlock;
      return (langBlock.items || []).some(
        (item) => Boolean(item.name.trim()) || Boolean(item.level.trim())
      );
    }
    case "trainings": {
      const trnBlock = section as TrainingsSectionBlock;
      return (trnBlock.items || []).some(
        (item) => Boolean(item.name.trim()) || Boolean(item.organizer.trim())
      );
    }
    case "achievements": {
      const achBlock = section as AchievementsSectionBlock;
      return (achBlock.items || []).some(
        (item) =>
          Boolean(item.title.trim()) ||
          Boolean(item.issuer.trim()) ||
          Boolean(item.description.trim())
      );
    }
    default: {
      const custom = section as CustomSectionBlock;
      return (
        Boolean(custom.content?.trim()) ||
        (custom.items || []).some((line) => line.trim().length > 0)
      );
    }
  }
}

export function findMatchingKBStandardSection(
  kbSections: CandidateSectionBlock[],
  sectionType: string
): CandidateSectionBlock | null {
  return (
    kbSections.find(
      (s) => s.type !== "pagebreak" && s.type === sectionType
    ) ?? null
  );
}

export function getNonEmptyKBCustomSections(
  kbSections: CandidateSectionBlock[]
): CustomSectionBlock[] {
  return kbSections.filter(
    (s): s is CustomSectionBlock =>
      s.type !== "pagebreak" &&
      !isStandardSectionType(s.type) &&
      isSectionNonEmpty(s)
  );
}

/**
 * Deep-clones a Knowledge Base section for insertion into CVLayoutSchema,
 * guaranteeing a unique ID if an identical ID already exists in the CV.
 */
export function prepareClonedKBSectionForCV(
  kbSection: CandidateSectionBlock,
  existingIds: Set<string>
): CandidateSectionBlock {
  const cloned = cloneValue(kbSection);
  if (existingIds.has(cloned.id)) {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    cloned.id = `${cloned.type}_${suffix}`;
  }
  return cloned;
}

// ============================================================================
// Duplicate Detection Helpers (CV vs Knowledge Base)
// ============================================================================

export function isProjectInCV(
  item: ProjectItem,
  cvItems: ProjectItem[]
): boolean {
  const targetName = normalizeText(item.name);
  if (!targetName) return false;
  return cvItems.some((cv) => normalizeText(cv.name) === targetName);
}

export function isExperienceInCV(
  item: ExperienceItem,
  cvItems: ExperienceItem[]
): boolean {
  const pos = normalizeText(item.position);
  const comp = normalizeText(item.company);
  if (!pos && !comp) return false;
  return cvItems.some(
    (cv) => normalizeText(cv.position) === pos && normalizeText(cv.company) === comp
  );
}

export function findMatchingSkillCategoryInCV(
  categoryName: string,
  cvItems: SkillCategoryItem[]
): SkillCategoryItem | undefined {
  const target = normalizeText(categoryName);
  if (!target) return undefined;
  return cvItems.find((cv) => normalizeText(cv.category) === target);
}

export function isSkillTagInCV(
  skill: string,
  cvItems: SkillCategoryItem[]
): boolean {
  const target = normalizeText(skill);
  if (!target) return false;
  return cvItems.some((cat) =>
    (cat.skills || []).some((s) => normalizeText(s) === target)
  );
}

export function isEducationInCV(
  item: EducationItem,
  cvItems: EducationItem[]
): boolean {
  const inst = normalizeText(item.institution);
  const field = normalizeText(item.field_of_study);
  const deg = normalizeText(item.degree);
  if (!inst && !field && !deg) return false;
  return cvItems.some((cv) => {
    if (normalizeText(cv.institution) !== inst) return false;
    if (field) {
      return normalizeText(cv.field_of_study) === field;
    }
    return normalizeText(cv.degree) === deg;
  });
}

export function isCertificateInCV(
  item: CertificateItem,
  cvItems: CertificateItem[]
): boolean {
  const name = normalizeText(item.name);
  if (!name) return false;
  const issuer = normalizeText(item.issuer);
  return cvItems.some((cv) => {
    if (normalizeText(cv.name) !== name) return false;
    const cvIssuer = normalizeText(cv.issuer);
    return !issuer || !cvIssuer || cvIssuer === issuer;
  });
}

export function isLanguageInCV(
  item: LanguageItem,
  cvItems: LanguageItem[]
): boolean {
  const name = normalizeText(item.name);
  if (!name) return false;
  return cvItems.some((cv) => normalizeText(cv.name) === name);
}

export function isTrainingInCV(
  item: TrainingItem,
  cvItems: TrainingItem[]
): boolean {
  const name = normalizeText(item.name);
  if (!name) return false;
  return cvItems.some((cv) => normalizeText(cv.name) === name);
}

export function isAchievementInCV(
  item: AchievementItem,
  cvItems: AchievementItem[]
): boolean {
  const title = normalizeText(item.title);
  if (!title) return false;
  return cvItems.some((cv) => normalizeText(cv.title) === title);
}

export function isInterestInCV(tag: string, cvItems: string[]): boolean {
  const target = normalizeText(tag);
  if (!target) return false;
  return cvItems.some((cv) => normalizeText(cv) === target);
}

export function isCustomLineInCV(line: string, cvItems: string[]): boolean {
  const target = normalizeText(line);
  if (!target) return false;
  return cvItems.some((cv) => normalizeText(cv) === target);
}

// ============================================================================
// Pure Merge / Replace Operations (Always Deep-Cloned, Preserving CV Title)
// ============================================================================

export function mergeListItemsIntoBlock<
  TBlock extends CandidateSectionBlock & { items: TItem[] },
  TItem,
>(target: TBlock, selectedItems: TItem[], mode: KBImportMode): TBlock {
  const clonedIncoming = cloneValue(selectedItems);
  const nextItems =
    mode === "replace"
      ? clonedIncoming
      : [...cloneValue(target.items || []), ...clonedIncoming];

  return {
    ...target,
    items: nextItems,
  };
}

/**
 * Merges selected skill categories/tags into a SkillsSectionBlock.
 * In "append" mode, categories with matching names (case-insensitive) smart-merge
 * their skill tags without duplicates; new categories are appended at the end.
 */
export function mergeSkillsIntoBlock(
  target: SkillsSectionBlock,
  selectedCategories: SkillCategoryItem[],
  mode: KBImportMode
): SkillsSectionBlock {
  const incoming = cloneValue(selectedCategories).filter(
    (cat) => cat.category.trim().length > 0 || cat.skills.length > 0
  );

  if (mode === "replace") {
    return {
      ...target,
      items: incoming,
    };
  }

  const nextItems = cloneValue(target.items || []);

  for (const incCat of incoming) {
    const incKey = normalizeText(incCat.category);
    const existing = incKey
      ? nextItems.find((c) => normalizeText(c.category) === incKey)
      : undefined;

    if (existing) {
      const existingSkillSet = new Set(
        (existing.skills || []).map((s) => normalizeText(s))
      );
      for (const skill of incCat.skills || []) {
        const trimmed = skill.trim();
        if (!trimmed) continue;
        const skillKey = normalizeText(trimmed);
        if (!existingSkillSet.has(skillKey)) {
          existing.skills.push(trimmed);
          existingSkillSet.add(skillKey);
        }
      }
    } else {
      nextItems.push(incCat);
    }
  }

  return {
    ...target,
    items: nextItems,
  };
}

export function mergeInterestsIntoBlock(
  target: InterestsSectionBlock,
  selectedTags: string[],
  mode: KBImportMode
): InterestsSectionBlock {
  const cleanedIncoming = selectedTags.map((t) => t.trim()).filter(Boolean);
  if (mode === "replace") {
    return {
      ...target,
      items: cleanedIncoming,
    };
  }

  const nextItems = [...(target.items || [])];
  const seen = new Set(nextItems.map((t) => normalizeText(t)));
  for (const tag of cleanedIncoming) {
    const key = normalizeText(tag);
    if (!seen.has(key)) {
      nextItems.push(tag);
      seen.add(key);
    }
  }

  return {
    ...target,
    items: nextItems,
  };
}

export function mergeTextIntoBlock<
  TBlock extends SummarySectionBlock | ClauseSectionBlock,
>(target: TBlock, incomingContent: string, mode: KBImportMode): TBlock {
  const trimmedIncoming = incomingContent.trim();
  const current = (target.content || "").trim();

  if (mode === "replace" || !current) {
    return {
      ...target,
      content: trimmedIncoming,
    };
  }

  return {
    ...target,
    content: `${current}\n\n${trimmedIncoming}`,
  };
}

export function mergeCustomIntoBlock(
  target: CustomSectionBlock,
  incomingContent: string | null,
  incomingItems: string[],
  mode: KBImportMode
): CustomSectionBlock {
  const cleanedItems = incomingItems.map((it) => it.trim()).filter(Boolean);
  const trimmedContent = (incomingContent ?? "").trim();

  if (mode === "replace") {
    return {
      ...target,
      content: incomingContent !== null ? trimmedContent : target.content ?? "",
      items: cleanedItems,
    };
  }

  let nextContent = target.content ?? "";
  if (trimmedContent) {
    nextContent = nextContent.trim()
      ? `${nextContent.trim()}\n\n${trimmedContent}`
      : trimmedContent;
  }

  const nextItems = [...(target.items || []), ...cleanedItems];

  return {
    ...target,
    content: nextContent,
    items: nextItems,
  };
}

// ============================================================================
// Header & Contact Info Import Planning
// ============================================================================

export type ContactFieldKey = "full_name" | keyof CandidateContactInfo;

export interface ContactFieldDiff {
  key: ContactFieldKey;
  label: string;
  currentValue: string;
  kbValue: string;
  isConflict: boolean;
}

export const CONTACT_FIELD_DEFS: Array<{
  key: ContactFieldKey;
  label: string;
}> = [
  { key: "full_name", label: "Imię i nazwisko" },
  { key: "email", label: "Adres e-mail" },
  { key: "phone", label: "Numer telefonu" },
  { key: "location", label: "Lokalizacja" },
  { key: "github", label: "Profil GitHub" },
  { key: "linkedin", label: "Profil LinkedIn" },
  { key: "portfolio", label: "Portfolio / WWW" },
];

export function computeContactFieldDiffs(
  currentFullName: string | null | undefined,
  currentContactInfo: CandidateContactInfo | null | undefined,
  kbProfile: CandidateProfileRead
): ContactFieldDiff[] {
  const diffs: ContactFieldDiff[] = [];

  for (const def of CONTACT_FIELD_DEFS) {
    const rawCurrent =
      def.key === "full_name"
        ? (currentFullName ?? "").trim()
        : (currentContactInfo?.[def.key] ?? "").trim();
    const rawKB =
      def.key === "full_name"
        ? (kbProfile.full_name ?? "").trim()
        : (kbProfile.contact_info?.[def.key] ?? "").trim();

    if (!rawKB) continue;
    if (rawCurrent === rawKB) continue;

    const isDefaultPlaceholder =
      def.key === "full_name" && rawCurrent === "Jan Kowalski";
    const isConflict = Boolean(rawCurrent) && !isDefaultPlaceholder;

    diffs.push({
      key: def.key,
      label: def.label,
      currentValue: isDefaultPlaceholder ? "" : rawCurrent,
      kbValue: rawKB,
      isConflict,
    });
  }

  return diffs;
}

export function formatDateRange(start?: string, end?: string): string {
  const s = (start ?? "").trim();
  const e = (end ?? "").trim();
  if (!s && !e) return "";
  const formattedEnd = e.toLowerCase() === "present" ? "obecnie" : e;
  if (s && formattedEnd) return `${s} – ${formattedEnd}`;
  return s || formattedEnd;
}
