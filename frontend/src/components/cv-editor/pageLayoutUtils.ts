import type { CandidateSectionBlock, PageBreakSectionBlock } from "../../types";

export const NEW_PAGE_DROP_ID = "cv-drop-new-page";

export interface CVPageGroup {
  /** Stable droppable container ID (e.g. "cv-page-0", "cv-page-1") */
  id: string;
  /** 1-based page number displayed in the editor */
  pageNumber: number;
  /** Original pagebreak block ID preceding this page (undefined for page 1) */
  pageBreakId?: string;
  /** Ordered content sections on this page (never contains pagebreak blocks) */
  sections: CandidateSectionBlock[];
}

/**
 * Splits a flat layoutSchema.sections array (which may contain `pagebreak` blocks)
 * into explicit page groups for the drag-and-drop UI.
 */
export function splitSectionsIntoPages(
  sections: CandidateSectionBlock[],
  includePendingEmptyPage = false
): CVPageGroup[] {
  const pages: CVPageGroup[] = [
    {
      id: "cv-page-0",
      pageNumber: 1,
      sections: [],
    },
  ];

  for (const sec of sections) {
    if (sec.type === "pagebreak") {
      const nextIndex = pages.length;
      pages.push({
        id: `cv-page-${nextIndex}`,
        pageNumber: nextIndex + 1,
        pageBreakId: sec.id,
        sections: [],
      });
    } else {
      pages[pages.length - 1].sections.push(sec);
    }
  }

  if (includePendingEmptyPage) {
    const nextIndex = pages.length;
    pages.push({
      id: `cv-page-${nextIndex}`,
      pageNumber: nextIndex + 1,
      sections: [],
    });
  }

  return pages;
}

/**
 * Serializes UI page groups back into a flat layoutSchema.sections array
 * with `PageBreakSectionBlock` markers between consecutive non-empty pages.
 */
export function flattenPagesToSections(
  pages: CVPageGroup[]
): CandidateSectionBlock[] {
  const nonEmptyPages = pages.filter((p) => p.sections.length > 0);
  if (nonEmptyPages.length === 0) {
    return [];
  }

  const result: CandidateSectionBlock[] = [];
  nonEmptyPages.forEach((page, idx) => {
    if (idx > 0) {
      const pageBreak: PageBreakSectionBlock = {
        id: page.pageBreakId || `pagebreak_${Date.now()}_${idx}`,
        type: "pagebreak",
        title: "Separator stron",
      };
      result.push(pageBreak);
    }
    result.push(...page.sections);
  });

  return result;
}

function polishPlural(
  count: number,
  one: string,
  few: string,
  many: string
): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/**
 * Returns a concise Polish summary badge for a collapsed CV section card.
 */
export function getSectionSummaryLabel(
  section: CandidateSectionBlock
): string | null {
  switch (section.type) {
    case "experience": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "stanowisko", "stanowiska", "stanowisk")}`;
    }
    case "skills": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "kategoria", "kategorie", "kategorii")}`;
    }
    case "projects": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "projekt", "projekty", "projektów")}`;
    }
    case "education": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "wpis", "wpisy", "wpisów")}`;
    }
    case "certificates": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "certyfikat", "certyfikaty", "certyfikatów")}`;
    }
    case "languages": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "język", "języki", "języków")}`;
    }
    case "trainings": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "szkolenie", "szkolenia", "szkoleń")}`;
    }
    case "achievements": {
      const count = section.items?.length ?? 0;
      return `${count} ${polishPlural(count, "osiągnięcie", "osiągnięcia", "osiągnięć")}`;
    }
    case "interests": {
      const count = section.items?.length ?? 0;
      if (count > 0) {
        return `${count} ${polishPlural(count, "pozycja", "pozycje", "pozycji")}`;
      }
      return section.content?.trim() ? "Opis" : "Pusta";
    }
    case "summary":
    case "clause": {
      const len = section.content?.trim().length ?? 0;
      return len > 0 ? `${len} zn.` : "Pusta";
    }
    case "custom": {
      const itemCount = section.items?.length ?? 0;
      if (itemCount > 0) {
        return `${itemCount} ${polishPlural(itemCount, "punkt", "punkty", "punktów")}`;
      }
      const len = section.content?.trim().length ?? 0;
      return len > 0 ? `${len} zn.` : "Pusta";
    }
    default:
      return null;
  }
}
