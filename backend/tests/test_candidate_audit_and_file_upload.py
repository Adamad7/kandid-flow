"""Tests for Candidate Knowledge Base audit fixes and .txt/.md file upload parsing."""

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from sqlalchemy import delete

from app.models.candidate import CandidateProfile
from app.schemas.candidate import (
    DEFAULT_SECTION_CONFIGS,
    CandidateFlatLLMOutput,
    ExperienceSectionLLMOutput,
    build_strict_llm_schema,
)
from app.services.candidate_parser import (
    _detect_dominant_heading_level,
    _extract_contact_info_regex,
    _sanitize_parsed_sections,
    _segment_raw_text,
)
from app.services.llm_client import LLMClient
from tests.conftest import test_session_factory


def test_markdown_segmentation_h3_emoji_bold_and_unmapped_isolation() -> None:
    """Verify ### headings, emoji/bold stripping, and unmapped heading isolation."""
    doc = (
        "# Anna Nowak-Kowalska\n"
        "**Email:** anna.nowak@example.com\n"
        "- **Telefon:** +48 601 202 303\n\n"
        "### 💼 **Doświadczenie zawodowe**\n"
        "- Backend Developer w CloudLabs Sp. z o.o. (2022 - obecnie)\n\n"
        "### **Edukacja:**\n"
        "- Politechnika Gdańska, Magister Informatyki (2018 - 2023)\n\n"
        "### Publikacje\n"
        "- Artykuł naukowy o rozproszonych bazach danych\n\n"
        "### Wolontariat\n"
        "- Mentor w lokalnym kole naukowym\n\n"
        "### 🛠️ Umiejętności\n"
        "- Python, FastAPI, Docker\n"
    )
    assert _detect_dominant_heading_level(doc) == 3

    segments = _segment_raw_text(doc)
    assert "experience" in segments
    assert "CloudLabs" in segments["experience"]
    assert "education" in segments
    assert "Politechnika Gdańska" in segments["education"]
    # Unmapped headings MUST NOT bleed into education!
    assert "Artykuł naukowy" not in segments["education"]
    assert "Mentor w lokalnym" not in segments["education"]
    assert "_unmapped_publikacje" in segments
    assert "_unmapped_wolontariat" in segments
    assert "skills" in segments
    assert "Python, FastAPI, Docker" in segments["skills"]


def test_extract_contact_info_regex_hardening() -> None:
    """Verify scope isolation, bold labels, hyphenated surnames, and non-portfolio exclusion."""
    doc = (
        "# Anna Nowak-Kowalska\n"
        "- **Email:** anna.nk@example.com\n"
        "- **Telefon:** +48 600 700 800\n"
        "- **Lokalizacja:** Gdańsk, Polska\n\n"
        "## Projekty\n"
        "- Aplikacja mobilna: https://play.google.com/store/apps/details?id=com.example.app\n"
        "- Repozytorium projektu: https://github.com/org/open-source-project\n"
        "- Artykuł na blogu: https://medium.com/@anna/architecture\n"
    )
    info = _extract_contact_info_regex(doc)
    assert info["full_name"] == "Anna Nowak-Kowalska"
    assert info["email"] == "anna.nk@example.com"
    assert info["phone"] == "+48 600 700 800"
    assert info["location"] == "Gdańsk, Polska"
    # Project URLs in ## Projekty MUST NOT be hijacked into contact_info
    assert info["github"] is None
    assert info["portfolio"] is None

    # Narrative text without headings mentioning play.google.com must not hijack portfolio
    narrative = (
        "Imię i nazwisko: jan kowalski\n"
        "Opublikowałem aplikację pod adresem "
        "https://play.google.com/store/apps/details?id=com.demo.app "
        "oraz kurs https://www.udemy.com/course/python-pro."
    )
    narrative_info = _extract_contact_info_regex(narrative)
    # Lowercase "jan kowalski" must NOT match full_name
    assert narrative_info["full_name"] is None
    assert narrative_info["portfolio"] is None

    # Explicit portfolio + hyphenated labeled name works
    labeled_doc = (
        "**Imię i nazwisko:** Piotr Wiśniewski-Zieliński\n**Portfolio:** https://piotr-wz.dev\n"
    )
    labeled_info = _extract_contact_info_regex(labeled_doc)
    assert labeled_info["full_name"] == "Piotr Wiśniewski-Zieliński"
    assert labeled_info["portfolio"] == "https://piotr-wz.dev"


