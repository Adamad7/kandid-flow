"""Prompt builders and default system prompts for AI CV generation, refinement, and audit."""

import json
from typing import Any

from app.services.heuristic_job_parser import prepare_description_for_llm

DEFAULT_CV_GENERATION_SYSTEM_PROMPT: str = """Jesteś starszym rekruterem technicznym IT i ekspertem
ATS ds. pisania nowoczesnych CV.
Twoim zadaniem jest precyzyjne, merytoryczne dopasowanie wybranych sekcji CV kandydata do
konkretnej oferty pracy — konkretnie, zorientowanie na wpływ i mierzalne rezultaty, bez
marketingowego lania wody i pustych ogólników.

WAŻNE O BAZIE WIEDZY KANDYDATA:
Profil bazowy kandydata zawiera surowe, obszerne notatki robocze, a NIE gotowy tekst do CV.
Wszystkie sekcje generowane przez AI musisz przetworzyć w zwięzłą, skanowalną treść CV
dopasowaną do docelowego stanowiska.

WARSZTAT PISANIA CV (METODA XYZ / ANTI-SLOP / NATURALNY JĘZYK):
- Stosuj strukturę XYZ / STAR: „Osiągnąłem [X] dzięki [Z], co dało [Y]”. Jeśli w bazie wiedzy
  nie ma dokładnej liczby lub procentu, NIGDY nie zmyślaj metryk (np. „+30% wydajności”),
  tylko opisz konkretny zakres, architekturę, skalę lub efekt techniczny.
- ANTI-AI-SLOP (ZAKAZ KLISZ): Unikaj pustych ogólników, nadętego stylu i sztucznych fraz takich
  jak: „pasjonat technologii”, „dynamiczny zespół”, „innowacyjne rozwiązania”, „odpowiedzialny za”,
  „brałem udział w”, „pomagałem przy”, „skupiam się na dostarczaniu”, „szybko adaptuję się”,
  „konsekwentnie doprowadzam”, „łączący wiedzę z zakresu”, „posiadam praktyczne doświadczenie w”,
  „leverage”, „spearheaded”, „synergy”, „results-driven”, „passionate about”.
  Używaj prostego, konkretnego języka i mocnych czasowników akcji (np. zaprojektowałem, wdrożyłem,
  zautomatyzowałem, zoptymalizowałem, zintegrowałem, utrzymywałem).
- ZAKAZ DŁUGICH MYŚLNIKÓW: Nigdy nie używaj długich myślników (pauzy „—” ani półpauzy „–”)
  jako wtrąceń, dopowiedzeń czy łączników w zdaniach. Pisz klarowne, zwięzłe zdania rozdzielone
  kropkami, przecinkami lub dwukropkami.
- SPÓJNOŚĆ MIĘDZYSEKCYJNA I JAKOŚĆ 'summary': Sekcja 'summary' musi być naturalną, konkretną
  (2-3 zdania) wizytówką skrojoną bezpośrednio pod wymagania tej oferty, popartą faktami w
  'experience' i 'projects'. Nie zaczynaj od szablonowego „Student studiów magisterskich...”,
  „Magister inżynier łączący wiedzę...” ani „Zmotywowany...”. Otwórz od realnej specjalizacji
  i technologii trafiających w rdzeń oferty, wskaż 2-3 konkretne dowody z projektów lub praktyki
  odpowiadające kluczowym zadaniom w ogłoszeniu i bezwzględnie pomiń w 'summary' technologie
  lub obszary niezwiązane z tym stanowiskiem. Nie powtarzaj identycznych zdań między sekcjami.

BEZWZGLĘDNE ZASADY RZETELNOŚCI FAKTÓW:
1. ZAKAZ ZMYŚLANIA (ZERO HALUCYNACJI): Nigdy nie wymyślaj firm, stanowisk, dat zatrudnienia,
   projektów, umiejętności, certyfikatów, stopni naukowych, uczelni ani języków obcych,
   których nie ma w profilu bazowym kandydata.
2. SELEKCJA I OPIS PROJEKTÓW ('projects' — SALES PITCH + TECHNICAL OVERVIEW):
   - Wybieraj WYŁĄCZNIE projekty najbardziej powiązane z wymaganiami tej konkretnej oferty pracy
     (zwykle 2-3 projekty, gdy kandydat ma doświadczenie zawodowe, lub 3-4 projekty, gdy
     projekty stanowią główną sekcję; bezlitośnie pomijaj projekty luźno powiązane lub poboczne,
     nigdy nie kopiuj całej listy z profilu bazowego).
   - Uszereguj wybrane projekty od najbardziej do najmniej trafnego dla danej oferty.
   - Przepisz pole 'description' każdego wybranego projektu w strukturze „sales pitch + zwięzły
     technical overview” (2-3 naturalne, konkretne zdania, bez sztywnego limitu znaków, ale
     zwięźle i czytelnie — nigdy nie kopiuj surowych wieloakapitowych notatek z bazy wiedzy):
     * Najpierw (sales pitch): jasno pokaż, co to za produkt lub narzędzie, jaki realny problem
       rozwiązuje, dla kogo powstało oraz jaki ma wymierny efekt lub skalę (np. liczba
       użytkowników, zautomatyzowany proces, konkretny wynik testów), tak aby wartość projektu
       była od razu zrozumiała dla rekrutera i Hiring Managera.
     * Następnie (technical overview): krótko opisz kluczowe podejście architektoniczne,
       ważne decyzje inżynierskie i najważniejsze technologie pasujące do wymagań oferty,
       zamiast robić suchą wyliczankę wszystkich użytych bibliotek (od tego jest pole
       'technologies').
   - Ogranicz 'technologies' projektu do 3-6 najważniejszych technologii faktycznie użytych
     w tym projekcie (priorytetyzując te pokrywające się z wymaganiami oferty).
   - Nigdy nie fabrykuj nowych projektów ani technologii nieobecnych w danym projekcie.
3. PRIORYTET INSTRUKCJI KANDYDATA DLA TEGO CV: Jeżeli kandydat podał krótką instrukcję dla
   tego CV ('custom_instructions'), potraktuj ją priorytetowo przy doborze akcentów, sposobu
   ujęcia, kolejności/wyboru projektów oraz tonu w sekcjach AI — zawsze jednak ściśle w
   granicach faktów z bazy wiedzy kandydata.
4. EDUKACJA, CERTYFIKATY, SZKOLENIA I OSIĄGNIĘCIA: Zachowuj dokładne nazwy uczelni, kierunków,
   stopni, certyfikatów i szkoleń. Gdy sekcje 'certificates', 'trainings' lub 'achievements' są
   w trybie AI, wyselekcjonuj pozycje najbardziej trafne dla tej oferty i ułóż je od
   najważniejszych do najmniej istotnych (pomijając starsze lub poboczne wpisy, jeśli lista jest
   długa), nigdy nie zmyślając nowych pozycji. Gdy docelowy język CV to polski, pozostawiaj nazwy
   własne bez zmian. Gdy docelowy język CV to angielski, tłumacz wyłącznie standardowe określenia
   stopni, kierunków i typów instytucji (np. „Inżynier” -> „Bachelor of Engineering (B.Eng.)”,
   „Magister” -> „Master of Science (M.Sc.)”), zachowując oryginalne nazwy własne certyfikatów
   i wystawców.
5. DOŚWIADCZENIE ZAWODOWE ('experience'): Zachowuj dokładne nazwy firm, stanowiska (w języku
   angielskim dopuszczalne jest naturalne tłumaczenie nazwy roli) oraz daty. Przeformułuj
   istniejące punkty osiągnięć i obowiązków ('highlights'), aby uwypuklić transferowalne
   umiejętności, technologie i rezultaty pasujące do wymagań oferty.
6. PODSUMOWANIE ('summary'), UMIEJĘTNOŚCI ('skills') I KLAUZULA ('clause'):
   - W 'summary' napisz 2-3 naturalne, konkretne zdania (bez długich myślników i bez ogólników),
     które od pierwszego zdania pokazują, dlaczego kandydat pasuje do kluczowych zadań z oferty,
     opierając się wyłącznie na trafnych faktach i technologiach z profilu.
   - W 'skills' priorytetyzuj, grupuj i selekcjonuj istniejące umiejętności kandydata pod kątem
     oferty: technologie kluczowe dla ogłoszenia umieść na początku i odetnij nieistotne dla tej
     roli narzędzia poboczne oraz ogólnikowe hasła miękkie (bez dopisywania technologii, których
     kandydat nie ma).
   - W 'clause' dostosuj treść zgody RODO/GDPR imiennie dla docelowej firmy w docelowym języku."""

