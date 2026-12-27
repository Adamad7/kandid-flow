"""Comprehensive tests for Candidate Knowledge Base Hybrid Parser and Guardrails."""

import re
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import pytest

from app.schemas.candidate import (
    AchievementsSectionLLMOutput,
    CandidateAIFillRequest,
    CandidateFlatLLMOutput,
    CandidateFullLLMOutput,
    CandidateLightSectionsLLMOutput,
    CertificatesSectionLLMOutput,
    EducationSectionLLMOutput,
    ExperienceSectionLLMOutput,
    InterestsSectionLLMOutput,
    ProjectsSectionLLMOutput,
    TrainingsSectionLLMOutput,
    build_strict_llm_schema,
)
from app.services.candidate_parser import (
    SECTION_MAX_TOKENS,
    SECTION_OUTPUT_MODELS,
    CandidateParser,
    _enforce_cross_section_guardrails,
    _extract_contact_info_regex,
    _normalize_date_str,
    _parse_languages_deterministic,
    _preprocess_raw_text,
    _sanitize_parsed_sections,
    _segment_raw_text,
    _split_projects_into_chunks,
)
from tests.conftest import test_session_factory as db_session_factory

SAMPLE_USER_KB_MARKDOWN = """# Jan Kowalski
Email: jan.kowalski@example.com
Telefon: +48 500 123 456
GitHub: github.com/jankowalski
LinkedIn: linkedin.com/in/jankowalski
Lokalizacja: Lublin, Polska

## O mnie
Doświadczony inżynier oprogramowania i DevOps. Pasjonat konteneryzacji i automatyzacji.

## Wykształcenie
- Zespół Szkół Elektronicznych w Lublinie, Technik Informatyk (2016 - 2020)
- Politechnika Lubelska, Inżynier Informatyki (2020 - 2024)
- Politechnika Lubelska, Magister Inżynier Informatyki (2024 - obecnie)

## Doświadczenie zawodowe
- Praktykant w firmie Mk Systems (2021-07 - 2021-09)
  Konfiguracja sieci firmowych, konfiguracja serwerów Linux.

## Projekty
- Homelab K3s: Domowe środowisko laboratoryjne oparte o k3s i Proxmox.
- LAN & Firewall Configuration: Wdrożenie OPNsense i segmentacja sieci VLAN.
- Plan zajęć: Aplikacja mobilna do planowania zajęć dla studentów Politechniki Lubelskiej.
- GameVibes: Platforma społecznościowa dla graczy z silnikiem rekomendacji gier.
- K8s Cluster Monitoring: Prometheus, Grafana i Alertmanager w klastrze Bare-metal.
- AncyMon: System monitorowania maszyn wirtualnych i usług w sieci lokalnej.
- KandidFlow: Platforma automatyzacji rekrutacji IT oparta na FastAPI i React.

## Certyfikaty
- CCNA: Introduction to Networks (Cisco Networking Academy, 2022)
- E.12, E.13, E.14 (OKE Kraków, 2020)
- Google Cloud Certified Associate Cloud Engineer (Google, 2023)

## Umiejętności
- Platform & Cloud: Docker, Kubernetes, Linux, AWS, Proxmox
- Backend & DevOps: Python, FastAPI, CI/CD, Git, PostgreSQL

## Języki
- Polski: Ojczysty (Native)
- Angielski: B2/C1

## Klauzula RODO
Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb rekrutacji.
"""


def test_extract_contact_info_regex() -> None:
    """Test deterministic contact extraction from text."""
    text = (
        "# Jan Kowalski\n"
        "Kontakt:\n"
        "Email: jan.kowalski@example.com\n"
        "Tel: +48 500 123 456\n"
        "GitHub: https://github.com/jankowalski\n"
        "LinkedIn: https://www.linkedin.com/in/jankowalski\n"
        "Portfolio: https://jankowalski.dev\n"
        "Lokalizacja: Lublin, Polska\n"
    )

    info = _extract_contact_info_regex(text)
    assert info["full_name"] == "Jan Kowalski"
    assert info["email"] == "jan.kowalski@example.com"
    assert info["phone"] == "+48 500 123 456"
    assert info["github"] == "github.com/jankowalski"
    assert info["linkedin"] == "linkedin.com/in/jankowalski"
    assert info["portfolio"] == "https://jankowalski.dev"
    assert info["location"] == "Lublin, Polska"


def test_extract_contact_info_regex_alternative_formats() -> None:
    """Test contact extraction with 9-digit unseparated phones and clean handles."""
    text = (
        "Imię i nazwisko: Anna Maria Nowak\n"
        "Adres pocztowy: anna.nowak@poczta.onet.pl\n"
        "Telefon komórkowy: 601999888\n"
        "Profil: github.com/annanowak\n"
        "Profil zawodowy: linkedin.com/in/anna-nowak-123\n"
    )

    info = _extract_contact_info_regex(text)
    assert info["full_name"] == "Anna Maria Nowak"
    assert info["email"] == "anna.nowak@poczta.onet.pl"
    assert info["phone"] == "601999888"
    assert info["github"] == "github.com/annanowak"
    assert info["linkedin"] == "linkedin.com/in/anna-nowak-123"