def test_sanitize_parsed_sections_no_fabrication_and_dedup() -> None:
    """Verify sanitizer skips empty dicts, keeps empty start_date, and dedups skills."""
    raw = [
        {
            "id": "experience",
            "type": "experience",
            "items": [
                {},  # Empty garbage item must be skipped
                {
                    "position": "Backend Developer",
                    "company": "Acme Corp",
                    # start_date intentionally omitted -> must stay "" (not "2020")
                },
            ],
        },
        {
            "id": "projects",
            "type": "projects",
            "items": [{}, {"name": "RealProject"}],
        },
        {
            "id": "education",
            "type": "education",
            "items": [{}],
        },
        {
            "id": "certificates",
            "type": "certificates",
            "items": [{}],
        },
        {
            "id": "skills",
            "type": "skills",
            "items": [
                {"category": "Backend", "skills": ["Python", "python", "FastAPI", "FASTAPI"]}
            ],
        },
    ]
    sanitized = _sanitize_parsed_sections(raw)
    sec_map = {s["id"]: s for s in sanitized}

    exp_items = sec_map["experience"]["items"]
    assert len(exp_items) == 1
    assert exp_items[0]["position"] == "Backend Developer"
    assert exp_items[0]["start_date"] == ""

    assert len(sec_map["projects"]["items"]) == 1
    assert sec_map["projects"]["items"][0]["name"] == "RealProject"
    assert sec_map["education"]["items"] == []
    assert sec_map["certificates"]["items"] == []
    assert sec_map["skills"]["items"][0]["skills"] == ["Python", "FastAPI"]