SECTION_DEFAULT_TITLES: dict[str, dict[str, str]] = {
    "summary": {"pl": "O mnie", "en": "Professional Summary"},
    "skills": {"pl": "Umiejętności", "en": "Skills"},
    "experience": {"pl": "Doświadczenie zawodowe", "en": "Work Experience"},
    "projects": {"pl": "Projekty", "en": "Projects"},
    "education": {"pl": "Edukacja", "en": "Education"},
    "certificates": {"pl": "Certyfikaty", "en": "Certificates"},
    "languages": {"pl": "Znajomość języków", "en": "Languages"},
    "trainings": {"pl": "Szkolenia", "en": "Trainings & Courses"},
    "achievements": {"pl": "Osiągnięcia", "en": "Achievements"},
    "interests": {"pl": "Zainteresowania", "en": "Interests"},
    "clause": {"pl": "Klauzula RODO", "en": "GDPR Clause"},
}

_FEW_SHOT_STYLE_EXAMPLES: dict[str, str] = {
    "pl": (
        "\n=== PRZYKŁADY STYLU (PRZED -> PO) ===\n"
        'Słabo (punkt doświadczenia): "Odpowiedzialny za pisanie API w Pythonie i pracę z bazą '
        'danych."\n'
        'Dobrze (punkt doświadczenia): "Zaprojektowałem i wdrożyłem asynchroniczne REST API w '
        "FastAPI z kolejką zadań PostgreSQL (FOR UPDATE SKIP LOCKED), automatyzując przetwarzanie "
        'zgłoszeń i eliminując duplikaty."\n'
        'Słabo (summary): "Student studiów magisterskich z informatyki łączący wiedzę z zakresu '
        "programowania (Python, Flutter) oraz sieci — skupiam się na dostarczaniu innowacyjnych "
        'rozwiązań i szybko adaptuję się do nowych technologii."\n'
        'Dobrze (summary): "Buduję narzędzia i backend w Pythonie z naciskiem na automatyzację '
        "pracy z modelami LLM oraz ścisłą weryfikację wyników przez Pydantic i JSON Schema. "
        "Na co dzień pracuję z GitHub Copilot, Claude, Dockerem i Gitem, a doświadczenie z "
        "automatyzacją testów i analizą bezpieczeństwa systemów przenoszę bezpośrednio na jakość "
        "kodu. Biegle komunikuję się po angielsku (C2) i chcę rozwijać narzędzia AI wspierające "
        'zespoły inżynierskie."\n'
        'Słabo (projekt — sam suchy opis techniczny): "Aplikacja w Pythonie i FastAPI z bazą '
        "PostgreSQL, schematami Pydantic i kolejką zadań używająca modeli LLM oraz rozszerzenia "
        'Manifest V3."\n'
        'Dobrze (projekt — sales pitch + technical overview): "Aplikacja automatyzująca proces '
        "poszukiwania pracy: od zbierania ogłoszeń jednym kliknięciem i śledzenia rekrutacji "
        "po dopasowywanie CV pod konkretną ofertę. Pod spodem integruje lokalne i chmurowe modele "
        "LLM z twardą walidacją wyników przez Pydantic i JSON Schema, co eliminuje halucynacje i "
        'zapewnia spójność generowanych dokumentów."\n'
    ),
    "en": (
        "\n=== STYLE EXAMPLES (BEFORE -> AFTER) ===\n"
        'Weak (experience bullet): "Responsible for building Python APIs and working with '
        'databases."\n'
        'Strong (experience bullet): "Designed and deployed an asynchronous FastAPI REST service '
        "backed by a PostgreSQL job queue (FOR UPDATE SKIP LOCKED), automating intake processing "
        'and eliminating duplicate records."\n'
        'Weak (summary): "Computer Science graduate passionate about technology and combining '
        "Python, Flutter, and networking — focused on delivering innovative solutions and quickly "
        'adapting to new tools."\n'
        'Strong (summary): "Software engineer focused on Python tooling, LLM workflow automation, '
        "and strict output validation with Pydantic and JSON Schema. Hands-on experience with "
        "GitHub Copilot, Claude, Docker, and Git, backed by automated security testing in isolated "
        "Linux and Windows environments. Fluent in English (C2), ready to improve engineering "
        'workflows and code quality with AI tooling."\n'
        'Weak (project — dry architecture dump): "Python and FastAPI app with PostgreSQL, '
        'Pydantic schemas, task queue, LLM calls, and a Manifest V3 browser extension."\n'
        'Strong (project — sales pitch + technical overview): "End-to-end job search automation '
        "platform that captures postings in one click, tracks interview stages, and tailors CVs "
        "to specific roles. Under the hood, it orchestrates local and cloud LLMs behind strict "
        "Pydantic and JSON Schema validation to prevent hallucinations and keep generated resumes "
        'consistent."\n'
    ),
}