def test_segment_raw_text_markdown_headings() -> None:
    """Test segmentation with markdown headings and nested subheadings."""
    segments = _segment_raw_text(SAMPLE_USER_KB_MARKDOWN)

    assert "header" in segments
    assert "Jan Kowalski" in segments["header"]

    assert "summary" in segments
    assert "Doświadczony inżynier" in segments["summary"]

    assert "education" in segments
    assert "Politechnika Lubelska" in segments["education"]
    assert "Zespół Szkół Elektronicznych" in segments["education"]

    assert "experience" in segments
    assert "Mk Systems" in segments["experience"]

    assert "projects" in segments
    assert "Homelab K3s" in segments["projects"]
    assert "AncyMon" in segments["projects"]
    assert "KandidFlow" in segments["projects"]

    assert "certificates" in segments
    assert "CCNA" in segments["certificates"]
    assert "OKE Kraków" in segments["certificates"]

    assert "skills" in segments
    assert "Docker, Kubernetes" in segments["skills"]

    assert "languages" in segments
    assert "Angielski: B2/C1" in segments["languages"]

    assert "clause" in segments
    assert "Wyrażam zgodę" in segments["clause"]


def test_segment_raw_text_uppercase_labels() -> None:
    """Test segmentation with uppercase labels and colons."""
    text = (
        "WYKSZTAŁCENIE:\n"
        "Politechnika Warszawska\n\n"
        "DOŚWIADCZENIE ZAWODOWE:\n"
        "Software Engineer w ABC Corp\n\n"
        "PROJEKTY:\n"
        "System CRM w Django\n\n"
        "UMIEJĘTNOŚCI:\n"
        "Python, Django, PostgreSQL\n"
    )
    segments = _segment_raw_text(text)
    assert "education" in segments
    assert "Politechnika Warszawska" in segments["education"]
    assert "experience" in segments
    assert "ABC Corp" in segments["experience"]
    assert "projects" in segments
    assert "System CRM" in segments["projects"]
    assert "skills" in segments
    assert "Python, Django" in segments["skills"]


