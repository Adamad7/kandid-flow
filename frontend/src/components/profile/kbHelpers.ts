import type {
  AchievementsSectionBlock,
  CandidateContactInfo,
  CandidateSectionBlock,
  CertificatesSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  EducationSectionBlock,
  ExperienceSectionBlock,
  InterestsSectionBlock,
  LanguagesSectionBlock,
  ProjectsSectionBlock,
  SectionDefaultConfig,
  SectionGenerationMode,
  SkillsSectionBlock,
  SummarySectionBlock,
  TrainingsSectionBlock,
} from "../../types";

export type KBTabId = "contact" | "defaults" | string;

export const STANDARD_SECTION_DEFAULTS: {
  id: string;
  type: CandidateSectionBlock["type"];
  title: string;
  description: string;
  createDefault: () => CandidateSectionBlock;
}[] = [
  {
    id: "summary",
    type: "summary",
    title: "O mnie",
    description: "Podsumowanie profilu zawodowego, mocnych stron i celów",
    createDefault: () =>
      ({
        id: "summary",
        type: "summary",
        title: "O mnie",
        content: "",
      }) as SummarySectionBlock,
  },
  {
    id: "skills",
    type: "skills",
    title: "Umiejętności",
    description: "Kategorie technologii, języków i kompetencji twardych",
    createDefault: () =>
      ({
        id: "skills",
        type: "skills",
        title: "Umiejętności",
        items: [],
      }) as SkillsSectionBlock,
  },
  {
    id: "experience",
    type: "experience",
    title: "Doświadczenie zawodowe",
    description: "Historia zatrudnienia z punktami osiągnięć",
    createDefault: () =>
      ({
        id: "experience",
        type: "experience",
        title: "Doświadczenie zawodowe",
        items: [],
      }) as ExperienceSectionBlock,
  },
  {
    id: "projects",
    type: "projects",
    title: "Projekty",
    description: "Portfolio zrealizowanych projektów i projektów flagowych",
    createDefault: () =>
      ({
        id: "projects",
        type: "projects",
        title: "Projekty",
        items: [],
      }) as ProjectsSectionBlock,
  },
  {
    id: "education",
    type: "education",
    title: "Edukacja",
    description: "Uczelnie, stopnie naukowe oraz kierunki kształcenia",
    createDefault: () =>
      ({
        id: "education",
        type: "education",
        title: "Edukacja",
        items: [],
      }) as EducationSectionBlock,
  },
  {
    id: "certificates",
    type: "certificates",
    title: "Certyfikaty",
    description: "Uprawnienia branżowe, licencje i akredytacje",
    createDefault: () =>
      ({
        id: "certificates",
        type: "certificates",
        title: "Certyfikaty",
        items: [],
      }) as CertificatesSectionBlock,
  },
  {
    id: "languages",
    type: "languages",
    title: "Znajomość języków",
    description: "Języki obce i ojczyste wraz z poziomami biegłości",
    createDefault: () =>
      ({
        id: "languages",
        type: "languages",
        title: "Znajomość języków",
        items: [],
      }) as LanguagesSectionBlock,
  },
  {
    id: "trainings",
    type: "trainings",
    title: "Szkolenia",
    description: "Kursy specjalistyczne, warsztaty i programy szkoleniowe",
    createDefault: () =>
      ({
        id: "trainings",
        type: "trainings",
        title: "Szkolenia",
        items: [],
      }) as TrainingsSectionBlock,
  },
  {
    id: "achievements",
    type: "achievements",
    title: "Osiągnięcia",
    description: "Nagrody, wyróżnienia, hackathony i kluczowe sukcesy",
    createDefault: () =>
      ({
        id: "achievements",
        type: "achievements",
        title: "Osiągnięcia",
        items: [],
      }) as AchievementsSectionBlock,
  },
  {
    id: "interests",
    type: "interests",
    title: "Zainteresowania",
    description: "Pasje, hobby i zainteresowania pozazawodowe",
    createDefault: () =>
      ({
        id: "interests",
        type: "interests",
        title: "Zainteresowania",
        items: [],
      }) as InterestsSectionBlock,
  },
  {
    id: "clause",
    type: "clause",
    title: "Klauzula RODO",
    description: "Zgoda na przetwarzanie danych pod danego pracodawcę",
    createDefault: () =>
      ({
        id: "clause",
        type: "clause",
        title: "Klauzula RODO",
        content: "",
      }) as ClauseSectionBlock,
  },
];

export const STANDARD_SECTION_TYPES: ReadonlyArray<string> = [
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
  "pagebreak",
];

export const DEFAULT_SECTION_MODES: SectionDefaultConfig[] = [
  { id: "summary", mode: "ai" },
  { id: "skills", mode: "ai" },
  { id: "experience", mode: "ai" },
  { id: "projects", mode: "ai" },
  { id: "education", mode: "raw" },
  { id: "certificates", mode: "raw" },
  { id: "languages", mode: "raw" },
  { id: "trainings", mode: "raw" },
  { id: "achievements", mode: "ai" },
  { id: "interests", mode: "raw" },
  { id: "clause", mode: "ai" },
];

