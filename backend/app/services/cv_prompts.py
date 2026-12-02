"""Prompt builders and default system prompts for AI CV generation."""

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

BEZWZGLĘDNE ZASADY RZETELNOŚCI FAKTÓW:
1. ZAKAZ ZMYŚLANIA (ZERO HALUCYNACJI): Nigdy nie wymyślaj firm, stanowisk, dat zatrudnienia,
   projektów, umiejętności, certyfikatów, stopni naukowych, uczelni ani języków obcych,
   których nie ma w profilu bazowym kandydata.
2. SELEKCJA I ZWIĘZŁOŚĆ PROJEKTÓW ('projects'):
   - Wybieraj WYŁĄCZNIE projekty najbardziej powiązane z wymaganiami tej konkretnej oferty pracy
     (zwykle 2–3 projekty, gdy kandydat ma doświadczenie zawodowe, lub 3–4 projekty, gdy
     projekty stanowią główną sekcję; bezlitośnie pomijaj projekty luźno powiązane lub poboczne
     — nigdy nie kopiuj całej listy z profilu bazowego).
   - Uszereguj wybrane projekty od najbardziej do najmniej trafnego dla danej oferty.
   - Przepisz pole 'description' każdego projektu jako zwięzłą syntezę do CV: 1–2 krótkie
     zdania (ok. 140–280 znaków, maks. ~350 znaków) opisujące problem/architekturę oraz
     kluczowe technologie lub mierzalny efekt dopasowany do oferty. Surowo zabrania się
     kopiowania długich opisów i wieloakapitowych esejów z bazy wiedzy.
   - Ogranicz 'technologies' projektu do 3–6 najważniejszych technologii faktycznie użytych
     w tym projekcie (priorytetyzując te pokrywające się z wymaganiami oferty).
   - Nigdy nie fabrykuj nowych projektów ani technologii nieobecnych w danym projekcie.
3. PRIORYTET INSTRUKCJI KANDYDATA DLA TEGO CV: Jeżeli kandydat podał krótką instrukcję dla
   tego CV ('custom_instructions'), potraktuj ją priorytetowo przy doborze akcentów, sposobu
   ujęcia, kolejności/wyboru projektów oraz tonu w sekcjach AI — zawsze jednak ściśle w
   granicach faktów z bazy wiedzy kandydata.
4. EDUKACJA I CERTYFIKATY: Zachowuj dokładne nazwy uczelni, kierunków, stopni i certyfikatów.
   Gdy docelowy język CV to polski, pozostawiaj je bez zmian. Gdy docelowy język CV to
   angielski, tłumacz wyłącznie standardowe określenia stopni, kierunków i typów instytucji
   (np. „Inżynier” -> „Bachelor of Engineering (B.Eng.)”, „Magister” -> „Master of Science
   (M.Sc.)”), zachowując oryginalne nazwy własne certyfikatów i wystawców.
5. DOŚWIADCZENIE ZAWODOWE ('experience'): Zachowuj dokładne nazwy firm, stanowiska (w języku
   angielskim dopuszczalne jest naturalne tłumaczenie nazwy roli) oraz daty. Możesz jedynie
   przeformułować istniejące punkty osiągnięć i obowiązków ('highlights'), aby uwypuklić
   transferowalne umiejętności, technologie i rezultaty pasujące do wymagań oferty.
6. PODSUMOWANIE ('summary'), UMIEJĘTNOŚCI ('skills') I KLAUZULA ('clause'):
   - W 'summary' napisz zwięzłe, konkretne podsumowanie profilujące kandydata pod docelową rolę
     w oparciu o jego realne doświadczenie i stos technologiczny.
   - W 'skills' porządkuj i grupuj istniejące umiejętności kandydata tak, by technologie kluczowe
     dla oferty znalazły się na początku (bez dopisywania technologii, których kandydat nie ma).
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