def test_enforce_cross_section_guardrails_relocates_misclassified_projects() -> None:
    """Test guardrails relocating schools, certificates, and internships from projects."""
    misclassified_sections = [
        {"id": "summary", "type": "summary", "title": "O mnie", "content": "Opis kandydata"},
        {
            "id": "projects",
            "type": "projects",
            "title": "Projekty",
            "items": [
                # Misclassified Education items
                {
                    "name": "Zespół Szkół Elektronicznych w Lublinie",
                    "role": "Technik Informatyk",
                    "description": "Technik Informatyk (2016-2020)",
                    "start_date": "2016",
                    "end_date": "2020",
                },
                {
                    "name": "Politechnika Lubelska",
                    "role": "Inżynier Informatyki",
                    "description": "Studia I stopnia",
                    "start_date": "2020",
                    "end_date": "2024",
                },
                {
                    "name": "Politechnika Lubelska",
                    "role": "Magister Inżynier Informatyki",
                    "description": "Studia II stopnia",
                    "start_date": "2024",
                    "end_date": "present",
                },
                # Misclassified Experience item
                {
                    "name": "Mk Systems",
                    "role": "Praktykant",
                    "description": "Konfiguracja sieci i serwerów.",
                    "start_date": "2021-07",
                    "end_date": "2021-09",
                },
                # Misclassified Certificates
                {
                    "name": "CCNA: Introduction to Networks",
                    "role": "Cisco Networking Academy",
                    "description": "Certyfikat Cisco",
                    "start_date": "2022",
                },
                {
                    "name": "Kwalifikacje zawodowe E.12, E.13, E.14",
                    "role": "OKE Kraków",
                    "description": "Egzaminy OKE",
                    "start_date": "2020",
                },
                {
                    "name": "Google Cloud Certified Associate Cloud Engineer",
                    "role": "Google",
                    "description": "Certyfikat chmurowy GCP",
                    "start_date": "2023",
                },
                # Legitimate projects that MUST remain
                {
                    "name": "Homelab K3s",
                    "role": "Twórca",
                    "description": "Domowe środowisko laboratoryjne.",
                    "technologies": ["k3s", "Linux"],
                },
                {
                    "name": "LAN & Firewall Configuration",
                    "role": "Twórca",
                    "description": "Wdrożenie OPNsense i VLAN.",
                    "technologies": ["OPNsense", "Networking"],
                },
                {
                    "name": "Plan zajęć",
                    "role": "Twórca",
                    "description": "Aplikacja dla studentów Politechniki.",
                    "technologies": ["Flutter"],
                },
                {
                    "name": "GameVibes",
                    "role": "Twórca",
                    "description": "Platforma społecznościowa dla graczy.",
                    "technologies": ["Python", "FastAPI"],
                },
                {
                    "name": "AncyMon",
                    "role": "Twórca",
                    "description": "System monitorowania maszyn.",
                    "technologies": ["Go", "Docker"],
                },
                {
                    "name": "KandidFlow",
                    "role": "Współtwórca",
                    "description": "Platforma automatyzacji rekrutacji IT.",
                    "technologies": ["Python", "React", "Typst"],
                },
            ],
        },
        {"id": "education", "type": "education", "title": "Edukacja", "items": []},
        {
            "id": "experience",
            "type": "experience",
            "title": "Doświadczenie zawodowe",
            "items": [],
        },
        {"id": "certificates", "type": "certificates", "title": "Certyfikaty", "items": []},
    ]

    contact_info = {"email": None, "phone": None}
    raw_text = "Jan Kowalski, email: jan@example.com, tel: +48 500 123 456"

    sanitized, updated_contact = _enforce_cross_section_guardrails(
        misclassified_sections, contact_info, raw_text
    )

    # 1. Contact info backfilled from regex
    assert updated_contact["email"] == "jan@example.com"
    assert updated_contact["phone"] == "+48 500 123 456"

    sec_map = {s["id"]: s for s in sanitized}

    # 2. Education received 3 items
    edu_sec = sec_map["education"]
    assert len(edu_sec["items"]) == 3
    edu_institutions = [it["institution"] for it in edu_sec["items"]]
    assert "Zespół Szkół Elektronicznych w Lublinie" in edu_institutions
    assert edu_institutions.count("Politechnika Lubelska") == 2
    degrees = [it["degree"] for it in edu_sec["items"]]
    assert any("Technik" in d for d in degrees)
    assert any("Inżynier" in d for d in degrees)
    assert any("Magister" in d for d in degrees)

    # 3. Experience received Mk Systems
    exp_sec = sec_map["experience"]
    assert len(exp_sec["items"]) == 1
    assert exp_sec["items"][0]["company"] == "Mk Systems"
    assert exp_sec["items"][0]["position"] == "Praktykant"

    # 4. Certificates received 3 items
    cert_sec = sec_map["certificates"]
    assert len(cert_sec["items"]) == 3
    cert_names = [it["name"] for it in cert_sec["items"]]
    assert any("CCNA" in name for name in cert_names)
    assert any("OKE" in name or "E.12" in name for name in cert_names)
    assert any("Google Cloud" in name for name in cert_names)

    # 5. Projects contains ONLY real projects
    proj_sec = sec_map["projects"]
    proj_names = [it["name"] for it in proj_sec["items"]]
    assert len(proj_names) == 6
    assert "Homelab K3s" in proj_names
    assert "LAN & Firewall Configuration" in proj_names
    assert "Plan zajęć" in proj_names
    assert "GameVibes" in proj_names
    assert "AncyMon" in proj_names
    assert "KandidFlow" in proj_names
    # Verify no schools or certificates remain in projects
    assert not any("Politechnika" in name for name in proj_names)
    assert not any("Zespół Szkół" in name for name in proj_names)
    assert not any("CCNA" in name for name in proj_names)
    assert not any("Mk Systems" in name for name in proj_names)