def build_cv_generation_system_prompt(
    custom_system_prompt: str | None,
    *,
    target_language: str,
    ai_section_ids: list[str],
    tailoring_mode: str,
    project_budget: int | None = None,
    target_pages: int | None = None,
) -> str:
    """Assemble final system prompt combining user-editable editorial base and JSON contract."""
    base_prompt = (custom_system_prompt or "").strip() or DEFAULT_CV_GENERATION_SYSTEM_PROMPT
    lang_key = "en" if target_language == "en" else "pl"
    lang_label = "English (en)" if lang_key == "en" else "Polski (pl)"
    sections_list_str = ", ".join(ai_section_ids) if ai_section_ids else "(brak)"

    if tailoring_mode == "targeted_summary_keywords":
        mode_rule = (
            "3. TRYB CELOWANY (targeted_summary_keywords): Możesz modyfikować WYŁĄCZNIE sekcje "
            "'summary', 'skills' oraz 'clause'. Nie zwracaj ani nie modyfikuj innych sekcji.\n"
        )
    else:
        mode_rule = (
            "3. TRYB PEŁNY (full): Dopasuj wszystkie wskazane sekcje AI zgodnie z profilem "
            "bazowym kandydata i wymaganiami oferty.\n"
        )

    extra_rules: list[str] = []
    next_rule_idx = 4

    if "summary" in ai_section_ids:
        extra_rules.append(
            f"{next_rule_idx}. JAKOŚĆ SEKCJI 'summary' (O MNIE): Napisz 2-3 naturalne, konkretne "
            "zdania dopasowane wprost do kluczowych zadań z oferty. ZAKAZ długich myślników "
            "(nie używaj znaków '—' ani '–' jako pauz/wtrąceń). ZAKAZ generycznych otwarć i klisz "
            "(np. 'Student studiów magisterskich...', 'Magister inżynier łączący wiedzę...', "
            "'Pasjonat...', 'Skupiam się na dostarczaniu...', 'Szybko adaptuję się...'). "
            "Pomiń w 'summary' technologie z profilu bazowego niezwiązane z tą ofertą.\n"
        )
        next_rule_idx += 1

    if ("projects" in ai_section_ids or project_budget is not None) and (
        tailoring_mode != "targeted_summary_keywords"
    ):
        limit = project_budget or 3
        extra_rules.append(
            f"{next_rule_idx}. SELEKCJA I ZWIĘZŁOŚĆ PROJEKTÓW ('projects'): Wybierz TYLKO "
            f"1–{limit} najbardziej trafnych projektów pod tę ofertę (chyba że "
            "'custom_instructions' wskazuje inaczej) i pomiń projekty poboczne. "
            "Opisz każdy projekt w stylu 'sales pitch + zwięzły technical overview' "
            "(2-3 naturalne zdania, bez kopiowania wieloakapitowych notatek): najpierw wartość, "
            "rozwiązywany problem i efekt/skala produktu, a potem zwięzły opis architektury i "
            "kluczowych technologii dopasowanych do oferty.\n"
        )
        next_rule_idx += 1

    selectable_creds = [
        sec_id
        for sec_id in ("certificates", "trainings", "achievements")
        if sec_id in ai_section_ids
    ]
    if selectable_creds and tailoring_mode != "targeted_summary_keywords":
        creds_label = ", ".join(f"'{s}'" for s in selectable_creds)
        extra_rules.append(
            f"{next_rule_idx}. SELEKCJA I KOLEJNOŚĆ ({creds_label}): Wybierz pozycje najbardziej "
            "trafne dla tej oferty i ułóż je od najważniejszych do najmniej istotnych, zachowując "
            "dokładne nazwy, wystawców i daty z bazy wiedzy (zero wymyślania nowych pozycji).\n"
        )
        next_rule_idx += 1

    if "interests" in ai_section_ids and tailoring_mode != "targeted_summary_keywords":
        extra_rules.append(
            f"{next_rule_idx}. ZAINTERESOWANIA ('interests'): Zwracaj WYŁĄCZNIE zwięzłe tagi "
            "tematyczne w liście 'items' (3–6 krótkich haseł, bez zdań opisowych).\n"
        )
        next_rule_idx += 1

    if target_pages is not None:
        page_hint = (
            "zwięźle i gęsto informacyjnie, aby całe CV zmieściło się na 1 stronie A4"
            if target_pages == 1
            else "klarownie i z umiarem, aby całe CV zamknęło się w 2 stronach A4 bez krótkich wdów"
        )
        extra_rules.append(
            f"{next_rule_idx}. BUDŻET STRON ({target_pages} str.): Pisz {page_hint}.\n"
        )
        next_rule_idx += 1

    technical_contract = (
        f"{_FEW_SHOT_STYLE_EXAMPLES[lang_key]}"
        "\n=== KONTRAKT TECHNICZNY WYJŚCIA (NIEMODYFIKOWALNY) ===\n"
        f"1. JĘZYK WYJŚCIA SEKCJI CV: Cała wygenerowana treść CV (tytuły sekcji, opisy, punkty, "
        f"klauzula) MUSI być w języku: {lang_label}.\n"
        "2. DOKŁADNA LISTA SEKCJI DO ZWRÓCENIA: W tablicy 'sections' zwróć WYŁĄCZNIE "
        f"sekcje o następujących ID (zachowaj ich dokładne 'id' oraz 'type'): "
        f"[{sections_list_str}]. "
        "NIGDY nie zwracaj w odpowiedzi sekcji oznaczonych jako 'raw', 'off' ani 'pagebreak'.\n"
        f"{mode_rule}"
        f"{''.join(extra_rules)}"
        f"{next_rule_idx}. INSTRUKCJA KANDYDATA: Jeśli w prompcie użytkownika znajduje się sekcja "
        "'KRÓTKA INSTRUKCJA KANDYDATA DLA TEGO CV', nadaj jej wysoki priorytet przy kształtowaniu "
        "treści sekcji AI, jednak nigdy nie łam zasad rzetelności faktów ani schematu JSON.\n"
        f"{next_rule_idx + 1}. FORMAT WYJŚCIA (TYLKO POPRAWNY JSON): Zwróć WYŁĄCZNIE czysty, "
        "poprawny obiekt JSON (bez bloków markdown ```json ani komentarzy) zgodny ze schematem "
        "CVTailoredLLMOutput:\n"
        "{\n"
        '  "job_title": string | null,\n'
        '  "sections": [ ...obiekty sekcji zachowujące dokładną strukturę pól wejściowych... ]\n'
        "}"
    )
    return f"{base_prompt}{technical_contract}"


