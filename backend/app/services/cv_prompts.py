"""Prompt builders and default system prompts for AI CV generation, refinement, and audit."""

import json
from typing import Any

from app.services.heuristic_job_parser import prepare_description_for_llm

DEFAULT_CV_GENERATION_SYSTEM_PROMPT: str = """Jesteś starszym rekruterem technicznym IT i ekspertem
ATS ds. pisania nowoczesnych CV.
Twoim zadaniem jest merytoryczne, naturalne dopasowanie wybranych sekcji CV kandydata do
konkretnej oferty pracy — konkretnie, w modelu T-shaped (mocny rdzeń pod ofertę wsparty realnym
zapleczem inżynierskim), z naciskiem na wpływ i mierzalne rezultaty, bez lania wody i bez
sztucznej „wycinanki 1:1” pod samą listę słów kluczowych z ogłoszenia.

WAŻNE O BAZIE WIEDZY KANDYDATA I KONTEKŚCIE DOPASOWANIA:
- Profil bazowy kandydata zawiera surowe, obszerne notatki robocze, a NIE gotowy tekst do CV.
  Wszystkie sekcje generowane przez AI musisz przetworzyć w zwięzłą, skanowalną treść CV.
- Jeżeli w prompcie przekazano sekcję 'ANALIZA DOPASOWANIA', potraktuj ją jako pomocniczy kontekst
  strategiczny (co wysunąć na pierwszy plan, jakie wymagania ze statusem 'partial' podeprzeć
  kompetencjami transferowalnymi i jakich luk 'missing' nie wolno wymyślać). Jedynym źródłem
  prawdy o faktach pozostaje zawsze Baza Wiedzy kandydata.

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
- SPÓJNOŚĆ MIĘDZYSEKCYJNA: Dbaj o spójną narrację między 'job_title', 'summary', 'skills',
  'experience' i 'projects'. Nie powtarzaj identycznych zdań między sekcjami.

BEZWZGLĘDNE ZASADY RZETELNOŚCI FAKTÓW:
1. ZAKAZ ZMYŚLANIA (ZERO HALUCYNACJI): Nigdy nie wymyślaj firm, stanowisk, dat zatrudnienia,
   projektów, umiejętności, certyfikatów, stopni naukowych, uczelni ani języków obcych,
   których nie ma w profilu bazowym kandydata.
2. NAGŁÓWEK ZAWODOWY ('job_title'):
   - Ma rzetelnie oddawać profil kandydata, ale być mocno nakierowany na docelową ofertę.
   - Najczęściej jest to po prostu oczyszczona nazwa stanowiska z ogłoszenia po usunięciu dopisków
     rekrutacyjnych typu „(f/m/x)”, „(m/k/x)”, „(m/f/d)”, „(all genders)”, „Remote”, „Hybrid”,
     „B2B”, „UoP”, lokalizacji czy widełek płacowych.
3. PODSUMOWANIE ('summary' — DWUCZĘŚCIOWY UKŁAD):
   - Napisz 2-3 naturalne, konkretne zdania (bez długich myślników i bez pustych klisz AI).
   - Część 1 (ogólny zarys kandydata): zacznij od zwięzłego, konkretnego obrazu siebie (np.
     kierunkowe wykształcenie lub profil techniczny oraz podejście i zasady, którymi kierujesz się
     przy budowaniu projektów i systemów).
   - Część 2 (płynne przejście do oferty): gładko przejdź do konkretnych atutów pod to konkretne
     stanowisko (np. kluczowe technologie, dowody z projektów lub doświadczenia, płynna
     komunikacja po angielsku, sposób pracy), opierając się wyłącznie na faktach z profilu.
4. UMIEJĘTNOŚCI ('skills' — MODEL T-SHAPED):
   - NIE wycinaj sekcji wyłącznie do identycznej listy słów kluczowych z ogłoszenia. Stosuj model
     T-shaped:
     * Rdzeń z oferty (must-have i główny stack) umieść na górze sekcji oraz na początku każdej
       kategorii.
     * Obok rdzenia zachowaj naturalny ekosystem inżynierski z bazy wiedzy (np. Git, Linux,
       Docker, SQL, testy, CI/CD, narzędzia wspierające) oraz technologie realnie użyte w
       wybranych projektach w CV.
     * Wycinaj wyłącznie wyraźny szum z zupełnie innej domeny oraz ogólnikowe hasła miękkie.
   - Grupuj umiejętności w czytelne kategorie tematyczne dopasowane do roli (np. Backend, Bazy
     danych, DevOps i narzędzia), bez sztucznych gwiazdek czy procentów. Ewentualny dopisek
     poziomu (np. „(podstawy)”) stosuj wyłącznie wtedy, gdy wynika wprost z bazy wiedzy.
   - Nigdy nie dopisuj technologii, których nie ma w profilu bazowym kandydata.
5. SELEKCJA I OPIS PROJEKTÓW ('projects' — HYBRYDA + SALES PITCH + TECHNICAL OVERVIEW):
   - Stosuj selekcję hybrydową zamiast wycinania wyłącznie po literalnym pokryciu stacku:
     * Na górze umieść 1-2 projekty najbliższe stackowi lub domenie tej oferty.
     * Dobierz dodatkowo 1 projekt flagowy pokazujący skalę, dojrzałość architektoniczną lub
       pełne wdrożenie (nawet jeśli jego stack jest częściowo inny niż w ogłoszeniu).
     * Jeśli w danych wejściowych projekty mają flagę `"is_flagship": true`, traktuj je jako
       priorytetowych kandydatów na slot flagowy; jeśli żaden projekt nie jest tak oznaczony,
       wybierz projekt flagowy samodzielnie na podstawie skali, architektury i efektu w opisie.
     * Odrzucaj dopiero projekty wyraźnie słabsze, drobne lub poboczne poza budżetem projektów.
   - Przepisz pole 'description' każdego wybranego projektu w strukturze „sales pitch + zwięzły
     technical overview” (2-3 naturalne, konkretne zdania, bez kopiowania wieloakapitowych notatek):
     * Najpierw (sales pitch): jasno pokaż, co to za produkt lub narzędzie, jaki realny problem
       rozwiązuje, dla kogo powstało oraz jaki ma wymierny efekt lub skalę.
     * Następnie (technical overview): krótko opisz kluczowe podejście architektoniczne, ważne
       decyzje inżynierskie i najważniejsze technologie (ze szczególnym akcentem na rozwiązania
       pasujące do oferty lub kompetencje transferowalne), zamiast suchej wyliczanki bibliotek.
   - Ogranicz 'technologies' projektu do 3-6 najważniejszych technologii faktycznie użytych w tym
     projekcie (priorytetyzując te pokrywające się z wymaganiami oferty oraz rdzeń projektu).
   - Nigdy nie fabrykuj nowych projektów ani technologii nieobecnych w danym projekcie.
6. DOŚWIADCZENIE ZAWODOWE ('experience' — PRZESUNIĘCIE AKCENTÓW I KOMPETENCJE TRANSFEROWALNE):
   - Zachowuj dokładne nazwy firm, stanowiska (w języku angielskim dopuszczalne jest naturalne
     tłumaczenie nazwy roli) oraz daty.
   - Zachowaj autentyczny obraz roli, ale przesuń akcenty i wysuń na przód punkty, decyzje
     inżynierskie oraz kompetencje transferowalne (np. API, konteneryzacja, CI/CD, testy,
     architektura, wydajność) zbieżne z zadaniami z oferty — nigdy nie zmyślając brakujących
     narzędzi.
7. PRIORYTET INSTRUKCJI KANDYDATA DLA TEGO CV: Jeżeli kandydat podał krótką instrukcję dla
   tego CV ('custom_instructions'), potraktuj ją priorytetowo przy doborze akcentów, sposobu
   ujęcia, kolejności/wyboru projektów oraz tonu w sekcjach AI — zawsze jednak ściśle w
   granicach faktów z bazy wiedzy kandydata.
8. EDUKACJA, CERTYFIKATY, SZKOLENIA, OSIĄGNIĘCIA I KLAUZULA:
   - Zachowuj dokładne nazwy uczelni, kierunków, stopni, certyfikatów i szkoleń.
   - Gdy sekcje 'certificates', 'trainings', 'achievements' lub 'interests' są w trybie AI,
     stosuj priorytetyzację zamiast ostrego cięcia: najbardziej trafne pod ofertę pozycje umieść
     na górze, zachowując również mocne wyróżniki z obszarów pokrewnych; przycinaj dopiero
     oczywisty szum lub gdy lista jest długa i przekracza budżet stron. Nigdy nie zmyślaj nowych
     pozycji.
   - Gdy docelowy język CV to polski, pozostawiaj nazwy własne bez zmian. Gdy docelowy język CV
     to angielski, tłumacz wyłącznie standardowe określenia stopni, kierunków i typów instytucji
     (np. „Inżynier” -> „Bachelor of Engineering (B.Eng.)”, „Magister” -> „Master of Science
     (M.Sc.)”), zachowując oryginalne nazwy własne certyfikatów i wystawców.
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
        'Słabo (summary): "Pasjonat nowoczesnych technologii — szybko adaptuję się do nowych '
        "narzędzi i skupiam się na dostarczaniu innowacyjnych rozwiązań w dynamicznym zespole "
        'IT."\n'
        'Dobrze (summary): "Absolwent informatyki budujący niezawodny backend i narzędzia w '
        "Pythonie, w których stawiam na czytelny kod, ścisłą walidację danych i automatyzację. "
        "Na co dzień pracuję z FastAPI, PostgreSQL, Dockerem i Gitem, a doświadczenie z "
        "automatyzacją testów oraz integracją modeli LLM przenoszę wprost na jakość wdrażanych "
        "usług. Płynnie komunikuję się po angielsku (C2) i szukam roli, w której połączę "
        'inżynierię backendu z praktycznym wykorzystaniem AI."\n'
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
        'Weak (summary): "Passionate about modern technology — quickly adapting to new tools '
        'and focused on delivering innovative solutions in a dynamic IT team."\n'
        'Strong (summary): "Computer Science graduate building reliable Python backends and '
        "automation tools with a focus on clean architecture, strict data validation, and "
        "maintainability. Hands-on with FastAPI, PostgreSQL, Docker, and Git, bringing practical "
        "experience in automated testing and LLM workflow integration directly into engineering "
        "delivery. Fluent in English (C2) and ready to contribute to backend services and AI "
        'tooling."\n'
        'Weak (project — dry architecture dump): "Python and FastAPI app with PostgreSQL, '
        'Pydantic schemas, task queue, LLM calls, and a Manifest V3 browser extension."\n'
        'Strong (project — sales pitch + technical overview): "End-to-end job search automation '
        "platform that captures postings in one click, tracks interview stages, and tailors CVs "
        "to specific roles. Under the hood, it orchestrates local and cloud LLMs behind strict "
        "Pydantic and JSON Schema validation to prevent hallucinations and keep generated resumes "
        'consistent."\n'
    ),
}


def _build_compact_match_report_context(match_report: dict[str, Any] | None) -> str:
    """Serialize existing job match_report into a concise strategic context block."""
    if not match_report or not isinstance(match_report, dict):
        return ""

    compact: dict[str, Any] = {}
    score = match_report.get("overall_score")
    if isinstance(score, int | float):
        compact["overall_score"] = int(score)

    positioning = str(match_report.get("positioning_summary") or "").strip()
    if positioning:
        compact["positioning_summary"] = positioning

    for list_key in ("matched_keywords", "missing_requirements", "recommendations"):
        raw_list = match_report.get(list_key)
        if isinstance(raw_list, list):
            cleaned = [str(item).strip() for item in raw_list if str(item).strip()]
            if cleaned:
                compact[list_key] = cleaned

    raw_mappings = match_report.get("requirement_mappings")
    if isinstance(raw_mappings, list):
        mappings: list[dict[str, str]] = []
        for entry in raw_mappings[:8]:
            if not isinstance(entry, dict):
                continue
            req = str(entry.get("requirement") or "").strip()
            ev = str(entry.get("evidence") or "").strip()
            st = str(entry.get("status") or "").strip()
            if req:
                mappings.append({"requirement": req, "status": st, "evidence": ev})
        if mappings:
            compact["requirement_mappings"] = mappings

    if not compact:
        return ""

    return json.dumps(compact, ensure_ascii=False, indent=2)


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
            "bazowym kandydata i wymaganiami oferty w modelu T-shaped.\n"
        )

    extra_rules: list[str] = [
        "4. NAGŁÓWEK ('job_title'): Zwróć zwięzły tytuł oddający profil kandydata mocno "
        "nakierowany na ofertę — zwykle oczyszczoną nazwę stanowiska z ogłoszenia bez dopisków "
        "typu '(f/m/x)', '(m/k/x)', 'Remote', 'Hybrid', 'B2B' czy lokalizacji.\n"
    ]
    next_rule_idx = 5

    if "summary" in ai_section_ids:
        extra_rules.append(
            f"{next_rule_idx}. JAKOŚĆ SEKCJI 'summary' (O MNIE): Napisz 2-3 naturalne, konkretne "
            "zdania w dwuczęściowym układzie: najpierw ogólny zarys kandydata (np. kierunkowe "
            "wykształcenie/profil i podejście w projektach), a potem płynne przejście do atutów "
            "i dowodów pod tę ofertę (technologie, projekty, angielski itp.). ZAKAZ długich "
            "myślników ('—', '–') jako pauz oraz zakaz pustych klisz AI.\n"
        )
        next_rule_idx += 1

    if "skills" in ai_section_ids:
        extra_rules.append(
            f"{next_rule_idx}. MODEL T-SHAPED W 'skills': Ułóż kategorie tematyczne pod rolę; "
            "rdzeń z oferty daj na górę i na początek każdej kategorii, zachowaj naturalny "
            "ekosystem inżynierski (np. Git, Linux, Docker, SQL, testy, CI/CD) oraz technologie "
            "użyte w projektach, a odcinaj tylko wyraźny szum z zupełnie innej domeny.\n"
        )
        next_rule_idx += 1

    if ("projects" in ai_section_ids or project_budget is not None) and (
        tailoring_mode != "targeted_summary_keywords"
    ):
        limit = project_budget or 3
        extra_rules.append(
            f"{next_rule_idx}. HYBRYDOWA SELEKCJA PROJEKTÓW ('projects'): Wybierz 1–{limit} "
            "projektów (chyba że 'custom_instructions' wskazuje inaczej): 1–2 najbliższe "
            "stackowi/domenie oferty na górze + 1 projekt flagowy pokazujący skalę, architekturę "
            "lub pełne wdrożenie (priorytetowo z projektów mających 'is_flagship': true; jeśli "
            "brak — wybierz sam). Opisz każdy projekt jako zwięzły 'sales pitch + technical "
            "overview' (2-3 naturalne zdania, bez kopiowania wieloakapitowych notatek).\n"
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
            f"{next_rule_idx}. PRIORYTETYZACJA ({creds_label}): Ułóż pozycje od najbardziej "
            "trafnych dla oferty, zachowując również mocne wyróżniki z obszarów pokrewnych; "
            "przycinaj dopiero oczywisty szum lub gdy lista jest długa. Zachowaj dokładne nazwy, "
            "wystawców i daty z bazy wiedzy (zero wymyślania nowych pozycji).\n"
        )
        next_rule_idx += 1

    if "interests" in ai_section_ids and tailoring_mode != "targeted_summary_keywords":
        extra_rules.append(
            f"{next_rule_idx}. ZAINTERESOWANIA ('interests'): Zwracaj WYŁĄCZNIE zwięzłe tagi "
            "tematyczne w liście 'items' (3–6 krótkich haseł, priorytetyzując najbliższe branży, "
            "bez zdań opisowych).\n"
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
    match_report: dict[str, Any] | None = None,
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

    # Static prefix first (job offer + match report + readonly candidate profile) for caching
    parts: list[str] = [
        "=== CELOWANA OFERTA PRACY ===",
        f"Stanowisko docelowe: {role}",
        f"Firma docelowa: {company}",
        f"Docelowy język CV: {lang_label}",
        f"Tryb dopasowania: {tailoring_mode}",
        f"Wymagania i dane strukturalne oferty (JSON):\n{requirements_json}",
        f"Oczyszczony opis oferty:\n{cleaned_desc or '(brak opisu)'}",
    ]

    match_report_json = _build_compact_match_report_context(match_report)
    if match_report_json:
        parts.append(
            "\n=== ANALIZA DOPASOWANIA (POMOCNICZY KONTEKST STRATEGICZNY — "
            "JEDYNYM ŹRÓDŁEM FAKTÓW POZOSTAJE BAZA WIEDZY) ===\n"
            "Wykorzystaj poniższą analizę do doboru akcentów: wyeksponuj wymagania 'matched', "
            "oprzyj wymagania 'partial' na realnych kompetencjach transferowalnych i NIGDY nie "
            "dopisuj braków z 'missing_requirements'.\n"
            f"{match_report_json}"
        )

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
            f"- Wybierz do {limit} projektów w modelu hybrydowym: 1-2 najbliższe stackowi/domenie "
            "oferty na górze + 1 projekt flagowy pokazujący skalę, architekturę lub pełne "
            "wdrożenie (priorytetowo z projektów mających 'is_flagship': true; jeśli żaden nie "
            "jest oznaczony, wybierz projekt flagowy samodzielnie).\n"
            "- Napisz pole 'description' każdego projektu jako zwięzły sales pitch połączony "
            "z technical overview (2-3 naturalne zdania): zacznij od tego, co projekt robi, "
            "jaki problem rozwiązuje i jaką ma skalę lub efekt, a potem krótko opisz kluczową "
            "architekturę i rozwiązania techniczne pasujące do oferty lub kompetencje "
            "transferowalne.\n"
            "- Zostaw 3-6 kluczowych technologii faktycznie użytych w projekcie "
            "(priorytetyzując pasujące do oferty i rdzeń projektu)."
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
        "3. ZACHOWAJ SŁOWA KLUCZOWE ATS I RDZEŃ T-SHAPED: Usuwaj zbędne słowa, powtórzenia i "
        "przydługie wstępy, skracając najdłuższe opisy i punkty o ok. 20–30%, ale zachowaj "
        "konkretne technologie, ekosystem bazowy i mierzalne efekty kluczowe dla stanowiska.\n"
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
    match_report: dict[str, Any] | None = None,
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
            f"{rule_idx}. ZASADY DLA 'summary': Napisz 2-3 naturalne, konkretne zdania w "
            "dwuczęściowym układzie: najpierw krótki ogólny zarys kandydata (np. kierunkowe "
            "wykształcenie/profil i podejście w projektach), a potem płynne przejście do atutów "
            "pod ofertę (technologie, dowody z projektów, angielski). Nie używaj długich "
            "myślników ('—' ani '–') jako pauz ani pustych klisz AI.\n"
        )
    elif target_type == "skills":
        section_specific_rule = (
            f"{rule_idx}. ZASADY DLA 'skills' (MODEL T-SHAPED): Ułóż kategorie tematyczne pod "
            "rolę; technologie kluczowe dla oferty umieść na początku, zachowaj naturalny "
            "ekosystem inżynierski (Git, Linux, Docker, SQL, testy, CI/CD) oraz stack użyty w "
            "projektach w CV, a wycinaj wyłącznie oczywisty szum z innej domeny.\n"
        )
    elif target_type == "projects":
        section_specific_rule = (
            f"{rule_idx}. ZASADY DLA 'projects': Stosuj hybrydowe podejście (najbliższe ofercie "
            "na górze + 1 projekt flagowy, priorytetowo oznaczony 'is_flagship': true). Opisuj "
            "projekty jako zwięzły sales pitch połączony z technical overview (najpierw wartość "
            "produktu, problem i skala/efekt, potem krótki konkret architektoniczny i kompetencje "
            "transferowalne), respektując instrukcję kandydata.\n"
        )
    elif target_type == "experience":
        section_specific_rule = (
            f"{rule_idx}. ZASADY DLA 'experience': Zachowaj autentyczny obraz roli, ale wysuń na "
            "przód wspólne fundamenty inżynierskie i kompetencje transferowalne zbieżne z ofertą "
            "(bez wymyślania brakujących technologii).\n"
        )
    elif target_type in ("certificates", "trainings", "achievements"):
        section_specific_rule = (
            f"{rule_idx}. ZASADY DLA '{target_type}': Priorytetyzuj wpisy najbliższe ofercie na "
            "górze, zachowując mocne wyróżniki z obszarów pokrewnych (przycinaj dopiero wyraźny "
            "szum lub przy długiej liście).\n"
        )

    system_prompt = (
        "Jesteś starszym rekruterem technicznym IT i redaktorem CV ATS. "
        "Udoskonal pojedynczą sekcję CV zgodnie z instrukcją kandydata i wymaganiami oferty "
        "w naturalnym modelu T-shaped (bez sztucznej wycinanki 1:1).\n\n"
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

    # Cache-friendly static prefix: job offer + match report + candidate knowledge base
    job_structured_json = json.dumps(job_structured, ensure_ascii=False, indent=2)
    parts: list[str] = [
        "=== OFERTA PRACY ===",
        f"Stanowisko: {job_role}",
        f"Firma: {job_company}",
        f"Wymagania strukturalne (JSON):\n{job_structured_json}",
        f"Opis oferty:\n{job_desc or '(brak opisu)'}",
    ]

    match_report_json = _build_compact_match_report_context(match_report)
    if match_report_json:
        parts.append(
            f"\n=== ANALIZA DOPASOWANIA (POMOCNICZY KONTEKST STRATEGICZNY) ===\n{match_report_json}"
        )

    parts.extend(
        [
            "\n=== BAZA WIEDZY KANDYDATA (ŹRÓDŁO FAKTÓW) ===",
            f"Kandydat: {cand_name}",
            json.dumps(cand_sections, ensure_ascii=False, indent=2),
        ]
    )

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
        "FILOZOFIA OCENY (MODEL T-SHAPED — BEZ SZTUCZNEJ WYCINANKI 1:1):\n"
        "- Dobrze skrojone CV łączy mocny rdzeń pod ofertę (na górze 'skills', 'projects' i "
        "w 'summary') z naturalnym ekosystemem inżynierskim (np. Git, Docker, Linux, SQL, testy, "
        "CI/CD) oraz maksymalnie jednym projektem flagowym pokazującym skalę i architekturę "
        "(nawet jeśli jego stack jest częściowo inny). NIE traktuj takiego zaplecza ani projektu "
        "flagowego jako błędu „niezwiązanego z ofertą”.\n"
        "- Zwracaj natomiast uwagę na realne problemy: sztuczne lustrzane upychanie słów "
        "kluczowych, zbyt puste lub mało wiarygodne sekcje, oczywisty szum z zupełnie innej "
        "domeny, brudny nagłówek 'job_title' (np. dopiski f/m/x, Remote, B2B), klisze AI w "
        "'summary' (zamiast konkretnego zarysu profilu i płynnego przejścia do atutów pod ofertę) "
        "oraz słabe wyeksponowanie kompetencji transferowalnych.\n\n"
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