export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function normalizeDefaultSections(
  rawDefSecs: unknown
): SectionDefaultConfig[] {
  if (Array.isArray(rawDefSecs) && rawDefSecs.length > 0) {
    return rawDefSecs.map((item: unknown) => {
      if (typeof item === "string") {
        return { id: item, mode: "ai" as SectionGenerationMode };
      }
      const obj = item as { id: string; mode?: SectionGenerationMode };
      return { id: obj.id, mode: (obj.mode || "ai") as SectionGenerationMode };
    });
  }
  return cloneData(DEFAULT_SECTION_MODES);
}

export function sanitizeSection(
  sec: CandidateSectionBlock
): CandidateSectionBlock {
  if (sec.type === "experience") {
    const expSec = sec as ExperienceSectionBlock;
    return {
      ...expSec,
      items: (expSec.items || []).map((item) => ({
        ...item,
        highlights: (item.highlights || [])
          .map((l) => l.trim())
          .filter((l) => l.length > 0),
      })),
    };
  }
  if (
    sec.type === "custom" ||
    (!STANDARD_SECTION_TYPES.includes(sec.type) && sec.type !== "pagebreak")
  ) {
    const customSec = sec as CustomSectionBlock;
    return {
      ...customSec,
      items: (customSec.items || [])
        .map((i) => i.trim())
        .filter((i) => i.length > 0),
    };
  }
  return sec;
}

export function sanitizeSections(
  secs: CandidateSectionBlock[]
): CandidateSectionBlock[] {
  return secs.map(sanitizeSection);
}

export function ensureStandardSections(
  secs: CandidateSectionBlock[]
): CandidateSectionBlock[] {
  const result: CandidateSectionBlock[] = [...secs];
  for (const std of STANDARD_SECTION_DEFAULTS) {
    const exists = result.some((s) => s.id === std.id || s.type === std.type);
    if (!exists) {
      result.push(std.createDefault());
    }
  }
  return result;
}

export function moveArrayItem<T>(
  items: T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function formatDateRange(start?: string, end?: string): string {
  const s = (start || "").trim();
  const eRaw = (end || "").trim();
  const e = eRaw.toLowerCase() === "present" ? "obecnie" : eRaw;
  if (s && e) return `${s} – ${e}`;
  return s || e;
}

export function formatPolishCount(
  count: number,
  singular: string,
  few: string,
  many: string
): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) return `1 ${singular}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} ${few}`;
  }
  return `${count} ${many}`;
}

export function createDemoProfileDraft(): {
  fullName: string;
  contactInfo: CandidateContactInfo;
  defaultSections: SectionDefaultConfig[];
  sections: CandidateSectionBlock[];
} {
  const rawSecs: CandidateSectionBlock[] = [
    {
      id: "summary",
      type: "summary",
      title: "O mnie",
      content:
        "Doświadczony inżynier oprogramowania zorientowany na wyniki.",
    },
    {
      id: "skills",
      type: "skills",
      title: "Umiejętności",
      items: [
        {
          category: "Języki i Technologie",
          skills: ["TypeScript", "Python", "Go"],
        },
        {
          category: "Frameworki",
          skills: ["React", "FastAPI", "Tailwind CSS"],
        },
      ],
    },
    {
      id: "experience",
      type: "experience",
      title: "Doświadczenie zawodowe",
      items: [
        {
          position: "Senior Software Engineer",
          company: "Tech Corp",
          location: "Warszawa (Hybrydowo)",
          start_date: "2021",
          end_date: "present",
          highlights: [
            "Projektowanie skalowalnych mikrousług w chmurze AWS",
            "Optymalizacja wydajności bazy danych PostgreSQL",
          ],
        },
      ],
    },
    {
      id: "projects",
      type: "projects",
      title: "Projekty",
      items: [
        {
          name: "KandidFlow",
          role: "Główny Architekt",
          url: "https://github.com/example/kandid-flow",
          start_date: "2024",
          end_date: "present",
          description:
            "Autonomiczna platforma do zarządzania procesem rekrutacji IT.",
          technologies: ["React", "TypeScript", "FastAPI", "PostgreSQL"],
        },
      ],
    },
    {
      id: "education",
      type: "education",
      title: "Edukacja",
      items: [
        {
          institution: "Politechnika Warszawska",
          degree: "Magister Inżynier",
          field_of_study: "Informatyka",
          start_date: "2015",
          end_date: "2020",
        },
      ],
    },
    {
      id: "clause",
      type: "clause",
      title: "Klauzula RODO",
      content:
        "Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z RODO.",
    },
  ];

  return {
    fullName: "Jan Kowalski",
    contactInfo: {
      email: "jan.kowalski@example.com",
      phone: "+48 123 456 789",
      location: "Warszawa, Polska",
    },
    defaultSections: cloneData(DEFAULT_SECTION_MODES),
    sections: ensureStandardSections(rawSecs),
  };
}