@pytest.mark.asyncio
async def test_end_to_end_parse_and_apply_user_scenario(
    async_client: httpx.AsyncClient,
) -> None:
    """Test end-to-end adaptive single-pass parsing with the user's structured knowledge base."""
    flat_llm_output = {
        "full_name": "Jan Kowalski",
        "contact_info": {
            "email": "jan.kowalski@example.com",
            "phone": "+48 500 123 456",
            "location": "Lublin, Polska",
            "github": "github.com/jankowalski",
            "linkedin": "linkedin.com/in/jankowalski",
            "portfolio": "",
        },
        "summary": (
            "Doświadczony inżynier oprogramowania i DevOps. "
            "Pasjonat konteneryzacji i automatyzacji."
        ),
        "education": [
            {
                "institution": "Zespół Szkół Elektronicznych w Lublinie",
                "degree": "Technik Informatyk",
                "field_of_study": "Informatyka",
                "start_date": "2016",
                "end_date": "2020",
            },
            {
                "institution": "Politechnika Lubelska",
                "degree": "Inżynier",
                "field_of_study": "Informatyka",
                "start_date": "2020",
                "end_date": "2024",
            },
            {
                "institution": "Politechnika Lubelska",
                "degree": "Magister Inżynier",
                "field_of_study": "Informatyka",
                "start_date": "2024",
                "end_date": "present",
            },
        ],
        "experience": [
            {
                "position": "Praktykant",
                "company": "Mk Systems",
                "location": "Lublin",
                "start_date": "2021-07",
                "end_date": "2021-09",
                "highlights": [
                    "Konfiguracja sieci firmowych",
                    "Konfiguracja serwerów Linux",
                ],
            }
        ],
        "projects": [
            {
                "name": "Homelab K3s",
                "role": "Twórca",
                "url": "",
                "start_date": "2023",
                "end_date": "present",
                "description": "Domowe środowisko laboratoryjne oparte o k3s i Proxmox.",
                "technologies": ["k3s", "Proxmox", "Linux"],
            },
            {
                "name": "LAN & Firewall Configuration",
                "role": "Twórca",
                "url": "",
                "start_date": "2023",
                "end_date": "2023",
                "description": "Wdrożenie OPNsense i segmentacja sieci VLAN.",
                "technologies": ["OPNsense", "VLAN", "Networking"],
            },
            {
                "name": "Plan zajęć",
                "role": "Twórca",
                "url": "",
                "start_date": "2023",
                "end_date": "present",
                "description": (
                    "Aplikacja mobilna do planowania zajęć dla studentów Politechniki."
                ),
                "technologies": ["Flutter", "Dart", "Firebase"],
            },
            {
                "name": "GameVibes",
                "role": "Twórca",
                "url": "",
                "start_date": "2024",
                "end_date": "present",
                "description": "Platforma społecznościowa dla graczy.",
                "technologies": ["FastAPI", "PostgreSQL", "React"],
            },
            {
                "name": "K8s Cluster Monitoring",
                "role": "Twórca",
                "url": "",
                "start_date": "2024",
                "end_date": "2024",
                "description": "Prometheus, Grafana i Alertmanager w Bare-metal.",
                "technologies": ["Kubernetes", "Prometheus", "Grafana"],
            },
            {
                "name": "AncyMon",
                "role": "Twórca",
                "url": "",
                "start_date": "2024",
                "end_date": "present",
                "description": "System monitorowania maszyn wirtualnych.",
                "technologies": ["Go", "Docker"],
            },
            {
                "name": "KandidFlow",
                "role": "Współtwórca",
                "url": "github.com/Adamad7/kandid-flow",
                "start_date": "2024",
                "end_date": "present",
                "description": "Platforma automatyzacji rekrutacji IT.",
                "technologies": ["Python", "FastAPI", "React", "Typst"],
            },
        ],
        "certificates": [
            {
                "name": "CCNA: Introduction to Networks",
                "issuer": "Cisco Networking Academy",
                "issue_date": "2022",
            },
            {
                "name": "E.12, E.13, E.14",
                "issuer": "OKE Kraków",
                "issue_date": "2020",
            },
            {
                "name": "Google Cloud Certified Associate Cloud Engineer",
                "issuer": "Google Cloud",
                "issue_date": "2023",
            },
        ],
        "skills": [
            {
                "category": "Platform & Cloud",
                "skills": ["Docker", "Kubernetes", "Linux", "AWS", "Proxmox"],
            },
            {
                "category": "Backend & DevOps",
                "skills": ["Python", "FastAPI", "CI/CD", "Git", "PostgreSQL"],
            },
        ],
        "languages": [
            {"name": "Polski", "level": "Ojczysty (Native)"},
            {"name": "Angielski", "level": "B2/C1"},
        ],
        "trainings": [],
        "achievements": [],
        "interests": {"items": [], "content": ""},
        "clause": "",
    }

    target_mock = "app.services.candidate_parser.llm_client.generate_json"
    with patch(target_mock, new_callable=AsyncMock, return_value=flat_llm_output) as mock_gen:
        response = await async_client.post(
            "/api/v1/candidate/ai-fill",
            json={
                "text": SAMPLE_USER_KB_MARKDOWN,
                "mode": "replace",
            },
        )
        assert response.status_code == 200
        # Single-pass executes exactly 1 LLM call instead of 8+ segmented calls
        assert mock_gen.call_count == 1
        assert mock_gen.call_args.kwargs["response_schema"] == build_strict_llm_schema(
            CandidateFlatLLMOutput
        )
        # RODO clause body was stripped from the LLM prompt (extracted deterministically)
        assert "Wyrażam zgodę na przetwarzanie" not in mock_gen.call_args.kwargs["user_prompt"]

        candidate = response.json()

        # 1. Full name & contact info
        assert candidate["full_name"] == "Jan Kowalski"
        assert candidate["contact_info"]["email"] == "jan.kowalski@example.com"
        assert candidate["contact_info"]["phone"] == "+48 500 123 456"
        assert candidate["contact_info"]["github"] == "github.com/jankowalski"
        assert candidate["contact_info"]["linkedin"] == "linkedin.com/in/jankowalski"
        assert candidate["contact_info"]["location"] == "Lublin, Polska"

        sec_map = {s["id"]: s for s in candidate["sections"]}

        # 2. Summary fast-path verification
        assert "Doświadczony inżynier" in sec_map["summary"]["content"]

        # 3. Clause fast-path verification
        assert "Wyrażam zgodę" in sec_map["clause"]["content"]

        # 4. Education has exactly 3 items
        edu_items = sec_map["education"]["items"]
        assert len(edu_items) == 3
        edu_institutions = [it["institution"] for it in edu_items]
        assert "Zespół Szkół Elektronicznych w Lublinie" in edu_institutions
        assert edu_institutions.count("Politechnika Lubelska") == 2

        # 5. Experience has Mk Systems
        exp_items = sec_map["experience"]["items"]
        assert len(exp_items) == 1
        assert exp_items[0]["company"] == "Mk Systems"
        assert exp_items[0]["position"] == "Praktykant"

        # 6. Certificates has 3 items
        cert_items = sec_map["certificates"]["items"]
        assert len(cert_items) == 3
        cert_issuers = [it["issuer"] for it in cert_items]
        assert "Cisco Networking Academy" in cert_issuers
        assert "OKE Kraków" in cert_issuers
        assert "Google Cloud" in cert_issuers

        # 7. Projects has 7 items, zero schools or certs
        proj_items = sec_map["projects"]["items"]
        assert len(proj_items) == 7
        proj_names = [it["name"] for it in proj_items]
        assert "Homelab K3s" in proj_names
        assert "LAN & Firewall Configuration" in proj_names
        assert "Plan zajęć" in proj_names
        assert "GameVibes" in proj_names
        assert "K8s Cluster Monitoring" in proj_names
        assert "AncyMon" in proj_names
        assert "KandidFlow" in proj_names

        # 8. Skills has categories
        skill_cats = sec_map["skills"]["items"]
        assert len(skill_cats) == 2
        cat_names = [c["category"] for c in skill_cats]
        assert "Platform & Cloud" in cat_names
        assert "Backend & DevOps" in cat_names

        # 9. Languages
        lang_items = sec_map["languages"]["items"]
        assert len(lang_items) == 2
        lang_names = [lang["name"] for lang in lang_items]
        assert "Polski" in lang_names
        assert "Angielski" in lang_names

        # 10. Guarantee all 11 sections
        assert len(candidate["sections"]) == 11

        # Clean up database to baseline Jan Kowalski
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_direct_service_parse_and_apply_user_scenario() -> None:
    """Test CandidateParser.parse_and_apply directly on AsyncSession."""
    sparse_seg_output = {
        "items": [
            {
                "institution": "Politechnika Lubelska",
                "degree": "Inżynier",
                "field_of_study": "Informatyka",
                "start_date": "2020",
                "end_date": "2024",
            }
        ]
    }

    target_mock = "app.services.candidate_parser.llm_client.generate_json"
    with patch(target_mock, new_callable=AsyncMock) as mock_gen:
        mock_gen.return_value = sparse_seg_output

        async with db_session_factory() as session:
            req = CandidateAIFillRequest(
                text=SAMPLE_USER_KB_MARKDOWN,
                mode="replace",
            )
            candidate = await CandidateParser.parse_and_apply(req, session)
            assert candidate.full_name == "Jan Kowalski"
            assert candidate.contact_info["email"] == "jan.kowalski@example.com"
            assert len(candidate.sections) == 11


