#!/usr/bin/env python3
"""Antigravity Stop hook performing deterministic pre-stop safety checks.

Only triggers continuation on hard violations (staged `.env` secret files or
forbidden untyped patterns left in modified schema/type files). Respects
`continuationActive` and `terminationReason` so it never loops.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path


def load_schema_scanner():
    guard_path = Path(__file__).resolve().parent / "schema-type-guard.py"
    spec = importlib.util.spec_from_file_location("schema_type_guard", guard_path)
    if spec is None or spec.loader is None:
        return None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.scan_file


def run_git(args: list[str], cwd: str) -> str:
    try:
        res = subprocess.run(
            ["git", *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        return res.stdout if res.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        print(json.dumps({"decision": "allow"}))
        return 0

    if payload.get("continuationActive") or payload.get("terminationReason") != "NO_TOOL_CALL":
        print(json.dumps({"decision": "allow"}))
        return 0

    cwd = payload.get("cwd") or (payload.get("workspacePaths") or ["."])[0]
    root = Path(cwd).resolve()
    reasons: list[str] = []

    # 1. Check staged files for secret .env leaks
    staged = run_git(["diff", "--cached", "--name-only"], cwd=str(root)).splitlines()
    for rel in staged:
        base = os.path.basename(rel.strip())
        if base == ".env" or (
            base.startswith(".env.") and base not in {".env.example", ".env.sample", ".env.template"}
        ):
            reasons.append(f"Secret file '{rel}' is staged in git. Unstage it before finishing.")

    # 2. Check modified/untracked schema & TS type files for forbidden untyped patterns
    scan_file = load_schema_scanner()
    if scan_file is not None:
        status_lines = run_git(["status", "--porcelain"], cwd=str(root)).splitlines()
        for line in status_lines:
            if len(line) < 4:
                continue
            rel = line[3:].strip().split(" -> ")[-1]
            if rel.startswith(("backend/app/schemas/", "frontend/src/types/")):
                hits = scan_file(root / rel)
                if hits:
                    reasons.append(f"{rel}: {', '.join(hits[:5])}")

    if reasons:
        print(
            json.dumps(
                {
                    "decision": "continue",
                    "reason": (
                        "Stop gate detected rule violations that must be fixed before finishing:\n- "
                        + "\n- ".join(reasons)
                    ),
                }
            )
        )
        return 0

    print(json.dumps({"decision": "allow"}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