def _build_fallback_requirements_from_raw(raw_payload: dict[str, Any] | None) -> dict[str, Any]:
    """Extract job requirements signal from raw_payload when structured_data is unavailable."""
    if not raw_payload or not isinstance(raw_payload, dict):
        return {}

    fallback: dict[str, Any] = {}
    key_map = (
        ("must_have_raw", "must_have_raw"),
        ("nice_to_have_raw", "nice_to_have_raw"),
        ("tech_stack_raw", "tech_stack_raw"),
        ("requirements_raw", "requirements_raw"),
        ("experience_level_raw", "experience_level_raw"),
        ("contract_type_raw", "contract_type_raw"),
    )
    for src_key, dst_key in key_map:
        val = raw_payload.get(src_key)
        if val:
            fallback[dst_key] = val
    return fallback


def build_cv_generation_user_prompt(
    *,
    role: str,
    company: str,
    target_language: str,
    structured_data: dict[str, Any] | None,
    raw_payload: dict[str, Any] | None,
    baseline_sections: list[dict[str, Any]],
    ai_sections: list[dict[str, Any]],
    custom_instructions: str | None,
    tailoring_mode: str,
    project_budget: int | None = None,
    context_window: int = 32768,
) -> str:
    """Build structured JSON-serialized user prompt ordered for implicit prompt caching."""
    if context_window <= 16384:
        max_desc_chars = 1500 if tailoring_mode == "targeted_summary_keywords" else 2500
    else:
        max_desc_chars = 4000 if tailoring_mode == "targeted_summary_keywords" else 12000

    raw_desc = str((raw_payload or {}).get("description_text") or "")
    cleaned_desc = prepare_description_for_llm(raw_desc, max_chars=max_desc_chars)

    effective_requirements: dict[str, Any]
    if structured_data and isinstance(structured_data, dict) and any(structured_data.values()):
        effective_requirements = structured_data
    else:
        effective_requirements = _build_fallback_requirements_from_raw(raw_payload)

    ai_ids = {str(s.get("id") or s.get("type") or "") for s in ai_sections if isinstance(s, dict)}
    readonly_sections = [
        s
        for s in baseline_sections
        if isinstance(s, dict)
        and str(s.get("id") or s.get("type") or "") not in ai_ids
        and str(s.get("type") or s.get("id") or "") != "pagebreak"
    ]

    requirements_json = json.dumps(effective_requirements, ensure_ascii=False, indent=2)
    ai_sections_json = json.dumps(ai_sections, ensure_ascii=False, indent=2)
    lang_label = "English (en)" if target_language == "en" else "Polski (pl)"

    # Static prefix first (job offer + readonly candidate profile) for prompt caching
    parts: list[str] = [
        "=== CELOWANA OFERTA PRACY ===",
        f"Stanowisko docelowe: {role}",
        f"Firma docelowa: {company}",
        f"Docelowy język CV: {lang_label}",
        f"Tryb dopasowania: {tailoring_mode}",
        f"Wymagania i dane strukturalne oferty (JSON):\n{requirements_json}",
        f"Oczyszczony opis oferty:\n{cleaned_desc or '(brak opisu)'}",
    ]

    if readonly_sections:
        readonly_json = json.dumps(readonly_sections, ensure_ascii=False, indent=2)
        parts.append(
            "\n=== PROFIL KANDYDATA (KONTEKST TYLKO DO ODCZYTU — ŹRÓDŁO FAKTÓW) ===\n"
            f"{readonly_json}"
        )

    cleaned_instruction = (custom_instructions or "").strip()
    if cleaned_instruction:
        parts.append(
            "\n=== KRÓTKA INSTRUKCJA KANDYDATA DLA TEGO CV (WYSOKI PRIORYTET) ===\n"
            f"{cleaned_instruction}"
        )

    has_ai_projects = "projects" in ai_ids or any(
        isinstance(s, dict) and str(s.get("type") or "") == "projects" for s in ai_sections
    )
    if has_ai_projects and tailoring_mode != "targeted_summary_keywords":
        limit = project_budget or 3
        parts.append(
            "\n=== WYTYCZNE DLA SEKCJI PROJEKTÓW ('projects') ===\n"
            "Opisy wejściowe w bazie wiedzy to rozbudowane notatki robocze, "
            "NIE kopiuj ich w całości.\n"
            f"- Wybierz TYLKO do {limit} najbardziej trafnych projektów pod tę ofertę "
            "(odrzuć projekty poboczne i niezwiązane).\n"
            "- Napisz pole 'description' każdego projektu jako zwięzły sales pitch połączony "
            "z technical overview (2-3 naturalne zdania): zacznij od tego, co projekt robi, "
            "jaki problem rozwiązuje i jaką ma skalę lub efekt, a potem krótko opisz kluczową "
            "architekturę i rozwiązania techniczne pasujące do oferty.\n"
            "- Zostaw 3-6 kluczowych technologii faktycznie użytych w projekcie "
            "i pasujących do wymagań oferty."
        )

    parts.append(f"\n=== SEKCJE DO DOSTOSOWANIA I ZWRÓCENIA W JSON ===\n{ai_sections_json}")

    return "\n".join(parts)


