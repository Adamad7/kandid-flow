"""Deterministic pre-parser for job offers (language, seniority, contracts, tech, work model)."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.inbox import SalaryPeriodType
from app.schemas.job import JobLanguageType, WorkModelType

if TYPE_CHECKING:
    from app.models.job import JobOffer

# ---------------------------------------------------------------------------
# Work model detection & sanitization (shared with job_parser.py)
# ---------------------------------------------------------------------------

HYBRID_DETECTION_REGEX = re.compile(
    r"(?:"
    r"hybrydow[a-ząćęłńóśźż]*"
    r"|\bhybrid\b"
    r"|\d+\s*(?:-\s*\d+)?\s*dn[i|ia].*?w\s+biurze"
    r"|w\s+biurze\s+\d+\s*(?:-\s*\d+)?\s*dn[i|ia]"
    r"|dni\s+w\s+tygodniu\s+w\s+biurze"
    r"|obecnoś[cć]\s+w\s+biurze"
    r"|wizyt[y|a]?\s+w\s+biurze"
    r"|\d+\s*(?:-\s*\d+)?\s*days?\s+(?:a|per)\s+(?:week|month)\s+"
    r"(?:in\s+(?:the\s+)?office|on[- ]?site)"
    r"|początkowo.*?(?:biur|stacjonarn).*?hybryd"
    r"|wdrożeni[a-ząćęłńóśźż]*.*?(?:biur|stacjonarn)"
    r"|onboarding.*?(?:biur|stacjonarn)"
    r")",
    re.IGNORECASE,
)

TRANSITIONAL_HYBRID_REGEX = re.compile(
    r"(?:"
    r"początkowo[^\.\n]*?(?:biur|stacjonarn)[^\.\n]*?hybryd[^\.\n]*"
    r"|wdrożeni[a-ząćęłńóśźż]*[^\.\n]*?(?:biur|stacjonarn)[^\.\n]*"
    r"|onboarding[^\.\n]*?(?:biur|stacjonarn)[^\.\n]*"
    r")",
    re.IGNORECASE,
)

# Concise factual schedule extraction patterns for hybrid arrangements
HYBRID_SCHEDULE_REGEX = re.compile(
    r"(?:"
    r"\d+\s*(?:-\s*\d+)?\s*dn[i|ia]\s+(?:w\s+tygodniu|w\s+miesiącu|tyg\.|mies\.)(?:\s+w\s+biurze)?(?:\s+w\s+[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+)?"
    r"|(?:praca\s+w\s+biurze|obecność\s+w\s+biurze|w\s+biurze)\s+\d+\s*(?:-\s*\d+)?\s*dn[i|ia]\s+(?:w\s+tygodniu|w\s+miesiącu)"
    r"|\d+\s*(?:-\s*\d+)?\s*days?\s+(?:a|per)\s+(?:week|month)\s+"
    r"(?:in\s+(?:the\s+)?office|on[- ]?site)"
    r"|(?:hybrydowo|hybrid)\s*[:\-–]\s*[^.\n;]{4,60}"
    r")",
    re.IGNORECASE,
)

# Ambiguous office/hybrid/onboarding terms that warrant an AI check when tagged remote/None
AMBIGUOUS_WORK_MODEL_REGEX = re.compile(
    r"\b(?:"
    r"biur[oaeyu]?|biurze|stacjonarn\w*|onsite|on[- ]?site|in[- ]?office"
    r"|hybrid|hybryd\w*|onboarding\w*|wdrożeni\w*|obecnoś[cć]"
    r")\b",
    re.IGNORECASE,
)

PAREN_REMARKS_REGEX = re.compile(
    r"\s*[\(\[][^)\]]*(?:[\)\]]|$)",
    re.IGNORECASE | re.DOTALL,
)

META_REASONING_REGEX = re.compile(
    r"\b(?:"
    r"mention|description|provided|stated|specified|no office|"
    r"brak wzmianki|brak informacji|not defined|per the|"
    r"attendance rule|cannot assume|re-reading|i must set|"
    r"based strictly|given the ambiguity|therefore|given that|"
    r"clarification|default to remote"
    r")\b",
    re.IGNORECASE,
)
COT_MARKERS_REGEX = META_REASONING_REGEX

GENERIC_WORK_MODEL_LABELS = {
    "zdalnie",
    "zdalna",
    "praca zdalna",
    "w pełni zdalna",
    "100% zdalnie",
    "100% zdalna",
    "remote",
    "fully remote",
    "100% remote",
    "stacjonarnie",
    "stacjonarna",
    "praca stacjonarna",
    "onsite",
    "on-site",
    "office",
    "brak",
    "brak informacji",
    "brak danych",
    "nie podano",
    "not specified",
    "not defined",
    "null",
    "none",
    "n/a",
    "-",
}

GENERIC_WORK_MODEL_REGEX = re.compile(
    r"^(?:"
    r"(?:(?:w\s+)?100%|pełna|w\s+pełni|fully)?\s*(?:praca\s+)?(?:zdalna|zdalnie|remote)(?:\s+praca)?"
    r"|(?:w\s+pełni\s+)?(?:praca\s+)?(?:stacjonarna|stacjonarnie|onsite|on-site|biuro)(?:\s+praca)?"
    r"|brak(?:\s+informacji|\s+danych|\s+wzmianki)?"
    r"|nie\s+podano"
    r"|not\s+(?:specified|defined)"
    r"|null|none|n/a|-"
    r")$",
    re.IGNORECASE,
)


def sanitize_work_model_details(details: str | None) -> str | None:
    """Sanitize and clean work_model_details string.

    Strips parenthetical commentary, nullifies generic labels ('zdalnie', 'remote', etc.)
    and meta-reasoning/chain-of-thought leaks, and enforces a maximum length of 80 characters.
    """
    if not details or not isinstance(details, str):
        return None

    clean = details.strip()
    if not clean or clean.lower() in ("null", "none", "n/a", "-"):
        return None

    clean = PAREN_REMARKS_REGEX.sub("", clean).strip()
    clean = re.sub(r"[\s,;:\.\-]+$", "", clean).strip()

    if (
        not clean
        or clean.lower() in GENERIC_WORK_MODEL_LABELS
        or GENERIC_WORK_MODEL_REGEX.match(clean)
    ):
        return None

    if META_REASONING_REGEX.search(clean) or not any(c.isalnum() for c in clean):
        return None

    if len(clean) > 80:
        return None

    return clean


# ---------------------------------------------------------------------------
# Language detection
# ---------------------------------------------------------------------------

_PL_DIACRITICS_RE = re.compile(r"[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]")
_PL_STOPWORDS_RE = re.compile(
    r"\b(?:"
    r"praca|oferujemy|wymagania|oczekujemy|doświadczenie|znajomość|stanowisko|"
    r"zakres|obowiązków|mile|widziane|benefity|wynagrodzenie|umowa|zdalna|"
    r"hybrydowa|stacjonarna|biuro|biurze|zespół|zespole|tworzenie|rozwój|"
    r"pracy|przez|oraz|jako|dla|przy|lub|będzie|naszym|poszukujemy|szukamy|"
    r"kandydat|aplikuj|projekty|projektów|technologie|umiejętności|praktyka"
    r")\b",
    re.IGNORECASE,
)
_EN_STOPWORDS_RE = re.compile(
    r"\b(?:"
    r"requirements|responsibilities|offer|experience|skills|knowledge|working|"
    r"with|and|the|for|our|team|benefits|looking|position|role|strong|years|"
    r"ability|develop|build|design|remote|hybrid|onsite|required|preferred|"
    r"qualifications|must|nice|about|company|join|opportunity|salary|work"
    r")\b",
    re.IGNORECASE,
)


def detect_language(text: str, title: str | None = None) -> JobLanguageType:
    """Detect primary language ('pl' or 'en') using stopwords and Polish diacritics."""
    combined = f"{title or ''} {text or ''}".strip()
    if not combined:
        return "pl"

    pl_words = len(_PL_STOPWORDS_RE.findall(combined))
    en_words = len(_EN_STOPWORDS_RE.findall(combined))
    diacritics = len(_PL_DIACRITICS_RE.findall(combined))

    pl_score = pl_words * 2 + (1 if diacritics >= 3 else 0) + (2 if diacritics >= 8 else 0)
    en_score = en_words * 2

    if en_score > pl_score:
        return "en"
    if pl_score > 0:
        return "pl"
    if diacritics >= 2:
        return "pl"
    return "pl"


# ---------------------------------------------------------------------------
# Experience level detection
# ---------------------------------------------------------------------------

_LEVEL_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "Lead",
        re.compile(
            r"(?<![A-Za-z0-9_])(?:tech\s+lead|team\s+lead|lead|lider|head\s+of|principal|staff|architect)(?![A-Za-z0-9_])",
            re.IGNORECASE,
        ),
    ),
    (
        "Intern",
        re.compile(
            r"(?<![A-Za-z0-9_])(?:intern|internship|trainee|stażysta|staż|praktykant|praktyki)(?![A-Za-z0-9_])",
            re.IGNORECASE,
        ),
    ),
    (
        "Senior",
        re.compile(
            r"(?<![A-Za-z0-9_])(?:senior|sr\.?|starszy|ekspert|expert)(?![A-Za-z0-9_])",
            re.IGNORECASE,
        ),
    ),
    (
        "Junior",
        re.compile(
            r"(?<![A-Za-z0-9_])"
            r"(?:junior|jr\.?|młodszy|mlodszy|początkując[yae]|entry[- ]?level)"
            r"(?![A-Za-z0-9_])",
            re.IGNORECASE,
        ),
    ),
    (
        "Mid",
        re.compile(
            r"(?<![A-Za-z0-9_])(?:mid|regular|intermediate|middle|średni\s+szczebel)(?![A-Za-z0-9_])",
            re.IGNORECASE,
        ),
    ),
]

_EXPLICIT_LEVEL_LABEL_RE = re.compile(
    r"(?:poziom(?:\s+stanowiska)?|seniority(?:\s+level)?|experience\s+level|level)\s*[:\-–]\s*([^\n,;]{2,40})",
    re.IGNORECASE,
)

_TITLE_LIKE_LEVEL_IN_TEXT_RE = re.compile(
    r"\b(?:intern|trainee|stażysta|junior|mid|regular|senior|tech\s+lead|team\s+lead)\s+"
    r"(?:developer|engineer|programista|specjalista|architect|devops|qa|analyst|designer)\b",
    re.IGNORECASE,
)


def _match_level(source: str) -> str | None:
    for canonical, pattern in _LEVEL_PATTERNS:
        if pattern.search(source):
            return canonical
    return None


def detect_experience_level(
    raw_level: str | None,
    title: str | None,
    text: str,
) -> str | None:
    """Normalize experience_level_raw or infer seniority from title/description."""
    if raw_level and raw_level.strip():
        matched = _match_level(raw_level)
        if matched:
            return matched

    if title and title.strip():
        matched = _match_level(title)
        if matched:
            return matched

    if text:
        label_match = _EXPLICIT_LEVEL_LABEL_RE.search(text[:2500])
        if label_match:
            matched = _match_level(label_match.group(1))
            if matched:
                return matched

        role_match = _TITLE_LIKE_LEVEL_IN_TEXT_RE.search(text[:1500])
        if role_match:
            matched = _match_level(role_match.group(0))
            if matched:
                return matched

    return None


# ---------------------------------------------------------------------------
# Contract type detection
# ---------------------------------------------------------------------------

_CONTRACT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "B2B",
        re.compile(
            r"\b(?:b2b|kontrakt\s+b2b|business[- ]to[- ]business|"
            r"działalność\s+gospodarcza|jdg|self[- ]?employed)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "UoP",
        re.compile(
            r"\b(?:uop|umow[aęyą]\s+o\s+prac[ęe]|employment\s+contract|contract\s+of\s+employment|permanent\s+contract)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "UZ",
        re.compile(
            r"\b(?:uz|umow[aęyą]\s+zleceni[ea]|mandate\s+contract|contract\s+of\s+mandate)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "UoD",
        re.compile(
            r"\b(?:uod|umow[aęyą]\s+o\s+dzie[łl]o|contract\s+for\s+specific\s+work)\b",
            re.IGNORECASE,
        ),
    ),
]


def _extract_contracts_from_text(source: str) -> list[str]:
    found: list[str] = []
    for canonical, pattern in _CONTRACT_PATTERNS:
        if pattern.search(source):
            found.append(canonical)
    return found


def detect_contract_type(
    raw_contract: str | None,
    salary_raw: str | None,
    text: str,
) -> str | None:
    """Normalize contract_type_raw or extract contract types (B2B, UoP, UZ, UoD)."""
    if raw_contract and raw_contract.strip():
        matches = _extract_contracts_from_text(raw_contract)
        if matches:
            return " / ".join(matches)

    combined = " ".join(p for p in (salary_raw or "", text or "") if p)
    if combined:
        matches = _extract_contracts_from_text(combined)
        if matches:
            return " / ".join(matches)

    return None


# ---------------------------------------------------------------------------
# Requirement / benefit section splitting
# ---------------------------------------------------------------------------

_NFJ_MUST_PREFIX_RE = re.compile(r"^\[\s*must[\s-]+have\s*\]\s*[:\-–]?\s*", re.IGNORECASE)
_NFJ_NICE_PREFIX_RE = re.compile(
    r"^\[\s*nice(?:[\s-]+to)?[\s-]+have\s*\]\s*[:\-–]?\s*", re.IGNORECASE
)
_BULLET_PREFIX_RE = re.compile(r"^(?:[-*•◦▪‣►▸]+|\d+[.)])\s+")
_HEADING_PREFIX_RE = re.compile(r"^#{1,6}\s*")

_MUST_HAVE_HEADINGS = {
    "wymagania",
    "nasze wymagania",
    "wymagania obowiązkowe",
    "wymagania niezbędne",
    "oczekujemy",
    "czego oczekujemy",
    "kogo szukamy",
    "profil kandydata",
    "niezbędne",
    "requirements",
    "our requirements",
    "must have",
    "must-have",
    "required",
    "required skills",
    "what we expect",
    "who you are",
    "qualifications",
    "your profile",
    "mandatory",
    "mandatory skills",
    "aplikuj, jeśli",
    "aplikuj jeśli",
    "kogo poszukujemy",
}

_NICE_TO_HAVE_HEADINGS = {
    "mile widziane",
    "dodatkowo docenimy",
    "dodatkowe atuty",
    "dodatkowe wymagania",
    "atutem będzie",
    "będzie atutem",
    "nice to have",
    "nice-to-have",
    "additional",
    "additional skills",
    "bonus",
    "plus",
    "preferred",
    "preferred skills",
    "good to have",
    "optional",
}

_BENEFITS_HEADINGS = {
    "oferujemy",
    "co oferujemy",
    "benefity",
    "nasze benefity",
    "dlaczego warto",
    "zapewniamy",
    "we offer",
    "what we offer",
    "benefits",
    "perks",
    "perks and benefits",
    "benefits and perks",
    "why join us",
    "our offer",
    "to masz na bank",
    "na bank zadbamy dla ciebie o",
    "advantages of contracting with us",
}

_STOP_HEADINGS = {
    "o firmie",
    "o nas",
    "kim jesteśmy",
    "about us",
    "about the company",
    "obowiązki",
    "zakres obowiązków",
    "twoje zadania",
    "responsibilities",
    "your role",
    "what you will do",
    "rodo",
    "gdpr",
    "klauzula",
    "klauzula rodo",
    "klauzula informacyjna",
    "etapy rekrutacji",
    "recruitment process",
    "informacje o projekcie",
    "about the project",
}


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for raw in items:
        clean = re.sub(r"\s+", " ", raw).strip()
        if not clean:
            continue
        key = clean.lower()
        if key not in seen:
            seen.add(key)
            result.append(clean)
    return result


def _normalize_heading_label(line: str) -> str:
    stripped = _HEADING_PREFIX_RE.sub("", line.strip())
    stripped = stripped.strip("*_").rstrip(":").strip()
    return re.sub(r"\s+", " ", stripped).lower()


def _classify_heading(line: str) -> str | None:
    raw_stripped = line.strip()
    if not raw_stripped or len(raw_stripped) > 80:
        return None
    is_markdown_heading = raw_stripped.startswith("#")
    is_bold_heading = raw_stripped.startswith("**") and raw_stripped.endswith(("**", "**:"))
    ends_with_colon = raw_stripped.endswith(":")
    label = _normalize_heading_label(raw_stripped)

    if label in _MUST_HAVE_HEADINGS:
        return "must_have"
    if label in _NICE_TO_HAVE_HEADINGS:
        return "nice_to_have"
    if label in _BENEFITS_HEADINGS:
        return "benefits"
    if label in _STOP_HEADINGS:
        return "stop"

    if is_markdown_heading or is_bold_heading or ends_with_colon:
        for h in _NICE_TO_HAVE_HEADINGS:
            if h in label:
                return "nice_to_have"
        for h in _BENEFITS_HEADINGS:
            if h in label:
                return "benefits"
        for h in _MUST_HAVE_HEADINGS:
            if h in label:
                return "must_have"
        for h in _STOP_HEADINGS:
            if h in label:
                return "stop"
        if is_markdown_heading:
            return "stop"

    return None


def _parse_markdown_sections(description_text: str) -> tuple[list[str], list[str], list[str]]:
    """Extract must_have, nice_to_have, and benefits bullets from Markdown/labeled sections."""
    must_items: list[str] = []
    nice_items: list[str] = []
    benefit_items: list[str] = []

    if not description_text:
        return must_items, nice_items, benefit_items

    current_section: str | None = None
    for raw_line in description_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        heading_type = _classify_heading(line)
        if heading_type is not None:
            current_section = None if heading_type == "stop" else heading_type
            continue

        if current_section is None:
            continue

        is_bullet = bool(_BULLET_PREFIX_RE.match(line))
        clean_item = _BULLET_PREFIX_RE.sub("", line).strip()
        if not clean_item:
            continue

        # Accept explicit bullet items or concise standalone lines inside a labeled section
        if is_bullet or len(clean_item) <= 180:
            if current_section == "must_have":
                must_items.append(clean_item)
            elif current_section == "nice_to_have":
                nice_items.append(clean_item)
            elif current_section == "benefits":
                benefit_items.append(clean_item)

    return (
        _dedupe_preserve_order(must_items),
        _dedupe_preserve_order(nice_items),
        _dedupe_preserve_order(benefit_items),
    )


def split_requirements_and_benefits(
    must_have_raw: list[str],
    nice_to_have_raw: list[str],
    benefits_raw: list[str],
    requirements_raw: list[str],
    description_text: str,
) -> tuple[list[str], list[str], list[str]]:
    """Split and deduplicate must-have, nice-to-have, and benefits from payload + description."""
    must_have = list(must_have_raw)
    nice_to_have = list(nice_to_have_raw)
    benefits = list(benefits_raw)
    unprefixed_reqs: list[str] = []

    for req in requirements_raw:
        if not isinstance(req, str):
            continue
        item = req.strip()
        if not item:
            continue
        if _NFJ_MUST_PREFIX_RE.match(item):
            cleaned = _NFJ_MUST_PREFIX_RE.sub("", item).strip()
            if cleaned:
                must_have.append(cleaned)
        elif _NFJ_NICE_PREFIX_RE.match(item):
            cleaned = _NFJ_NICE_PREFIX_RE.sub("", item).strip()
            if cleaned:
                nice_to_have.append(cleaned)
        else:
            unprefixed_reqs.append(item)

    md_must, md_nice, md_benefits = _parse_markdown_sections(description_text)

    if not must_have:
        must_have = md_must if md_must else unprefixed_reqs
    elif len(must_have) < 2 and not md_must and unprefixed_reqs:
        must_have.extend(unprefixed_reqs)

    if not must_have and unprefixed_reqs:
        must_have = unprefixed_reqs

    if not nice_to_have and md_nice:
        nice_to_have = md_nice

    if not benefits and md_benefits:
        benefits = md_benefits

    return (
        _dedupe_preserve_order(must_have),
        _dedupe_preserve_order(nice_to_have),
        _dedupe_preserve_order(benefits),
    )


# ---------------------------------------------------------------------------
# Tech stack extraction
# ---------------------------------------------------------------------------


def _tp(pattern: str, ignore_case: bool = True) -> re.Pattern[str]:
    """Build a boundary-safe regex pattern for an IT technology token."""
    flags = re.IGNORECASE if ignore_case else 0
    return re.compile(rf"(?<![A-Za-z0-9_]){pattern}(?![A-Za-z0-9_])", flags)


# (Canonical name, regex pattern)
_TECH_DICTIONARY: list[tuple[str, re.Pattern[str]]] = [
    ("Python", _tp("Python")),
    ("FastAPI", _tp("FastAPI")),
    ("Django", _tp("Django")),
    ("Flask", _tp("Flask")),
    ("SQLAlchemy", _tp("SQLAlchemy")),
    ("Pydantic", _tp("Pydantic")),
    ("TypeScript", _tp("TypeScript")),
    ("JavaScript", _tp("JavaScript")),
    ("React", _tp(r"React(?:\.js|JS)?")),
    ("Next.js", _tp(r"Next\.?js")),
    ("Node.js", _tp(r"Node\.?js")),
    ("NestJS", _tp(r"Nest\.?JS")),
    ("Vue.js", _tp(r"Vue(?:\.js|JS)?")),
    ("Nuxt.js", _tp(r"Nuxt(?:\.js|JS)?")),
    ("Angular", _tp("Angular")),
    ("Svelte", _tp("Svelte")),
    ("C#", _tp("C#")),
    ("C++", _tp(r"C\+\+")),
    (".NET", _tp(r"\.NET(?:\s*Core)?")),
    ("ASP.NET", _tp(r"ASP\.NET(?:\s*Core)?")),
    ("Java", re.compile(r"(?<![A-Za-z0-9_])Java(?![A-Za-z0-9_]|Script)", re.IGNORECASE)),
    ("Spring Boot", _tp(r"Spring(?:\s+Boot)?")),
    ("Kotlin", _tp("Kotlin")),
    ("Flutter", _tp("Flutter")),
    ("Dart", _tp("Dart")),
    ("Swift", _tp("Swift")),
    ("Scala", _tp("Scala")),
    (
        "Go",
        re.compile(
            r"(?<![A-Za-z0-9_])Golang(?![A-Za-z0-9_])"
            r"|(?:(?<=język\s)|(?<=programista\s))Go(?![A-Za-z0-9_])"
            r"|(?<![A-Za-z0-9_])Go(?=\s*(?:Developer|Engineer|lang|[,/\)\|•]))",
        ),
    ),
    ("Rust", _tp("Rust")),
    ("PHP", _tp("PHP")),
    ("Laravel", _tp("Laravel")),
    ("Symfony", _tp("Symfony")),
    ("Ruby", _tp("Ruby")),
    ("Ruby on Rails", _tp(r"Ruby\s+on\s+Rails")),
    ("SQL", _tp("SQL")),
    ("PostgreSQL", _tp(r"Postgre(?:SQL|s)")),
    ("MySQL", _tp("MySQL")),
    ("SQLite", _tp("SQLite")),
    ("MongoDB", _tp("MongoDB")),
    ("Redis", _tp("Redis")),
    ("Kafka", _tp(r"(?:Apache\s+)?Kafka")),
    ("RabbitMQ", _tp("RabbitMQ")),
    ("Elasticsearch", _tp("Elasticsearch")),
    ("Docker", _tp("Docker")),
    ("Kubernetes", _tp(r"(?:Kubernetes|K8s)")),
    ("Helm", _tp("Helm")),
    ("Terraform", _tp("Terraform")),
    ("Ansible", _tp("Ansible")),
    ("AWS", _tp("AWS", ignore_case=False)),
    ("Azure", _tp(r"(?:Microsoft\s+)?Azure")),
    ("GCP", _tp(r"(?:GCP|Google\s+Cloud(?:\s+Platform)?)")),
    ("Linux", _tp("Linux")),
    ("Bash", _tp("Bash")),
    ("Git", re.compile(r"(?<![A-Za-z0-9_])Git(?![A-Za-z0-9_]|Hub|Lab)", re.IGNORECASE)),
    ("GitHub Actions", _tp(r"GitHub\s+Actions")),
    ("GitLab CI", _tp(r"GitLab\s+CI(?:/CD)?")),
    ("Jenkins", _tp("Jenkins")),
    ("CI/CD", _tp("CI/CD")),
    ("GraphQL", _tp("GraphQL")),
    ("REST API", _tp(r"REST(?:\s*API|ful)?")),
    ("gRPC", _tp("gRPC")),
    ("PyTorch", _tp("PyTorch")),
    ("TensorFlow", _tp("TensorFlow")),
    ("LangChain", _tp("LangChain")),
    ("Pandas", _tp("Pandas")),
    ("Spark", _tp(r"(?:Apache\s+)?Spark")),
    ("Airflow", _tp(r"(?:Apache\s+)?Airflow")),
    ("Snowflake", _tp("Snowflake")),
    ("Prometheus", _tp("Prometheus")),
    ("Grafana", _tp("Grafana")),
    ("Playwright", _tp("Playwright")),
    ("Selenium", _tp("Selenium")),
    ("Cypress", _tp("Cypress")),
    ("Pytest", _tp("pytest")),
    ("Tailwind CSS", _tp(r"Tailwind(?:\s*CSS)?")),
    ("HTML", _tp("HTML5?")),
    ("CSS", _tp("CSS3?")),
    ("Nginx", _tp("Nginx")),
]


def extract_tech_stack(
    tech_stack_raw: list[str],
    must_have: list[str],
    nice_to_have: list[str],
    title: str | None,
    text: str,
) -> list[str]:
    """Merge tech_stack_raw with canonical dictionary matches across job text."""
    result: list[str] = []
    seen_lower: set[str] = set()

    for raw in tech_stack_raw:
        if not isinstance(raw, str):
            continue
        clean = raw.strip()
        if not clean:
            continue
        key = clean.lower()
        if key not in seen_lower:
            seen_lower.add(key)
            result.append(clean)

    search_corpus = "\n".join(
        part
        for part in (
            title or "",
            "\n".join(must_have),
            "\n".join(nice_to_have),
            text or "",
        )
        if part
    )

    for canonical, pattern in _TECH_DICTIONARY:
        key = canonical.lower()
        if key in seen_lower:
            continue
        # Also skip if already represented with level suffix like "Python (advanced)"
        if any(
            existing == key or existing.startswith(f"{key} (") or existing.startswith(f"{key}/")
            for existing in seen_lower
        ):
            continue
        if pattern.search(search_corpus):
            seen_lower.add(key)
            result.append(canonical)

    return result


# ---------------------------------------------------------------------------
# Description cleanup for LLM prompt compression
# ---------------------------------------------------------------------------

_GDPR_CLAUSE_RE = re.compile(
    r"(?:^|\n)(?:#{1,6}\s*)?(?:"
    r"klauzula\s+(?:rodo|informacyjna)"
    r"|rodo\b"
    r"|gdpr\b"
    r"|wyrażam\s+zgodę\s+na\s+przetwarzanie"
    r"|administratorem\s+(?:twoich|pani/pana|państwa)\s+danych\s+osobowych"
    r"|informujemy,\s+że\s+administratorem\s+danych"
    r"|prosimy\s+o\s+(?:zawarcie|dopisanie)\s+w\s+cv\s+klauzuli"
    r"|please\s+include\s+the\s+following\s+clause"
    r"|data\s+protection\s+notice"
    r").*$",
    re.IGNORECASE | re.DOTALL,
)

_ABOUT_US_SECTION_RE = re.compile(
    r"(?:^|\n)(?:#{1,6}\s*|\*\*)\s*(?:o\s+firmie|o\s+nas|kim\s+jesteśmy|about\s+us|about\s+the\s+company)\s*(?:\*\*|:)?\s*\n"
    r"(?:(?!\n#{1,6}\s).)*",
    re.IGNORECASE | re.DOTALL,
)


_LINKEDIN_NOISE_LINE_RE = re.compile(
    r"^(?:Promowane przez zatrudniającego\s*·?\s*)?"
    r"Odpowiedzi\s+(?:są\s+)?zarządzane\s+poza\s+LinkedIn\.?$",
    re.IGNORECASE | re.MULTILINE,
)


def prepare_description_for_llm(
    raw_text: str,
    max_chars: int = 4500,
    strip_about_us: bool = True,
) -> str:
    """Strip GDPR/RODO clauses and boilerplate footers, collapse whitespace, cap at max_chars."""
    if not raw_text:
        return ""

    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    text = _LINKEDIN_NOISE_LINE_RE.sub("", text)

    # Strip GDPR/RODO footer clauses if substantial content precedes them
    gdpr_match = _GDPR_CLAUSE_RE.search(text)
    if gdpr_match and gdpr_match.start() >= 20:
        text = text[: gdpr_match.start()]

    # Strip boilerplate "O firmie" / "About us" section when company is already known
    if strip_about_us:
        stripped_about = _ABOUT_US_SECTION_RE.sub("\n", text)
        if len(stripped_about.strip()) >= 20:
            text = stripped_about

    # Collapse excess spaces/tabs per line and excess blank lines
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()

    if len(cleaned) > max_chars:
        cleaned = cleaned[:max_chars].rstrip()

    return cleaned


# ---------------------------------------------------------------------------
# Deterministic salary extraction
# ---------------------------------------------------------------------------

_SALARY_NUM_TOKEN = r"(?:\d{1,3}(?:[\s\u00a0]\d{3})+|\d+(?:[.,]\d+)?)"
_SALARY_MULT_TOKEN = r"(?:k(?![A-Za-z0-9_])|tys\.?)"
_SALARY_SUFFIX_CURR = (
    r"(?:PLN|złotych|zlotych|złoty|zloty|zł|zl|EUR|euro|€|USD|\$|GBP|£)"
    r"(?![A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])"
)
_SALARY_PREFIX_CURR = r"(?<![A-Za-z0-9])(?:PLN|EUR|USD|GBP|€|\$|£)(?=\s*\d)"
_SALARY_PERIOD_UNIT = (
    r"(?:"
    r"(?:/|\bper\s+|\bza\s+|\bna\s+)\s*"
    r"(?:godzin[ęea]?|godz\.?|rbh|hours?|hr|h|dzie[ńn]|dzien|days?|md|"
    r"miesi[aą]c|mies\.?|msc|months?|mo)"
    r"(?![A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])"
    r"|\b(?:godzinowo|hourly|dziennie|daily|miesięcznie|miesiecznie|monthly|rbh)"
    r"(?![A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])"
    r")"
)
_SALARY_TAX_QUALIFIER = r"(?:\s*(?:brutto|netto|gross|net))?"

_SALARY_SUFFIX_RANGE_RE = re.compile(
    rf"(?<![A-Za-z0-9.,])(?:(?:\b(?:od|from)\s+)?(?P<n1>{_SALARY_NUM_TOKEN})\s*(?P<m1>{_SALARY_MULT_TOKEN})?"
    rf"\s*(?:-|–|—|\bdo\b|\bto\b)\s*"
    rf"(?P<n2>{_SALARY_NUM_TOKEN})\s*(?P<m2>{_SALARY_MULT_TOKEN})?"
    rf"\s*(?P<curr>{_SALARY_SUFFIX_CURR})"
    rf"{_SALARY_TAX_QUALIFIER}(?P<period>\s*{_SALARY_PERIOD_UNIT})?{_SALARY_TAX_QUALIFIER})",
    re.IGNORECASE,
)

_SALARY_PREFIX_RANGE_RE = re.compile(
    rf"(?P<curr>{_SALARY_PREFIX_CURR})\s*(?P<n1>{_SALARY_NUM_TOKEN})\s*(?P<m1>{_SALARY_MULT_TOKEN})?"
    rf"\s*(?:-|–|—|\bdo\b|\bto\b)\s*"
    rf"(?:{_SALARY_PREFIX_CURR}\s*)?(?P<n2>{_SALARY_NUM_TOKEN})\s*(?P<m2>{_SALARY_MULT_TOKEN})?"
    rf"{_SALARY_TAX_QUALIFIER}(?P<period>\s*{_SALARY_PERIOD_UNIT})?{_SALARY_TAX_QUALIFIER}",
    re.IGNORECASE,
)

_SALARY_SUFFIX_SINGLE_RE = re.compile(
    rf"(?P<bound>\b(?:od|do|from|up\s+to|min\.?|max\.?)\s+)?"
    rf"(?<![A-Za-z0-9.,])(?P<n1>{_SALARY_NUM_TOKEN})\s*(?P<m1>{_SALARY_MULT_TOKEN})?"
    rf"\s*(?P<curr>{_SALARY_SUFFIX_CURR})"
    rf"{_SALARY_TAX_QUALIFIER}(?P<period>\s*{_SALARY_PERIOD_UNIT})?{_SALARY_TAX_QUALIFIER}",
    re.IGNORECASE,
)

_SALARY_PREFIX_SINGLE_RE = re.compile(
    rf"(?P<bound>\b(?:od|do|from|up\s+to|min\.?|max\.?)\s+)?"
    rf"(?P<curr>{_SALARY_PREFIX_CURR})\s*(?P<n1>{_SALARY_NUM_TOKEN})\s*(?P<m1>{_SALARY_MULT_TOKEN})?"
    rf"{_SALARY_TAX_QUALIFIER}(?P<period>\s*{_SALARY_PERIOD_UNIT})?{_SALARY_TAX_QUALIFIER}",
    re.IGNORECASE,
)


def _normalize_extracted_currency(raw_curr: str | None) -> str | None:
    if not raw_curr:
        return None
    low = raw_curr.strip().lower()
    if low in ("pln", "zł", "zl", "złoty", "zloty", "złotych", "zlotych"):
        return "PLN"
    if low in ("eur", "euro", "€"):
        return "EUR"
    if low in ("usd", "$"):
        return "USD"
    if low in ("gbp", "£"):
        return "GBP"
    return None


def _normalize_extracted_period(
    raw_period: str | None,
    ref_amount: int | None,
) -> SalaryPeriodType | None:
    if raw_period:
        low = raw_period.strip().lower()
        if any(tok in low for tok in ("godz", "hour", "hr", "rbh")) or re.search(
            r"(?:/|\bper\s+|\bza\s+|\bna\s+)\s*h\b", low
        ):
            return "hour"
        if any(tok in low for tok in ("dzie", "day", "md")):
            return "day"
        if any(tok in low for tok in ("mies", "month", "msc", "mo")):
            return "month"
    if ref_amount is not None and ref_amount >= 1000:
        return "month"
    return None


def _parse_salary_number(raw_num: str, mult: str | None) -> float | None:
    cleaned = re.sub(r"[\s\u00a0]+", "", raw_num).replace(",", ".")
    try:
        val = float(cleaned)
    except ValueError:
        return None
    if mult:
        val *= 1000.0
    return val


def extract_salary_from_text(
    text: str,
) -> tuple[int | None, int | None, str | None, SalaryPeriodType | None]:
    """Deterministically extract salary range, currency, and period from PL/EN offer text."""
    if not text:
        return (None, None, None, None)

    for range_re in (_SALARY_SUFFIX_RANGE_RE, _SALARY_PREFIX_RANGE_RE):
        match = range_re.search(text)
        if not match:
            continue
        curr = _normalize_extracted_currency(match.group("curr"))
        m1 = match.group("m1")
        m2 = match.group("m2")
        v1 = _parse_salary_number(match.group("n1"), m1)
        v2 = _parse_salary_number(match.group("n2"), m2)
        if v1 is None or v2 is None:
            continue
        # Handle shorthand ranges like '8-12k PLN' where multiplier is only on upper bound
        if m2 and not m1 and v1 < 1000:
            v1 *= 1000.0
        sal_min = int(round(v1))
        sal_max = int(round(v2))
        if sal_min <= 0 or sal_max <= 0 or sal_min > 1_000_000 or sal_max > 1_000_000:
            continue
        if sal_min > sal_max:
            sal_min, sal_max = sal_max, sal_min
        period = _normalize_extracted_period(match.group("period"), sal_max)
        return (sal_min, sal_max, curr, period)

    for single_re in (_SALARY_SUFFIX_SINGLE_RE, _SALARY_PREFIX_SINGLE_RE):
        match = single_re.search(text)
        if not match:
            continue
        curr = _normalize_extracted_currency(match.group("curr"))
        v1 = _parse_salary_number(match.group("n1"), match.group("m1"))
        if v1 is None:
            continue
        amount = int(round(v1))
        if amount <= 0 or amount > 1_000_000:
            continue
        bound = (match.group("bound") or "").strip().lower()
        period = _normalize_extracted_period(match.group("period"), amount)
        if bound.startswith(("od", "from", "min")):
            return (amount, None, curr, period)
        if bound.startswith(("do", "up", "max")):
            return (None, amount, curr, period)
        return (amount, amount, curr, period)

    return (None, None, None, None)


# ---------------------------------------------------------------------------
# Heuristic orchestration
# ---------------------------------------------------------------------------


class HeuristicParseResult(BaseModel):
    """Deterministic pre-parse output for a job offer."""

    language: JobLanguageType = Field(default="pl")
    experience_level: str | None = Field(default=None)
    contract_type: str | None = Field(default=None)
    must_have: list[str] = Field(default_factory=list)
    nice_to_have: list[str] = Field(default_factory=list)
    tech_stack: list[str] = Field(default_factory=list)
    benefits: list[str] = Field(default_factory=list)
    work_model: WorkModelType | None = Field(default=None)
    work_model_details: str | None = Field(default=None)
    needs_work_model_ai_check: bool = Field(default=False)
    is_well_structured: bool = Field(default=False)
    salary_min: int | None = Field(default=None)
    salary_max: int | None = Field(default=None)
    salary_currency: str | None = Field(default=None)
    salary_period: SalaryPeriodType | None = Field(default=None)

    model_config = ConfigDict(extra="ignore")


def _resolve_work_model_heuristically(
    initial_work_model: WorkModelType | None,
    initial_details: str | None,
    raw_text: str,
) -> tuple[WorkModelType | None, str | None, bool]:
    """Detect hybrid schedules deterministically or flag ambiguous office mentions for AI."""
    work_model = initial_work_model
    work_model_details = sanitize_work_model_details(initial_details)

    transitional_match = TRANSITIONAL_HYBRID_REGEX.search(raw_text)
    if transitional_match:
        snippet = sanitize_work_model_details(transitional_match.group(0))
        return (
            "hybrid",
            snippet or "Początkowo praca z biura, następnie hybrydowo",
            False,
        )

    if HYBRID_DETECTION_REGEX.search(raw_text):
        schedule_match = HYBRID_SCHEDULE_REGEX.search(raw_text)
        extracted_schedule = (
            sanitize_work_model_details(schedule_match.group(0)) if schedule_match else None
        )
        final_details = (
            extracted_schedule or work_model_details or "Wykryto wymóg pracy hybrydowej w opisie"
        )
        return ("hybrid", final_details, False)

    needs_ai_check = False
    if work_model in ("remote", None) and raw_text and AMBIGUOUS_WORK_MODEL_REGEX.search(raw_text):
        needs_ai_check = True

    return (work_model, work_model_details, needs_ai_check)


def parse_job_heuristically(
    raw_payload: dict[str, Any],
    job: JobOffer | None = None,
) -> HeuristicParseResult:
    """Run deterministic heuristic extraction on a job offer's raw payload and metadata."""
    raw_text = str(raw_payload.get("description_text") or "")
    title = (job.role_title if job and job.role_title else None) or raw_payload.get("title")
    raw_level = raw_payload.get("experience_level_raw")
    raw_contract = raw_payload.get("contract_type_raw")
    salary_raw = raw_payload.get("salary_raw")

    must_have_raw = [str(x) for x in (raw_payload.get("must_have_raw") or []) if x]
    nice_to_have_raw = [str(x) for x in (raw_payload.get("nice_to_have_raw") or []) if x]
    benefits_raw = [str(x) for x in (raw_payload.get("benefits_raw") or []) if x]
    requirements_raw = [str(x) for x in (raw_payload.get("requirements_raw") or []) if x]
    tech_stack_raw = [str(x) for x in (raw_payload.get("tech_stack_raw") or []) if x]

    language = detect_language(raw_text, title)
    experience_level = detect_experience_level(raw_level, title, raw_text)
    contract_type = detect_contract_type(raw_contract, salary_raw, raw_text)
    must_have, nice_to_have, benefits = split_requirements_and_benefits(
        must_have_raw=must_have_raw,
        nice_to_have_raw=nice_to_have_raw,
        benefits_raw=benefits_raw,
        requirements_raw=requirements_raw,
        description_text=raw_text,
    )
    tech_stack = extract_tech_stack(
        tech_stack_raw=tech_stack_raw,
        must_have=must_have,
        nice_to_have=nice_to_have,
        title=title,
        text=raw_text,
    )

    initial_work_model: WorkModelType | None = None
    candidate_wm = (job.work_model if job and job.work_model else None) or raw_payload.get(
        "work_model"
    )
    if candidate_wm in ("remote", "hybrid", "onsite"):
        initial_work_model = candidate_wm  # type: ignore[assignment]

    initial_details = (
        job.work_model_details if job and job.work_model_details else None
    ) or raw_payload.get("work_model_details")

    work_model, work_model_details, needs_work_model_ai_check = _resolve_work_model_heuristically(
        initial_work_model=initial_work_model,
        initial_details=initial_details,
        raw_text=raw_text,
    )

    is_well_structured = len(must_have) >= 2 or (len(must_have) >= 1 and len(tech_stack) >= 2)

    has_existing_salary = (
        (job is not None and (job.salary_min is not None or job.salary_max is not None))
        or raw_payload.get("salary_min") is not None
        or raw_payload.get("salary_max") is not None
    )
    if not has_existing_salary and raw_text:
        sal_min, sal_max, sal_curr, sal_period = extract_salary_from_text(raw_text)
    else:
        sal_min, sal_max, sal_curr, sal_period = None, None, None, None

    return HeuristicParseResult(
        language=language,
        experience_level=experience_level,
        contract_type=contract_type,
        must_have=must_have,
        nice_to_have=nice_to_have,
        tech_stack=tech_stack,
        benefits=benefits,
        work_model=work_model,
        work_model_details=work_model_details,
        needs_work_model_ai_check=needs_work_model_ai_check,
        is_well_structured=is_well_structured,
        salary_min=sal_min,
        salary_max=sal_max,
        salary_currency=sal_curr,
        salary_period=sal_period,
    )
