#!/usr/bin/env python3
"""Static, fixture, syntax & contract validator for KandidFlow Chrome Extension extractors.

Uses Python standard library only (zero host dev dependencies required).
Checks:
1. extension/manifest.json validity and existence of all declared scripts.
2. Every extractor in extension/src/extractors/ (except fallback.js) is registered
   in both manifest.json and extension/src/content.js.
3. Zero network calls (fetch, XMLHttpRequest, WebSocket, sendBeacon) in content
   scripts and extractors (MV3 CORS & security separation rule).
4. HTML regression fixtures in extension/example_offers/: verifies non-empty
   content, <title>, and valid JSON-LD (<script type="application/ld+json">) blocks.
5. Optional `--js-syntax`: runs `node --check` on all extension JS files inside
   the `frontend` Docker container.
6. Optional `--validate-payload <path.json>`: validates a JSON payload against
   `ExtractedJobPayload` inside the `backend` Docker container.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

FORBIDDEN_NETWORK_PATTERNS = [
    (re.compile(r"\bfetch\s*\("), "fetch()"),
    (re.compile(r"\bXMLHttpRequest\b"), "XMLHttpRequest"),
    (re.compile(r"\bnew\s+WebSocket\b"), "WebSocket"),
    (re.compile(r"\bnavigator\.sendBeacon\s*\("), "navigator.sendBeacon()"),
]

JS_COMMENT_RE = re.compile(r"//[^\n]*|/\*[\s\S]*?\*/")


class FixtureInspector(HTMLParser):
    """Lightweight stdlib HTML inspector for regression snapshot health."""

    def __init__(self) -> None:
        super().__init__()
        self._in_title = False
        self._in_ld_json = False
        self._ld_buf: list[str] = []
        self.title_parts: list[str] = []
        self.ld_json_blocks: list[str] = []
        self.has_main_or_article = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        if tag_l == "title":
            self._in_title = True
        elif tag_l in {"main", "article"}:
            self.has_main_or_article = True
        elif tag_l == "script":
            attr_map = {k.lower(): (v or "").lower() for k, v in attrs}
            if "ld+json" in attr_map.get("type", ""):
                self._in_ld_json = True
                self._ld_buf = []

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l == "title":
            self._in_title = False
        elif tag_l == "script" and self._in_ld_json:
            self._in_ld_json = False
            self.ld_json_blocks.append("".join(self._ld_buf).strip())

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)
        elif self._in_ld_json:
            self._ld_buf.append(data)


def find_repo_root() -> Path:
    here = Path(__file__).resolve()
    for parent in [here, *here.parents]:
        if (parent / "extension" / "manifest.json").is_file():
            return parent
    raise FileNotFoundError("Could not locate repository root containing extension/manifest.json")


def check_network_calls(js_path: Path) -> list[str]:
    text = js_path.read_text(encoding="utf-8")
    stripped = JS_COMMENT_RE.sub("", text)
    hits: list[str] = []
    for pattern, label in FORBIDDEN_NETWORK_PATTERNS:
        if pattern.search(stripped):
            hits.append(label)
    return hits


def inspect_html_fixture(html_path: Path) -> tuple[bool, int, bool, list[str]]:
    """Return (has_title, valid_ld_json_count, has_job_posting_ld, issues)."""
    issues: list[str] = []
    try:
        raw = html_path.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        return False, 0, False, [f"Unreadable fixture {html_path.name}: {exc}"]

    if len(raw.strip()) < 200:
        issues.append(f"Fixture {html_path.name} looks truncated (< 200 chars)")

    inspector = FixtureInspector()
    inspector.feed(raw)
    has_title = bool("".join(inspector.title_parts).strip())
    if not has_title:
        issues.append(f"Fixture {html_path.name} is missing a non-empty <title>")

    valid_ld = 0
    has_job_posting = False
    for idx, block in enumerate(inspector.ld_json_blocks, start=1):
        if not block:
            continue
        try:
            parsed = json.loads(block)
            valid_ld += 1
            serialized = json.dumps(parsed)
            if "JobPosting" in serialized:
                has_job_posting = True
        except json.JSONDecodeError as exc:
            issues.append(f"Fixture {html_path.name} has invalid JSON-LD block #{idx}: {exc}")

    return has_title, valid_ld, has_job_posting, issues


def run_docker_js_syntax(root: Path, js_files: list[Path]) -> list[str]:
    """Run `node --check` on JS files inside the `frontend` Docker container."""
    errors: list[str] = []
    for js_file in js_files:
        try:
            res = subprocess.run(
                ["docker", "compose", "exec", "-T", "frontend", "node", "--check", "-"],
                cwd=str(root),
                input=js_file.read_text(encoding="utf-8"),
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if res.returncode != 0:
                rel = js_file.relative_to(root)
                errors.append(f"JS syntax error in {rel}: {(res.stderr or res.stdout).strip()}")
        except (OSError, subprocess.SubprocessError) as exc:
            errors.append(f"Could not run Docker node --check for {js_file.name}: {exc}")
            break
    return errors


def validate_payload_in_docker(root: Path, payload_path: Path) -> int:
    """Validate an extracted JSON payload against Pydantic ExtractedJobPayload in Docker."""
    if not payload_path.is_file():
        print(f"FAIL: payload file not found: {payload_path}")
        return 1
    cmd = [
        "docker",
        "compose",
        "exec",
        "-T",
        "backend",
        "python",
        "-c",
        (
            "import json, sys; "
            "from app.schemas.inbox import ExtractedJobPayload; "
            "ExtractedJobPayload.model_validate(json.load(sys.stdin)); "
            "print('OK: ExtractedJobPayload valid')"
        ),
    ]
    res = subprocess.run(
        cmd,
        cwd=str(root),
        input=payload_path.read_text(encoding="utf-8"),
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    if res.stdout:
        print(res.stdout.strip())
    if res.returncode != 0:
        if res.stderr:
            print(res.stderr.strip(), file=sys.stderr)
        return res.returncode
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate KandidFlow extension extractors & fixtures.")
    parser.add_argument(
        "--js-syntax",
        action="store_true",
        help="Verify JS syntax of all extension scripts via `node --check` in the frontend Docker container.",
    )
    parser.add_argument(
        "--validate-payload",
        type=Path,
        default=None,
        help="Validate a sample extracted JSON payload against Pydantic ExtractedJobPayload in Docker.",
    )
    args = parser.parse_args()

    root = find_repo_root()

    if args.validate_payload is not None:
        return validate_payload_in_docker(root, args.validate_payload)

    ext_dir = root / "extension"
    manifest_path = ext_dir / "manifest.json"
    content_js_path = ext_dir / "src" / "content.js"
    extractors_dir = ext_dir / "src" / "extractors"
    fixtures_dir = ext_dir / "example_offers"

    errors: list[str] = []
    warnings: list[str] = []

    # 1. Validate manifest.json
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"FAIL: extension/manifest.json is invalid JSON: {exc}")
        return 1

    manifest_js: set[str] = set()
    for cs in manifest.get("content_scripts", []):
        for rel_js in cs.get("js", []):
            manifest_js.add(rel_js)
            if not (ext_dir / rel_js).is_file():
                errors.append(f"manifest.json references missing script: extension/{rel_js}")

    # 2. Check extractors registration & MV3 network isolation
    content_js_text = content_js_path.read_text(encoding="utf-8") if content_js_path.is_file() else ""
    extractor_files = sorted(extractors_dir.glob("*.js"))
    if not extractor_files:
        errors.append("No extractor JS files found in extension/src/extractors/")

    portals: list[str] = []
    for js_file in [content_js_path, *extractor_files]:
        if not js_file.is_file():
            continue
        net_hits = check_network_calls(js_file)
        if net_hits:
            rel = js_file.relative_to(root)
            errors.append(f"Forbidden network API(s) in {rel}: {', '.join(net_hits)}")

    for ext_file in extractor_files:
        rel_in_ext = ext_file.relative_to(ext_dir).as_posix()
        portal = ext_file.stem
        if rel_in_ext not in manifest_js:
            errors.append(f"Extractor {rel_in_ext} is not listed in extension/manifest.json content_scripts")
        if portal != "fallback":
            portals.append(portal)
            if f'"{portal}"' not in content_js_text and f"'{portal}'" not in content_js_text:
                errors.append(f"Portal '{portal}' is not detected/registered in extension/src/content.js")

    # 3. Inspect regression fixtures (structural + JSON-LD health)
    fixtures = sorted(fixtures_dir.glob("*.html")) if fixtures_dir.is_dir() else []
    fixture_map: dict[str, list[str]] = {p: [] for p in portals}
    ld_summary: dict[str, int] = {}
    for fx in fixtures:
        prefix = fx.name.split("_", 1)[0].lower()
        fixture_map.setdefault(prefix, []).append(fx.name)
        _, _, has_jp, fx_issues = inspect_html_fixture(fx)
        if has_jp:
            ld_summary[prefix] = ld_summary.get(prefix, 0) + 1
        warnings.extend(fx_issues)

    for portal in portals:
        if not fixture_map.get(portal):
            warnings.append(f"No HTML regression fixture in extension/example_offers/ for portal '{portal}'")

    # 4. Optional Docker JS syntax check
    if args.js_syntax:
        all_js = sorted(ext_dir.rglob("*.js"))
        errors.extend(run_docker_js_syntax(root, all_js))

    # Report
    print(f"Checked {len(extractor_files)} extractor(s): {', '.join(f.name for f in extractor_files)}")
    print(f"Found {len(fixtures)} HTML fixture(s) in extension/example_offers/:")
    for portal, files in sorted(fixture_map.items()):
        jp_count = ld_summary.get(portal, 0)
        print(f"  - {portal}: {len(files)} fixture(s) ({jp_count} with JobPosting JSON-LD)")

    if warnings:
        print("\nWarnings:")
        for w in warnings:
            print(f"  WARN: {w}")

    if errors:
        print("\nErrors:")
        for e in errors:
            print(f"  FAIL: {e}")
        return 1

    print("\nOK: All extractor registration, fixture health, and MV3 isolation checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