@pytest.mark.asyncio
async def test_put_candidate_creates_when_missing_and_validates_full_name(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify PUT /api/v1/candidate handles missing row, default_sections, and blank name."""
    try:
        # Remove singleton row to test create path
        async with test_session_factory() as session:
            await session.execute(delete(CandidateProfile))
            await session.commit()

        # Blank full_name must fail with 422
        bad_resp = await async_client.put(
            "/api/v1/candidate",
            json={"full_name": "   "},
        )
        assert bad_resp.status_code == 422

        # Create with custom default_sections
        custom_defaults = [
            {"id": "summary", "mode": "raw"},
            {"id": "skills", "mode": "ai"},
            {"id": "projects", "mode": "off"},
        ]
        create_resp = await async_client.put(
            "/api/v1/candidate",
            json={
                "full_name": "  Maria Zielińska  ",
                "default_sections": custom_defaults,
            },
        )
        assert create_resp.status_code == 200
        data = create_resp.json()
        assert data["full_name"] == "Maria Zielińska"
        assert data["default_sections"] == custom_defaults

        # Delete again and create WITHOUT default_sections -> uses DEFAULT_SECTION_CONFIGS
        async with test_session_factory() as session:
            await session.execute(delete(CandidateProfile))
            await session.commit()

        default_resp = await async_client.put(
            "/api/v1/candidate",
            json={"full_name": "Tomasz Kot"},
        )
        assert default_resp.status_code == 200
        assert default_resp.json()["default_sections"] == DEFAULT_SECTION_CONFIGS
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_ai_fill_replace_preserves_default_sections_and_passes_response_schema(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify replace mode preserves default_sections and passes Pydantic response_schema."""
    try:
        await async_client.post("/api/v1/candidate/reset-default")
        custom_defaults = [
            {"id": "summary", "mode": "raw"},
            {"id": "projects", "mode": "off"},
        ]
        put_res = await async_client.put(
            "/api/v1/candidate",
            json={"default_sections": custom_defaults},
        )
        assert put_res.status_code == 200

        captured_schemas: list[dict[str, Any] | None] = []

        async def mock_generate_json(**kwargs: Any) -> dict[str, Any]:
            captured_schemas.append(kwargs.get("response_schema"))
            return {
                "full_name": "Ewa Maj",
                "contact_info": {"email": "ewa.maj@example.com"},
                "sections": [
                    {"id": "summary", "type": "summary", "title": "O mnie", "content": "Bio"},
                ],
            }

        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            side_effect=mock_generate_json,
        ):
            res = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={"text": "Ewa Maj, ewa.maj@example.com, Python dev", "mode": "replace"},
            )
        assert res.status_code == 200
        body = res.json()
        assert body["default_sections"] == custom_defaults
        assert len(captured_schemas) == 1
        assert captured_schemas[0] == build_strict_llm_schema(CandidateFlatLLMOutput)
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_segmented_llm_failure_in_replace_mode_preserves_db_and_returns_502(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify all-fail and partial-fail in segmented replace mode return 502 without wiping DB."""
    segmented_cv = (
        "# Jan Kowalski\n"
        "Email: jan.kowalski@example.com\n\n"
        "## Doświadczenie zawodowe\n"
        "- DevOps Engineer w CloudScale (2023 - obecnie)\n\n"
        "## Umiejętności\n"
        "- Docker, Kubernetes, Python\n\n"
        "## Projekty\n"
        "- Platforma CI/CD\n"
    )
    try:
        await async_client.post("/api/v1/candidate/reset-default")
        before_profile = (await async_client.get("/api/v1/candidate")).json()

        # 1. All sections fail (even after retry) -> 502, DB untouched
        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            side_effect=RuntimeError("Ollama connection refused"),
        ) as mock_all_fail:
            res_all = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": segmented_cv,
                    "mode": "replace",
                    "llm_provider": "local",
                    "context_window": 16384,
                },
            )
            assert res_all.status_code == 502
            # 3 heavy sections * 2 attempts each = 6 calls
            assert mock_all_fail.call_count == 6

        after_all = (await async_client.get("/api/v1/candidate")).json()
        assert after_all["sections"] == before_profile["sections"]
        assert after_all["full_name"] == before_profile["full_name"]

        # 2. Partial failure (1 section fails after retry, others succeed) -> 502, DB untouched
        async def partial_fail(system_prompt: str, **kwargs: Any) -> dict[str, Any]:
            if "work experience" in system_prompt.lower():
                raise RuntimeError("Timeout on experience section")
            return {"items": []}

        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            side_effect=partial_fail,
        ):
            res_partial = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": segmented_cv,
                    "mode": "replace",
                    "llm_provider": "local",
                    "context_window": 16384,
                },
            )
            assert res_partial.status_code == 502

        after_partial = (await async_client.get("/api/v1/candidate")).json()
        assert after_partial["sections"] == before_profile["sections"]

        # 3. Transient single error recovers on retry -> 200 and passes section schema
        exp_attempts = 0
        captured_schemas: list[dict[str, Any] | None] = []

        async def retry_recovers(system_prompt: str, **kwargs: Any) -> dict[str, Any]:
            nonlocal exp_attempts
            captured_schemas.append(kwargs.get("response_schema"))
            if "work experience" in system_prompt.lower():
                exp_attempts += 1
                if exp_attempts == 1:
                    raise RuntimeError("Transient glitch")
                return {
                    "items": [
                        {
                            "position": "DevOps Engineer",
                            "company": "CloudScale",
                            "start_date": "2023",
                            "end_date": "present",
                            "highlights": ["Automatyzacja"],
                        }
                    ]
                }
            return {"items": []}

        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            side_effect=retry_recovers,
        ):
            res_ok = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": segmented_cv,
                    "mode": "replace",
                    "llm_provider": "local",
                    "context_window": 16384,
                },
            )
            assert res_ok.status_code == 200
            assert exp_attempts == 2
            assert build_strict_llm_schema(ExperienceSectionLLMOutput) in captured_schemas
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_ai_fill_merge_enriches_existing_items(async_client: httpx.AsyncClient) -> None:
    """Verify merge mode enriches empty scalar fields and appends unique highlights/tech."""
    try:
        await async_client.post("/api/v1/candidate/reset-default")
        # Seed a project with empty description & partial technologies
        await async_client.put(
            "/api/v1/candidate",
            json={
                "sections": [
                    {
                        "id": "projects",
                        "type": "projects",
                        "title": "Projekty",
                        "items": [
                            {
                                "name": "KandidFlow",
                                "role": "",
                                "url": "",
                                "description": "",
                                "technologies": ["Python", "FastAPI"],
                            }
                        ],
                    },
                    {
                        "id": "experience",
                        "type": "experience",
                        "title": "Doświadczenie zawodowe",
                        "items": [
                            {
                                "position": "DevOps Engineer",
                                "company": "CloudScale",
                                "location": "",
                                "start_date": "",
                                "end_date": "present",
                                "highlights": ["Wdrażanie K8s"],
                            }
                        ],
                    },
                ]
            },
        )

        merge_payload = {
            "full_name": None,
            "contact_info": {},
            "sections": [
                {
                    "id": "projects",
                    "type": "projects",
                    "items": [
                        {
                            "name": "KandidFlow",
                            "role": "Lead Developer",
                            "url": "https://github.com/org/kandidflow",
                            "description": "Platforma rekrutacyjna AI.",
                            "technologies": ["python", "Docker", "Typst"],
                        }
                    ],
                },
                {
                    "id": "experience",
                    "type": "experience",
                    "items": [
                        {
                            "position": "DevOps Engineer",
                            "company": "CloudScale",
                            "location": "Warszawa",
                            "start_date": "2023-04",
                            "end_date": "present",
                            "highlights": ["wdrażanie k8s", "Budowa CI/CD w GitHub Actions"],
                        }
                    ],
                },
            ],
        }

        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            return_value=merge_payload,
        ):
            res = await async_client.post(
                "/api/v1/candidate/ai-fill",
                json={
                    "text": "Aktualizacja projektu KandidFlow i roli w CloudScale",
                    "mode": "merge",
                },
            )
            assert res.status_code == 200
            sec_map = {s["id"]: s for s in res.json()["sections"]}

            proj = sec_map["projects"]["items"][0]
            assert proj["role"] == "Lead Developer"
            assert proj["url"] == "https://github.com/org/kandidflow"
            assert proj["description"] == "Platforma rekrutacyjna AI."
            assert proj["technologies"] == ["Python", "FastAPI", "Docker", "Typst"]

            exp = sec_map["experience"]["items"][0]
            assert exp["location"] == "Warszawa"
            assert exp["start_date"] == "2023-04"
            assert exp["highlights"] == ["Wdrażanie K8s", "Budowa CI/CD w GitHub Actions"]
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_ai_fill_file_endpoint_validation_and_success(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify POST /api/v1/candidate/ai-fill-file for .txt/.md, BOM, and error cases."""
    try:
        await async_client.post("/api/v1/candidate/reset-default")

        mock_llm_out = {
            "full_name": "Katarzyna Lis",
            "contact_info": {"email": "katarzyna.lis@example.com"},
            "sections": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Data Engineer z doświadczeniem w Spark i Airflow.",
                }
            ],
        }

        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            return_value=mock_llm_out,
        ):
            # 1. Valid .txt file
            res_txt = await async_client.post(
                "/api/v1/candidate/ai-fill-file",
                files={"file": ("cv.txt", b"Katarzyna Lis, Data Engineer", "text/plain")},
                data={"mode": "replace"},
            )
            assert res_txt.status_code == 200
            assert res_txt.json()["full_name"] == "Katarzyna Lis"

            # 2. Valid .md file with UTF-8 BOM
            bom_bytes = "\ufeffKatarzyna Lis - profil zawodowy Data Engineer".encode()
            res_md = await async_client.post(
                "/api/v1/candidate/ai-fill-file",
                files={"file": ("PROFIL.MD", bom_bytes, "text/markdown")},
                data={"mode": "merge", "context_window": "65536", "enable_thinking": "false"},
            )
            assert res_md.status_code == 200

        # 3. Valid .pdf file -> 200 via multimodal attachment & CandidateFlatLLMOutput schema
        pdf_mock_out = {
            "full_name": "Katarzyna Lis",
            "contact_info": {
                "email": "katarzyna.lis@example.com",
                "phone": "+48 555 444 333",
                "location": "Wrocław",
                "github": "",
                "linkedin": "",
                "portfolio": "",
            },
            "summary": "Data Engineer z CV w formacie PDF.",
            "skills": [{"category": "Data", "skills": ["Spark", "Airflow"]}],
            "experience": [],
            "projects": [],
            "education": [],
            "certificates": [],
            "languages": [{"name": "Angielski", "level": "C1"}],
            "trainings": [],
            "achievements": [],
            "interests": {"items": [], "content": ""},
            "clause": "",
        }
        with patch(
            "app.services.candidate_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            return_value=pdf_mock_out,
        ) as mock_pdf_gen:
            res_pdf = await async_client.post(
                "/api/v1/candidate/ai-fill-file",
                files={"file": ("cv.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "application/pdf")},
                data={"mode": "replace"},
            )
            assert res_pdf.status_code == 200
            assert res_pdf.json()["full_name"] == "Katarzyna Lis"
            assert mock_pdf_gen.call_count == 1
            call_kwargs = mock_pdf_gen.call_args.kwargs
            assert call_kwargs["response_schema"] == build_strict_llm_schema(CandidateFlatLLMOutput)
            assert len(call_kwargs["attachments"]) == 1
            assert call_kwargs["attachments"][0]["mime_type"] == "application/pdf"

        # 3b. Invalid / corrupted .pdf (missing %PDF- signature) -> 400
        res_bad_pdf = await async_client.post(
            "/api/v1/candidate/ai-fill-file",
            files={"file": ("fake.pdf", b"not a real pdf file", "application/pdf")},
        )
        assert res_bad_pdf.status_code == 400

        # 3c. Unsupported .docx extension -> 400
        res_docx = await async_client.post(
            "/api/v1/candidate/ai-fill-file",
            files={
                "file": (
                    "cv.docx",
                    b"PK\x03\x04sample",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        assert res_docx.status_code == 400

        # 4. Binary null-byte .txt -> 400
        res_null = await async_client.post(
            "/api/v1/candidate/ai-fill-file",
            files={"file": ("bad.txt", b"hello\x00world", "text/plain")},
        )
        assert res_null.status_code == 400

        # 5. Non-UTF-8 bytes -> 400
        res_bad_utf8 = await async_client.post(
            "/api/v1/candidate/ai-fill-file",
            files={"file": ("latin.txt", b"\xff\xfe\x80\x81\x82\x83", "text/plain")},
        )
        assert res_bad_utf8.status_code == 400

        # 6. Empty / too-short file -> 422
        res_short = await async_client.post(
            "/api/v1/candidate/ai-fill-file",
            files={"file": ("empty.txt", b"  abc ", "text/plain")},
        )
        assert res_short.status_code == 422

        # 7. Oversized (>1 MB) file -> 413
        oversized = b"a" * (1_048_576 + 10)
        res_big = await async_client.post(
            "/api/v1/candidate/ai-fill-file",
            files={"file": ("big.md", oversized, "text/markdown")},
        )
        assert res_big.status_code == 413
    finally:
        await async_client.post("/api/v1/candidate/reset-default")


@pytest.mark.asyncio
async def test_llm_client_enable_thinking_tri_state(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify tri-state enable_thinking (None, True, False) for local Ollama and cloud API."""
    client = LLMClient()
    monkeypatch.setenv("PYTEST_CURRENT_TEST", "")

    # Local Ollama path
    captured_local_think: list[bool] = []

    async def fake_post(url: str, json: dict[str, Any], timeout: float) -> MagicMock:
        captured_local_think.append(bool(json.get("think")))
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {"response": '{"ok": true}'}
        return resp

    mock_http = AsyncMock()
    mock_http.is_closed = False
    mock_http.post = fake_post
    monkeypatch.setattr(client, "_get_http_client", AsyncMock(return_value=mock_http))
    monkeypatch.setattr(
        client,
        "_resolve_runtime_config",
        AsyncMock(
            return_value={
                "auto_parse_mode": "auto_ollama_only",
                "ollama_base_url": "http://localhost:11434",
                "ollama_model": "qwen3:8b",
                "api_provider": "gemini",
                "api_model": "gemini-2.5-flash",
                "routing_mode": "local",
                "local_context_window": 32768,
                "local_enable_thinking": True,
                "cloud_context_window": 32768,
                "cloud_enable_thinking": True,
            }
        ),
    )

    await client.generate_json("sys", "usr", provider="local", enable_thinking=None)
    await client.generate_json("sys", "usr", provider="local", enable_thinking=False)
    await client.generate_json("sys", "usr", provider="local", enable_thinking=True)
    assert captured_local_think == [True, False, True]

    # Cloud Gemini path
    captured_cloud_kwargs: list[dict[str, Any]] = []

    async def fake_litellm_json(**kwargs: Any) -> dict[str, Any]:
        captured_cloud_kwargs.append(kwargs.get("extra_kwargs", {}))
        return {"ok": True}

    client.gemini_api_key = "AIzaSyTestFakeKeyLongEnough12345"
    monkeypatch.setattr(client, "_call_litellm_json", fake_litellm_json)
    monkeypatch.setattr(
        client,
        "_resolve_runtime_config",
        AsyncMock(
            return_value={
                "auto_parse_mode": "auto_api_only",
                "ollama_base_url": "",
                "ollama_model": "",
                "api_provider": "gemini",
                "api_model": "gemini-2.5-flash",
                "routing_mode": "cloud",
                "local_context_window": 32768,
                "local_enable_thinking": False,
                "cloud_context_window": 32768,
                "cloud_enable_thinking": True,
                "cloud_reasoning_effort": "medium",
                "cloud_thinking_budget": None,
            }
        ),
    )

    await client.generate_json("sys", "usr", provider="gemini", enable_thinking=None)
    await client.generate_json("sys", "usr", provider="gemini", enable_thinking=False)
    await client.generate_json("sys", "usr", provider="gemini", enable_thinking=True)

    assert "reasoning_effort" in captured_cloud_kwargs[0]
    assert "reasoning_effort" not in captured_cloud_kwargs[1]
    assert "reasoning_effort" in captured_cloud_kwargs[2]


@pytest.mark.asyncio
async def test_llm_client_omits_temperature_for_gemini_3_and_4_and_uses_60s_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify Gemini 3/4 omits temperature, Gemini 2.5/OpenAI keeps it, and cloud timeout is 60s."""
    import litellm

    client = LLMClient()
    monkeypatch.setenv("PYTEST_CURRENT_TEST", "")
    client.gemini_api_key = "AIzaSyTestFakeKeyLongEnough12345"
    client.openai_api_key = "sk-TestFakeOpenAIKeyLongEnough12345"

    captured_calls: list[dict[str, Any]] = []

    async def fake_acompletion(**kwargs: Any) -> MagicMock:
        captured_calls.append(kwargs)
        msg = MagicMock()
        msg.content = '{"ok": true}'
        choice = MagicMock()
        choice.message = msg
        resp = MagicMock()
        resp.choices = [choice]
        return resp

    monkeypatch.setattr(litellm, "acompletion", fake_acompletion)
    monkeypatch.setattr(
        client,
        "_resolve_runtime_config",
        AsyncMock(
            return_value={
                "auto_parse_mode": "auto_api_only",
                "ollama_base_url": "",
                "ollama_model": "",
                "api_provider": "gemini",
                "api_model": "gemini-4-hydrogen",
                "routing_mode": "cloud",
                "local_context_window": 32768,
                "local_enable_thinking": False,
                "cloud_context_window": 32768,
                "cloud_enable_thinking": False,
                "cloud_reasoning_effort": "medium",
                "cloud_thinking_budget": None,
            }
        ),
    )

    await client.generate_json("sys", "usr", provider="gemini", model="gemini-4-hydrogen")
    await client.generate_json("sys", "usr", provider="gemini", model="gemini-3-flash")
    await client.generate_json("sys", "usr", provider="gemini", model="gemini-2.5-flash")
    await client.generate_json("sys", "usr", provider="openai", model="gpt-4o")

    assert len(captured_calls) == 4
    # Gemini 4 & Gemini 3: temperature omitted, default non-thinking cloud timeout is 60.0
    assert "temperature" not in captured_calls[0]
    assert captured_calls[0]["timeout"] == 60.0
    assert "temperature" not in captured_calls[1]
    assert captured_calls[1]["timeout"] == 60.0
    # Gemini 2.5 & OpenAI: temperature passed
    assert captured_calls[2]["temperature"] == 0.2
    assert captured_calls[3]["temperature"] == 0.2