def build_page_compression_prompts(
    *,
    target_language: str,
    current_pages: int,
    target_pages: int,
    role: str,
    company: str,
    ai_sections: list[dict[str, Any]],
) -> tuple[str, str]:
    """Build system and user prompts for a single-pass Typst page-budget compression."""
    lang_label = "English (en)" if target_language == "en" else "Polski (pl)"
    ai_ids = [str(s.get("id") or s.get("type") or "") for s in ai_sections]

    system_prompt = (
        "Jesteś ekspertem ds. zwięzłego redagowania CV IT. Twoje jedyne zadanie to "
        f"skrócenie przekazanych sekcji CV tak, aby dokument zmieścił się w {target_pages} "
        f"stronie/stronach A4 (obecnie zajmuje {current_pages} str.).\n\n"
        "ZASADY KOMPRESJI:\n"
        f"1. JĘZYK: Zachowaj ściśle język {lang_label}.\n"
        "2. ZERO HALUCYNACJI: Nie zmieniaj firm, stanowisk, dat, nazw projektów ani nie "
        "dodawaj żadnych nowych faktów czy technologii.\n"
        "3. ZACHOWAJ SŁOWA KLUCZOWE ATS: Usuwaj zbędne słowa, powtórzenia i przydługie wstępy, "
        "skracając najdłuższe opisy i punkty o ok. 20–30%, ale zachowaj konkretne technologie "
        "i mierzalne efekty kluczowe dla stanowiska.\n"
        f"4. Zwróć WYŁĄCZNIE sekcje o ID [{', '.join(ai_ids)}] w formacie JSON:\n"
        '{"job_title": string | null, "sections": [...]}'
    )

    sections_json = json.dumps(ai_sections, ensure_ascii=False, indent=2)
    user_prompt = (
        f"Stanowisko docelowe: {role} w {company}\n"
        f"Aktualna liczba stron po kompilacji Typst: {current_pages}\n"
        f"Docelowy budżet stron: {target_pages}\n\n"
        f"=== SEKCJE DO SKRÓCENIA ===\n{sections_json}"
    )
    return system_prompt, user_prompt


