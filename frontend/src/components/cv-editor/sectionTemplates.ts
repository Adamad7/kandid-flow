import type {
  AchievementsSectionBlock,
  CandidateContactInfo,
  CandidateSectionBlock,
  CertificatesSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  CVLayoutSchema,
  EducationSectionBlock,
  ExperienceSectionBlock,
  InterestsSectionBlock,
  LanguagesSectionBlock,
  ProjectsSectionBlock,
  SkillsSectionBlock,
  SummarySectionBlock,
  TrainingsSectionBlock,
} from "../../types";
import { DEFAULT_CV_STYLING } from "./CVStylePanel";

export type StandardSectionType =
  | "summary"
  | "skills"
  | "experience"
  | "projects"
  | "education"
  | "certificates"
  | "languages"
  | "trainings"
  | "achievements"
  | "interests"
  | "clause";

export interface StandardSectionOption {
  type: StandardSectionType;
  label: string;
  createBlock: (language: "pl" | "en") => CandidateSectionBlock;
}

export const STANDARD_SECTION_OPTIONS: StandardSectionOption[] = [
  {
    type: "summary",
    label: "O mnie / Podsumowanie",
    createBlock: (lang): SummarySectionBlock => ({
      id: "summary",
      type: "summary",
      title: lang === "en" ? "Summary" : "O mnie",
      content: "",
    }),
  },
  {
    type: "skills",
    label: "Umiejętności",
    createBlock: (lang): SkillsSectionBlock => ({
      id: "skills",
      type: "skills",
      title: lang === "en" ? "Skills" : "Umiejętności",
      items: [{ category: lang === "en" ? "Technologies" : "Technologie", skills: [] }],
    }),
  },
  {
    type: "experience",
    label: "Doświadczenie zawodowe",
    createBlock: (lang): ExperienceSectionBlock => ({
      id: "experience",
      type: "experience",
      title: lang === "en" ? "Work Experience" : "Doświadczenie zawodowe",
      items: [
        {
          position: "",
          company: "",
          location: "",
          start_date: "",
          end_date: "present",
          highlights: [""],
        },
      ],
    }),
  },
  {
    type: "projects",
    label: "Projekty",
    createBlock: (lang): ProjectsSectionBlock => ({
      id: "projects",
      type: "projects",
      title: lang === "en" ? "Projects" : "Projekty",
      items: [
        {
          name: "",
          role: "",
          url: "",
          start_date: "",
          end_date: "present",
          description: "",
          technologies: [],
        },
      ],
    }),
  },
  {
    type: "education",
    label: "Edukacja",
    createBlock: (lang): EducationSectionBlock => ({
      id: "education",
      type: "education",
      title: lang === "en" ? "Education" : "Edukacja",
      items: [
        {
          institution: "",
          degree: "",
          field_of_study: "",
          start_date: "",
          end_date: "",
        },
      ],
    }),
  },
  {
    type: "certificates",
    label: "Certyfikaty",
    createBlock: (lang): CertificatesSectionBlock => ({
      id: "certificates",
      type: "certificates",
      title: lang === "en" ? "Certificates" : "Certyfikaty",
      items: [{ name: "", issuer: "", issue_date: "" }],
    }),
  },
  {
    type: "languages",
    label: "Języki obce",
    createBlock: (lang): LanguagesSectionBlock => ({
      id: "languages",
      type: "languages",
      title: lang === "en" ? "Languages" : "Języki",
      items: [{ name: lang === "en" ? "English" : "Angielski", level: "B2" }],
    }),
  },
  {
    type: "trainings",
    label: "Szkolenia i kursy",
    createBlock: (lang): TrainingsSectionBlock => ({
      id: "trainings",
      type: "trainings",
      title: lang === "en" ? "Trainings & Courses" : "Szkolenia i kursy",
      items: [{ name: "", organizer: "", date: "", description: "" }],
    }),
  },
  {
    type: "achievements",
    label: "Osiągnięcia",
    createBlock: (lang): AchievementsSectionBlock => ({
      id: "achievements",
      type: "achievements",
      title: lang === "en" ? "Achievements" : "Osiągnięcia",
      items: [{ title: "", issuer: "", date: "", description: "" }],
    }),
  },
  {
    type: "interests",
    label: "Zainteresowania",
    createBlock: (lang): InterestsSectionBlock => ({
      id: "interests",
      type: "interests",
      title: lang === "en" ? "Interests" : "Zainteresowania",
      items: [],
      content: "",
    }),
  },
  {
    type: "clause",
    label: "Klauzula RODO",
    createBlock: (lang): ClauseSectionBlock => ({
      id: "clause",
      type: "clause",
      title: lang === "en" ? "GDPR Clause" : "Klauzula RODO",
      content:
        lang === "en"
          ? "I agree to the processing of personal data provided in this document for realising the recruitment process pursuant to the Personal Data Protection Act and GDPR."
          : "Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z RODO.",
    }),
  },
];