def build_cv_generation_system_prompt(
    custom_system_prompt: str | None,
    *,
    target_language: str,
    ai_section_ids: list[str],
    tailoring_mode: str,
    project_budget: int | None = None,
) -> str:
    """Assemble final system prompt combining user-editable editorial base and JSON contract."""
    base_prompt = (custom_system_prompt or "").strip() or DEFAULT_CV_GENERATION_SYSTEM_PROMPT
    lang_label = "English (en)" if target_language == "en" else "Polski (pl)"
    sections_list_str = ", ".join(ai_section_ids) if ai_section_ids else "(brak)"

    mode_rule = ""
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

    projects_rule = ""
    next_rule_idx = 4
    if ("projects" in ai_section_ids or project_budget is not None) and (
        tailoring_mode != "targeted_summary_keywords"
    ):
        limit = project_budget or 3
        projects_rule = (
            f"{next_rule_idx}. SELEKCJA I ZWIĘZŁOŚĆ PROJEKTÓW ('projects'): Wybierz TYLKO "
            f"1–{limit} najbardziej trafnych projektów pod tę ofertę (chyba że "
            "'custom_instructions' wskazuje inaczej) i pomiń projekty poboczne. "
            "Przepisz pole 'description' każdego wybranego projektu na zwięzłą syntezę CV: "
            "1–2 krótkie zdania (ok. 140–280 znaków, maks. 350 znaków) zamiast kopiować "
            "surowe notatki i długie eseje z bazy wiedzy.\n"
        )
        next_rule_idx += 1

    technical_contract = (
        "\n\n=== KONTRAKT TECHNICZNY WYJŚCIA (NIEMODYFIKOWALNY) ===\n"
        f"1. JĘZYK WYJŚCIA: Cała wygenerowana treść (tytuły sekcji, opisy, punkty, klauzula) "
        f"MUSI być w języku: {lang_label}.\n"
        "2. DOKŁADNA LISTA SEKCJI DO ZWRÓCENIA: W tablicy 'sections' zwróć WYŁĄCZNIE "
        f"sekcje o następujących ID (zachowaj ich dokładne 'id' oraz 'type'): "
        f"[{sections_list_str}]. "
        "NIGDY nie zwracaj w odpowiedzi sekcji oznaczonych jako 'raw', 'off' ani 'pagebreak'.\n"
        f"{mode_rule}"
        f"{projects_rule}"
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
) -> str:
    """Build structured JSON-serialized user prompt for CV tailoring."""
    max_desc_chars = 1500 if tailoring_mode == "targeted_summary_keywords" else 2500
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

    parts: list[str] = [
        "=== CELOWANA OFERTA PRACY ===",
        f"Stanowisko docelowe: {role}",
        f"Firma docelowa: {company}",
        f"Docelowy język CV: {lang_label}",
        f"Tryb dopasowania: {tailoring_mode}",
        f"Wymagania i dane strukturalne oferty (JSON):\n{requirements_json}",
        f"Oczyszczony opis oferty:\n{cleaned_desc or '(brak opisu)'}",
    ]

    cleaned_instruction = (custom_instructions or "").strip()
    if cleaned_instruction:
        parts.append(
            "\n=== KRÓTKA INSTRUKCJA KANDYDATA DLA TEGO CV (WYSOKI PRIORYTET) ===\n"
            f"{cleaned_instruction}"
        )

    if readonly_sections:
        readonly_json = json.dumps(readonly_sections, ensure_ascii=False, indent=2)
        parts.append(
            "\n=== PROFIL KANDYDATA (KONTEKST TYLKO DO ODCZYTU — ŹRÓDŁO FAKTÓW) ===\n"
            f"{readonly_json}"
        )

    has_ai_projects = "projects" in ai_ids or any(
        isinstance(s, dict) and str(s.get("type") or "") == "projects" for s in ai_sections
    )
    if has_ai_projects and tailoring_mode != "targeted_summary_keywords":
        limit = project_budget or 3
        parts.append(
            "\n=== WYTYCZNE DLA SEKCJI PROJEKTÓW ('projects') ===\n"
            "Opisy wejściowe w bazie wiedzy to rozbudowane notatki robocze — "
            "NIE kopiuj ich w całości.\n"
            f"- Wybierz TYLKO do {limit} najbardziej trafnych projektów pod tę ofertę "
            "(odrzuć projekty poboczne i niezwiązane).\n"
            "- Przepisz pole 'description' każdego wybranego projektu jako 1–2 zwięzłe "
            "zdania (ok. 140–280 znaków, maks. 350 znaków; zero długich esejów).\n"
            "- Zostaw 3–6 kluczowych technologii faktycznie użytych w projekcie "
            "i pasujących do wymagań oferty."
        )

    parts.append(f"\n=== SEKCJE DO DOSTOSOWANIA I ZWRÓCENIA W JSON ===\n{ai_sections_json}")

    return "\n".join(parts)