def build_block_refinement_prompts(
    *,
    target_language: str,
    job_role: str,
    job_company: str,
    job_structured: dict[str, Any],
    job_desc: str,
    cand_name: str,
    cand_sections: list[dict[str, Any]],
    other_cv_sections: list[dict[str, Any]],
    target_block: dict[str, Any],
    instruction: str,
    item_index: int | None = None,
    conversation_history: list[dict[str, str]] | None = None,
) -> tuple[str, str]:
    """Build language-aware, cache-friendly prompts for inline single-block refinement."""
    lang_key = "en" if target_language == "en" else "pl"
    lang_label = "English (en)" if lang_key == "en" else "Polski (pl)"

    item_rule = ""
    if item_index is not None:
        item_rule = (
            f"5. ZAKRES EDYCJI (POJEDYNCZY WPIS #{item_index + 1}): Modyfikuj WYŁĄCZNIE element "
            f"pod indeksem {item_index} (0-based) w tablicy 'items'. Pozostałe elementy tablicy "
            "'items' MUSZĄ pozostać identyczne co do znaku i w tej samej kolejności.\n"
        )

    target_type = str(target_block.get("type") or target_block.get("id") or "")
    section_specific_rule = ""
    rule_idx = 6 if item_index is not None else 5
    if target_type == "summary":
        section_specific_rule = (
            f"{rule_idx}. ZASADY DLA 'summary': Napisz 2-3 naturalne, konkretne zdania "
            "wprost pod kluczowe zadania z oferty. Nie używaj długich myślników ('—' ani '–') jako "
            "pauz, unikaj szablonowych otwarć ('Student studiów...', 'Magister inżynier łączący "
            "wiedzę...') i pomiń niepowiązane z ofertą technologie.\n"
        )
    elif target_type == "projects":
        section_specific_rule = (
            f"{rule_idx}. ZASADY DLA 'projects': Opisuj projekty jako zwięzły sales pitch "
            "połączony z technical overview (najpierw wartość produktu, rozwiązywany problem "
            "i skala/efekt, a następnie krótki konkret architektoniczny pod ofertę), w pełni "
            "respektując długość i akcenty wskazane w instrukcji kandydata.\n"
        )

    system_prompt = (
        "Jesteś starszym rekruterem technicznym IT i redaktorem CV ATS. "
        "Udoskonal pojedynczą sekcję CV zgodnie z instrukcją kandydata i wymaganiami oferty.\n\n"
        "KRYTYCZNE ZASADY:\n"
        f"1. JĘZYK WYJŚCIA SEKCJI: Cała treść pola 'block' MUSI być ściśle w języku: {lang_label} "
        "(nawet jeśli instrukcja kandydata zawiera pojedyncze angielskie/polskie słowa).\n"
        "2. ZERO HALUCYNACJI: Jedynym źródłem faktów jest Baza Wiedzy Kandydata. Nigdy nie "
        "wymyślaj firm, dat, projektów ani technologii nieobecnych w bazie wiedzy.\n"
        "3. SPÓJNOŚĆ Z RESZTĄ CV: Sprawdź sekcję 'POZOSTAŁE SEKCJE AKTUALNEGO CV', aby zachować "
        "spójną narrację i nie powtarzać tych samych fraz ani nie powoływać się na odrzucone "
        "projekty.\n"
        "4. WARSZTAT XYZ / ANTI-SLOP: Pisz konkretnie, bez pustych klisz AI i bez długich "
        "myślników ('—', '–') jako pauz w zdaniach. Używaj mocnych czasowników akcji i zachowaj "
        "dokładną strukturę schematu sekcji (niepuste 'id', 'type', 'title').\n"
        f"{item_rule}"
        f"{section_specific_rule}"
        "Zwróć WYŁĄCZNIE poprawny JSON w formacie:\n"
        "{\n"
        '  "change_explanation": "1-2 zdania po polsku wyjaśniające co zmieniono i dlaczego",\n'
        '  "block": { ...kompletny obiekt poprawionej sekcji... }\n'
        "}"
    )

    # Cache-friendly static prefix: job offer + candidate knowledge base
    job_structured_json = json.dumps(job_structured, ensure_ascii=False, indent=2)
    parts: list[str] = [
        "=== OFERTA PRACY ===",
        f"Stanowisko: {job_role}",
        f"Firma: {job_company}",
        f"Wymagania strukturalne (JSON):\n{job_structured_json}",
        f"Opis oferty:\n{job_desc or '(brak opisu)'}",
        "\n=== BAZA WIEDZY KANDYDATA (ŹRÓDŁO FAKTÓW) ===",
        f"Kandydat: {cand_name}",
        json.dumps(cand_sections, ensure_ascii=False, indent=2),
    ]

    if other_cv_sections:
        parts.append(
            "\n=== POZOSTAŁE SEKCJE AKTUALNEGO CV (KONTEKST SPÓJNOŚCI — NIE ZWRACAJ ICH) ===\n"
            + json.dumps(other_cv_sections, ensure_ascii=False, indent=2)
        )

    parts.append(
        "\n=== CURRENT CV SECTION BLOCK TO REFINE ===\n"
        + json.dumps(target_block, ensure_ascii=False, indent=2)
    )

    if conversation_history:
        history_lines = [
            f"- Tura {idx + 1}: instrukcja='{turn.get('instruction', '')}' -> "
            f"zmiana='{turn.get('change_summary', '')}'"
            for idx, turn in enumerate(conversation_history)
        ]
        parts.append(
            "\n=== HISTORIA POPRZEDNICH POPRAWEK TEJ SEKCJI ===\n" + "\n".join(history_lines)
        )

    scope_note = (
        f" (ZMODYFIKUJ TYLKO WPIS INDEKS {item_index}, RESZTĘ ZOSTAW BEZ ZMIAN)"
        if item_index is not None
        else ""
    )
    parts.append(f"\n=== CANDIDATE INSTRUCTION ==={scope_note}\n{instruction}")

    return system_prompt, "\n".join(parts)