export function createCustomSectionBlock(language: "pl" | "en"): CustomSectionBlock {
  return {
    id: `custom_${Date.now()}`,
    type: "custom",
    title: language === "en" ? "Additional Section" : "Dodatkowa sekcja",
    content: "",
    items: [],
  };
}

export function createDefaultPresetLayout(
  language: "pl" | "en" = "pl",
  candidate?: { full_name?: string | null; contact_info?: CandidateContactInfo | null } | null
): CVLayoutSchema {
  return {
    full_name: candidate?.full_name || "Jan Kowalski",
    job_title: null,
    contact_info: candidate?.contact_info || {},
    language,
    styling: DEFAULT_CV_STYLING,
    sections: [
      {
        id: "summary",
        type: "summary",
        title: language === "en" ? "Summary" : "O mnie",
        content:
          language === "en"
            ? "Experienced specialist focused on delivering business value and clean software architecture."
            : "Doświadczony specjalista skupiony na dostarczaniu wartości biznesowej i czystej architektury oprogramowania.",
      },
      {
        id: "skills",
        type: "skills",
        title: language === "en" ? "Skills" : "Umiejętności",
        items: [
          {
            category: language === "en" ? "Languages & Frameworks" : "Języki i Frameworki",
            skills: ["TypeScript", "Python", "Docker"],
          },
          {
            category: language === "en" ? "Tools & Cloud" : "Narzędzia i Chmura",
            skills: ["Git", "CI/CD", "PostgreSQL", "AWS"],
          },
        ],
      },
      {
        id: "experience",
        type: "experience",
        title: language === "en" ? "Work Experience" : "Doświadczenie zawodowe",
        items: [
          {
            position: "Senior Specialist",
            company: language === "en" ? "IT Company" : "Firma IT",
            location: language === "en" ? "Warsaw" : "Warszawa",
            start_date: "2021",
            end_date: "present",
            highlights:
              language === "en"
                ? [
                    "Developing and scaling production application architecture",
                    "Automating deployment workflows and optimizing systems",
                  ]
                : [
                    "Rozwój i skalowanie architektury aplikacji produkcyjnych",
                    "Automatyzacja procesów wdrożeniowych i optymalizacja systemów",
                  ],
          },
        ],
      },
      {
        id: "projects",
        type: "projects",
        title: language === "en" ? "Key Projects" : "Kluczowe projekty",
        items: [
          {
            name: language === "en" ? "Core Project" : "Główny Projekt",
            role: "Architekt / Lead Developer",
            url: "https://github.com",
            start_date: "2023",
            end_date: "present",
            description:
              language === "en"
                ? "Implementation of a new modular, highly scalable architecture."
                : "Wdrożenie nowej architektury modularnej o wysokiej skalowalności.",
            technologies: ["React", "TypeScript", "FastAPI"],
          },
        ],
      },
      {
        id: "education",
        type: "education",
        title: language === "en" ? "Education" : "Edukacja",
        items: [
          {
            institution: language === "en" ? "University of Technology" : "Politechnika",
            degree: language === "en" ? "B.Sc. in Engineering" : "Inżynier",
            field_of_study: language === "en" ? "Computer Science" : "Informatyka",
            start_date: "2016",
            end_date: "2020",
          },
        ],
      },
      {
        id: "clause",
        type: "clause",
        title: language === "en" ? "GDPR Clause" : "Klauzula RODO",
        content:
          language === "en"
            ? "I agree to the processing of personal data provided in this document for realising the recruitment process pursuant to GDPR."
            : "Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z RODO.",
      },
    ],
  };
}

export function normalizeLayoutSchema(
  rawLayout: CVLayoutSchema | CandidateSectionBlock[] | null | undefined,
  options?: {
    fallbackLanguage?: "pl" | "en";
    fallbackJobTitle?: string | null;
  }
): CVLayoutSchema {
  const fallbackLang = options?.fallbackLanguage || "pl";

  if (rawLayout && typeof rawLayout === "object" && "sections" in rawLayout) {
    return {
      ...rawLayout,
      full_name: rawLayout.full_name || "Jan Kowalski",
      job_title: rawLayout.job_title ?? options?.fallbackJobTitle ?? null,
      language: rawLayout.language || fallbackLang,
      sections: Array.isArray(rawLayout.sections) ? rawLayout.sections : [],
      styling: rawLayout.styling || DEFAULT_CV_STYLING,
    };
  }

  return {
    full_name: "Jan Kowalski",
    job_title: options?.fallbackJobTitle ?? null,
    language: fallbackLang,
    sections: Array.isArray(rawLayout) ? rawLayout : [],
    styling: DEFAULT_CV_STYLING,
  };
}