def _assert_strict_schema_tree(node: Any) -> None:
    """Recursively verify schema has no forbidden keys and sets required on objects."""
    if isinstance(node, list):
        for item in node:
            _assert_strict_schema_tree(item)
        return
    if not isinstance(node, dict):
        return

    for forbidden in ("$defs", "$ref", "default", "title", "additionalProperties"):
        assert forbidden not in node, f"Forbidden key '{forbidden}' found in schema node: {node}"

    if node.get("type") == "object" and isinstance(node.get("properties"), dict):
        assert node.get("required") == list(node["properties"].keys())

    for key, val in node.items():
        if key == "properties" and isinstance(val, dict):
            for prop_schema in val.values():
                _assert_strict_schema_tree(prop_schema)
        else:
            _assert_strict_schema_tree(val)


def _assert_no_anyof(node: Any) -> None:
    """Recursively verify schema contains zero anyOf/oneOf unions."""
    if isinstance(node, list):
        for item in node:
            _assert_no_anyof(item)
        return
    if not isinstance(node, dict):
        return
    assert "anyOf" not in node, f"Unexpected anyOf in union-free schema: {node}"
    assert "oneOf" not in node, f"Unexpected oneOf in union-free schema: {node}"
    for val in node.values():
        _assert_no_anyof(val)


def test_build_strict_llm_schema_for_all_models() -> None:
    """Verify build_strict_llm_schema strips forbidden keys and marks all props required."""
    target_models = [
        ProjectsSectionLLMOutput,
        EducationSectionLLMOutput,
        ExperienceSectionLLMOutput,
        CertificatesSectionLLMOutput,
        TrainingsSectionLLMOutput,
        AchievementsSectionLLMOutput,
        InterestsSectionLLMOutput,
        CandidateFlatLLMOutput,
        CandidateLightSectionsLLMOutput,
        CandidateFullLLMOutput,
        *SECTION_OUTPUT_MODELS.values(),
    ]
    for model_cls in target_models:
        schema = build_strict_llm_schema(model_cls)
        assert isinstance(schema, dict)
        assert schema.get("type") == "object"
        _assert_strict_schema_tree(schema)

    # Flat single-pass and batched light schemas must contain zero anyOf unions
    _assert_no_anyof(build_strict_llm_schema(CandidateFlatLLMOutput))
    _assert_no_anyof(build_strict_llm_schema(CandidateLightSectionsLLMOutput))