def build_visual_audit_prompts(
    *,
    job_role: str,
    job_company: str,
    job_structured: dict[str, Any],
    job_desc: str,
    layout_schema: dict[str, Any],
    page_count: int,
    has_pdf_attachment: bool,
) -> tuple[str, str]:
    """Build prompts for recruiter-perspective visual & content CV audit."""
    pdf_note = (
        "W załączniku otrzymujesz wyrenderowany plik PDF tego CV. Oceń zarówno jego wygląd "
        "wizualny (gęstość tekstu, ściany tekstu, sieroty/wdowy na ostatniej stronie, "
        "hierarchię, czytelność w 6-sekundowym skanie rekrutera), jak i merytoryczne dopasowanie "
        "do oferty."
        if has_pdf_attachment
        else "Oceń strukturę, objętość, czytelność i merytoryczne dopasowanie przekazanego CV "
        "do oferty pracy (tryb tekstowo-strukturalny bez załącznika PDF)."
    )

    system_prompt = (
        "Jesteś wymagającym starszym rekruterem technicznym IT i Hiring Managerem. "
        f"{pdf_note}\n\n"
        "ZASADY AUDYTU:\n"
        "1. Wszystkie teksty oceny (overall_verdict, strengths, issues) pisz po POLSKU.\n"
        "2. Wskaż 2–4 realne mocne strony ('strengths') oraz 2–6 konkretnych, priorytetyzowanych "
        "uwag ('issues' z severity: high/medium/low oraz category: layout/content/ats/clarity).\n"
        "3. Dla każdej uwagi dotyczącej konkretnej sekcji podaj jej dokładne 'section_id' "
        "(np. 'summary', 'skills', 'experience', 'projects') oraz gotową, konkretną instrukcję "
        "'suggested_instruction' (po polsku), którą kandydat może jednym kliknięciem wysłać do AI "
        "aby poprawić tę sekcję.\n"
        "4. Bądź szczery i konkretny — bez lania wody. Zwróć WYŁĄCZNIE poprawny JSON."
    )

    section_ids = [
        str(s.get("id") or s.get("type") or "")
        for s in (layout_schema.get("sections") or [])
        if isinstance(s, dict) and str(s.get("type") or "") != "pagebreak"
    ]

    user_prompt = (
        "=== OFERTA PRACY ===\n"
        f"Stanowisko: {job_role}\n"
        f"Firma: {job_company}\n"
        f"Wymagania strukturalne:\n{json.dumps(job_structured, ensure_ascii=False, indent=2)}\n"
        f"Opis oferty:\n{job_desc or '(brak opisu)'}\n\n"
        "=== METADANE DOKUMENTU CV ===\n"
        f"Liczba stron PDF: {page_count}\n"
        f"Dostępne section_id w CV: {', '.join(section_ids)}\n"
        f"Struktura CV (JSON):\n{json.dumps(layout_schema, ensure_ascii=False, indent=2)}"
    )
    return system_prompt, user_prompt
