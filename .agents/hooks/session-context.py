#!/usr/bin/env python3
"""Antigravity SessionStart hook injecting compact git and Docker status context."""

from __future__ import annotations

import json
import subprocess
import sys


def run_cmd(cmd: list[str], cwd: str, timeout: float = 2.0) -> str:
    try:
        res = subprocess.run(
            cmd,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return res.stdout.strip() if res.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        print("{}")
        return 0

    cwd = payload.get("cwd") or (payload.get("workspacePaths") or ["."])[0]
    branch = run_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd)
    dirty_lines = [
        line for line in run_cmd(["git", "status", "--porcelain"], cwd).splitlines() if line.strip()
    ]
    docker_ps = run_cmd(
        ["docker", "compose", "ps", "--format", "{{.Service}}={{.State}}"],
        cwd,
        timeout=2.0,
    )
    docker_summary = ", ".join(docker_ps.splitlines()) if docker_ps else "stopped/unavailable"

    parts: list[str] = []
    if branch:
        parts.append(f"git branch={branch} (dirty={len(dirty_lines)})")
    parts.append(f"docker=[{docker_summary}]")

    msg = f"[Session Context] {' | '.join(parts)}"
    print(json.dumps({"injectSteps": [{"systemMessage": {"systemMessage": msg}}]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