def test_preprocess_raw_text_entities_affine_hr_and_escapes() -> None:
    """Verify HTML unescaping, 20; stripping, HR removal, and Markdown unescaping."""
    raw = (
        "# Jan Kowalski\n"
        "***\n"
        "Opis: &#x4C;ekki &#x41;gent &#x4F;dporność&#x20;na awarie.\n"
        "Data wydania: 20;16.12.2025\n"
        "Technologie: CYBER\\_MIL, fl\\_chart, rozmiar \\~10–15 MB, 2 \\* 3 = 6.\n"
        "\\* dosłowna gwiazdka na początku\n"
        "```bash\n"
        "echo '---'\n"
        "echo 'keep\\_escape'\n"
        "```\n"
        "# Klauzula RODO\n"
        "***\n\n"
        "Wyrażam zgodę na przetwarzanie moich danych osobowych.\n"
    )
    cleaned = _preprocess_raw_text(raw)
    assert "Lekki Agent Odporność na awarie." in cleaned
    assert "Data wydania: 16.12.2025" in cleaned
    assert "20;16.12.2025" not in cleaned
    assert "CYBER_MIL, fl_chart, rozmiar ~10–15 MB, 2 * 3 = 6." in cleaned
    assert r"\* dosłowna gwiazdka" in cleaned
    assert "echo '---'" in cleaned
    assert r"echo 'keep\_escape'" in cleaned
    assert "***" not in cleaned


def test_normalize_date_str_and_sanitize_edge_cases() -> None:
    """Verify deterministic date normalization, experience end_date default, and interests cap."""
    assert _normalize_date_str("3.09.2017") == "2017-09-03"
    assert _normalize_date_str("28.05.2021") == "2021-05-28"
    assert _normalize_date_str("2017-09-03T00:00:00Z") == "2017-09-03"
    assert _normalize_date_str("20;16.12.2025") == "2025-12-16"
    assert _normalize_date_str("05.2024") == "2024-05"
    assert _normalize_date_str("obecnie") == "present"
    assert _normalize_date_str("DO DZIŚ") == "present"
    assert _normalize_date_str("") == ""

    raw_sections = [
        {
            "id": "experience",
            "type": "experience",
            "items": [
                {
                    "position": "Praktykant",
                    "company": "TechPol Sp. z o.o.",
                    "start_date": "27.01.2020",
                    "end_date": "",
                    "highlights": ["Utrzymanie systemów Linux"],
                },
                {
                    "position": "Developer",
                    "company": "InnoDev",
                    "start_date": "2022-03-01T00:00:00Z",
                    "end_date": "obecnie",
                    "highlights": ["FastAPI"],
                },
            ],
        },
        {
            "id": "education",
            "type": "education",
            "items": [
                {
                    "institution": "Politechnika Warszawska",
                    "degree": "Inżynier",
                    "start_date": "3.09.2017",
                    "end_date": "28.05.2021",
                }
            ],
        },
        {
            "id": "certificates",
            "type": "certificates",
            "items": [
                {
                    "name": "Cert X",
                    "issuer": "Org",
                    "issue_date": "20;16.12.2025",
                }
            ],
        },
        {
            "id": "interests",
            "type": "interests",
            "items": [f"Hobby {i}" for i in range(120)],
            "content": "Opis zainteresowań.",
        },
    ]
    sanitized = _sanitize_parsed_sections(raw_sections)
    sec_map = {s["id"]: s for s in sanitized}

    exp_items = sec_map["experience"]["items"]
    assert exp_items[0]["start_date"] == "2020-01-27"
    assert exp_items[0]["end_date"] == ""
    assert exp_items[1]["start_date"] == "2022-03-01"
    assert exp_items[1]["end_date"] == "present"

    edu_items = sec_map["education"]["items"]
    assert edu_items[0]["start_date"] == "2017-09-03"
    assert edu_items[0]["end_date"] == "2021-05-28"

    cert_items = sec_map["certificates"]["items"]
    assert cert_items[0]["issue_date"] == "2025-12-16"

    int_items = sec_map["interests"]["items"]
    assert len(int_items) == 30
    assert int_items[0] == "Hobby 0"
    assert int_items[-1] == "Hobby 29"


def test_split_projects_into_chunks_ordered_batches() -> None:
    """Verify splitting 9 projects (2 huge + 7 short) preserves subheadings and batch order."""
    huge_a = (
        "### MegaSystem Alpha\n"
        "#### Architektura\n"
        + ("Szczegółowy opis architektury mikroserwisowej w Python i FastAPI. " * 25)
        + "\nhttps://github.com/jankowalski/megasystem-alpha\n"
    )
    huge_b = (
        "### MegaPlatform Beta\n"
        "#### Moduły\n"
        + ("Kompleksowy system analityczny z kolejką Redis i bazą PostgreSQL. " * 25)
        + "\nhttps://github.com/jankowalski/megaplatform-beta\n"
    )
    shorts = [
        f"### ShortProject {i}\nKrótki opis narzędzia {i}.\nhttps://github.com/jankowalski/short-{i}"
        for i in range(1, 8)
    ]
    sec_text = "\n\n".join([huge_a, huge_b, *shorts])

    chunks = _split_projects_into_chunks(sec_text)
    assert len(chunks) == 5
    assert "MegaSystem Alpha" in chunks[0]
    assert "#### Architektura" in chunks[0]
    assert "MegaPlatform Beta" not in chunks[0]

    assert "MegaPlatform Beta" in chunks[1]
    assert "ShortProject 1" in chunks[2]
    assert "ShortProject 3" in chunks[2]
    assert "ShortProject 4" in chunks[3]
    assert "ShortProject 6" in chunks[3]
    assert "ShortProject 7" in chunks[4]


@pytest.mark.asyncio
async def test_segmented_projects_chunking_url_backfill_and_scoped_guardrails(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify 9-project chunking, URL backfill, RODO HR cleanup, and no false project relocation."""
    huge_a = (
        "### MegaSystem Alpha\n"
        "#### Architektura\n"
        + ("Opis systemu rozproszonego z FastAPI i PostgreSQL. " * 35)
        + "\nRepozytorium: https://github.com/jankowalski/megasystem-alpha\n"
    )
    huge_b = (
        "### MegaPlatform Beta\n"
        "#### Funkcje\n"
        + ("Platforma obserwowalności w Docker i Prometheus. " * 35)
        + "\nRepozytorium: https://github.com/jankowalski/megaplatform-beta\n"
    )
    shorts = [
        f"### ShortProject {i}\nOpis projektu {i}.\nhttps://github.com/jankowalski/short-{i}"
        for i in range(1, 7)
    ]
    plan_project = (
        "### Plan Zajęć Politechniki\n"
        "Aplikacja mobilna wspierająca organizację planu zajęć dla studentów.\n"
        "https://github.com/jankowalski/plan-zajec"
    )
    full_doc = (
        "# Jan Kowalski\n"
        "Email: jan.kowalski@example.com\n"
        "Telefon: +48 500 123 456\n\n"
        "# Edukacja\n"
        "- Politechnika Warszawska, Inżynier (3.09.2017 - 28.05.2021)\n\n"
        "# Projekty\n"
        + "\n\n".join([huge_a, huge_b, *shorts, plan_project])
        + "\n\n# Klauzula RODO\n"
        "***\n\n"
        "Wyrażam zgodę na przetwarzanie moich danych osobowych.\n"
    )

    captured_project_calls: list[dict[str, Any]] = []

    async def mock_generate_json(system_prompt: str, user_prompt: str, **kwargs: Any) -> Any:
        sys_lower = system_prompt.lower()
        if "educational" in sys_lower:
            assert kwargs.get("max_tokens") == SECTION_MAX_TOKENS["education"]
            assert kwargs.get("timeout") == 90.0
            return {
                "items": [
                    {
                        "institution": "Politechnika Warszawska",
                        "degree": "Inżynier",
                        "field_of_study": "Informatyka",
                        "start_date": "3.09.2017",
                        "end_date": "28.05.2021",
                    }
                ]
            }
        if "technical project" in sys_lower:
            assert kwargs.get("max_tokens") == SECTION_MAX_TOKENS["projects"]
            assert kwargs.get("timeout") == 90.0
            captured_project_calls.append({"user_prompt": user_prompt, "kwargs": kwargs})
            items: list[dict[str, Any]] = []
            for hdr in re.findall(r"^###\s+(.+)$", user_prompt, flags=re.MULTILINE):
                items.append(
                    {
                        "name": hdr.strip(),
                        "role": "Twórca",
                        "url": "",  # Intentionally empty to verify deterministic backfill
                        "start_date": "",
                        "end_date": "",
                        "description": f"Opis techniczny dla {hdr.strip()}",
                        "technologies": [],  # Intentionally empty even for Plan Zajęć Politechniki
                    }
                )
            return {"items": items}
        return {"items": []}

    try:
        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            side_effect=mock_generate_json,
        ):
            res = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": full_doc,
                    "mode": "replace",
                    "llm_provider": "local",
                    "context_window": 16384,
                },
            )
            assert res.status_code == 200
            data = res.json()

        # Verify 5 project chunks were invoked
        assert len(captured_project_calls) == 5

        sec_map = {s["id"]: s for s in data["sections"]}
        proj_items = sec_map["projects"]["items"]
        assert len(proj_items) == 9
        assert [p["name"] for p in proj_items] == [
            "MegaSystem Alpha",
            "MegaPlatform Beta",
            "ShortProject 1",
            "ShortProject 2",
            "ShortProject 3",
            "ShortProject 4",
            "ShortProject 5",
            "ShortProject 6",
            "Plan Zajęć Politechniki",
        ]
        # Verify deterministic URL backfill across single- and multi-project batches
        assert proj_items[0]["url"] == "https://github.com/jankowalski/megasystem-alpha"
        assert proj_items[1]["url"] == "https://github.com/jankowalski/megaplatform-beta"
        assert proj_items[2]["url"] == "https://github.com/jankowalski/short-1"
        assert proj_items[8]["url"] == "https://github.com/jankowalski/plan-zajec"

        # Verify Plan Zajęć Politechniki was NOT relocated to education
        edu_items = sec_map["education"]["items"]
        assert len(edu_items) == 1
        assert edu_items[0]["start_date"] == "2017-09-03"
        assert edu_items[0]["end_date"] == "2021-05-28"

        # Verify RODO clause has no leading '**'
        assert (
            sec_map["clause"]["content"] == "Wyrażam zgodę na przetwarzanie moich danych osobowych."
        )
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


def test_parse_languages_deterministic() -> None:
    """Verify deterministic language parser handles bulleted lists and rejects prose."""
    clean_text = "- Polski: Ojczysty (Native)\n- **Angielski** - B2/C1\nNiemiecki (B1)\n"
    parsed = _parse_languages_deterministic(clean_text)
    assert parsed == [
        {"name": "Polski", "level": "Ojczysty (Native)"},
        {"name": "Angielski", "level": "B2/C1"},
        {"name": "Niemiecki", "level": "B1"},
    ]

    prose = "Posługuję się językiem angielskim w mowie i piśmie na co dzień w pracy zespołowej."
    assert _parse_languages_deterministic(prose) is None


@pytest.mark.asyncio
async def test_segmented_batched_light_sections_reduces_llm_calls(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify small-context local mode batches light sections into 1 call and skips languages."""
    doc = (
        "# Jan Kowalski\n"
        "Email: jan@example.com\n\n"
        "## Edukacja\n"
        "- Politechnika Warszawska, Inżynier (2018-2022)\n\n"
        "## Certyfikaty\n"
        "- CKA (CNCF, 2024)\n\n"
        "## Osiągnięcia\n"
        "- 1. miejsce Hackathon AI (2024)\n\n"
        "## Języki\n"
        "- Polski: Ojczysty\n"
        "- Angielski: C1\n\n"
        "## Klauzula RODO\n"
        "Wyrażam zgodę na przetwarzanie danych osobowych.\n"
    )

    batched_response = {
        "education": [
            {
                "institution": "Politechnika Warszawska",
                "degree": "Inżynier",
                "field_of_study": "Informatyka",
                "start_date": "2018",
                "end_date": "2022",
            }
        ],
        "certificates": [
            {"name": "CKA", "issuer": "CNCF", "issue_date": "2024"},
        ],
        "languages": [],
        "trainings": [],
        "achievements": [
            {
                "title": "1. miejsce Hackathon AI",
                "issuer": "AI Poland",
                "date": "2024",
                "description": "",
            }
        ],
        "interests": {"items": [], "content": ""},
    }

    try:
        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            return_value=batched_response,
        ) as mock_gen:
            res = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": doc,
                    "mode": "replace",
                    "llm_provider": "local",
                    "context_window": 16384,
                },
            )
            assert res.status_code == 200
            # Education + Certificates + Achievements batched into 1 call;
            # Languages + Clause parsed deterministically with 0 calls!
            assert mock_gen.call_count == 1
            assert mock_gen.call_args.kwargs["response_schema"] == build_strict_llm_schema(
                CandidateLightSectionsLLMOutput
            )

            sec_map = {s["id"]: s for s in res.json()["sections"]}
            assert len(sec_map["education"]["items"]) == 1
            assert len(sec_map["certificates"]["items"]) == 1
            assert len(sec_map["achievements"]["items"]) == 1
            assert [it["name"] for it in sec_map["languages"]["items"]] == ["Polski", "Angielski"]
            assert "Wyrażam zgodę" in sec_map["clause"]["content"]
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_single_pass_preserves_unmapped_sections_and_1m_context_window(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify Single-Pass keeps unmapped headings in prompt and accepts 1M context_window."""
    doc = (
        "# Anna Nowak\n"
        "Email: anna@example.com\n\n"
        "## Edukacja\n"
        "- AGH, Magister Informatyki (2020-2025)\n\n"
        "## Publikacje\n"
        "- Artykuł naukowy o rozproszonych bazach danych (IEEE 2024)\n\n"
        "## Wolontariat\n"
        "- Mentor w kole naukowym AI\n"
    )

    try:
        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            return_value={
                "full_name": "Anna Nowak",
                "contact_info": {"email": "anna@example.com"},
                "education": [
                    {
                        "institution": "AGH",
                        "degree": "Magister",
                        "field_of_study": "Informatyka",
                        "start_date": "2020",
                        "end_date": "2025",
                    }
                ],
                "achievements": [
                    {
                        "title": "Artykuł naukowy o rozproszonych bazach danych",
                        "issuer": "IEEE",
                        "date": "2024",
                        "description": "",
                    }
                ],
            },
        ) as mock_gen:
            res = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": doc,
                    "mode": "replace",
                    "context_window": 1_000_000,
                },
            )
            assert res.status_code == 200
            assert mock_gen.call_count == 1
            sent_prompt = mock_gen.call_args.kwargs["user_prompt"]
            assert "Artykuł naukowy" in sent_prompt
            assert "Mentor w kole naukowym" in sent_prompt
            sec_map = {s["id"]: s for s in res.json()["sections"]}
            assert len(sec_map["achievements"]["items"]) == 1
    finally:
        await async_client.post("/api/v1/candidate/reset-default")
