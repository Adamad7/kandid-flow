#!/usr/bin/env python3
"""Antigravity PreToolUse hook enforcing KandidFlow's Docker-only and Git safety rules.

Reads the PreToolUse JSON payload from stdin and writes a decision JSON object
to stdout:
- Denies direct host execution of Python/Node/dev binaries (including subshell
  wrappers like `sh -c` / `bash -c` and `python -m ...`).
- Denies staging `.env` secret files via `git add`.
- Requires `force_ask` (ignores Always Allow cache) for `git push`.
- Requires `ask` for `BypassSandbox: true`.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import sys

FORBIDDEN_HOST_BINARIES = frozenset(
    {
        "pip",
        "pip3",
        "uv",
        "poetry",
        "npm",
        "npx",
        "yarn",
        "pnpm",
        "node",
        "tsx",
        "eslint",
        "prettier",
        "ruff",
        "tsc",
        "alembic",
        "pytest",
        "uvicorn",
        "vite",
        "vitest",
        "jest",
        "mypy",
        "typst",
        "playwright",
    }
)

SHELL_BINARIES = frozenset({"sh", "bash", "zsh", "dash", "ksh"})
ENV_ASSIGN_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=.*$")
CHAIN_DELIMITERS = {"&&", "||", ";", "|", "&"}

# Git global options that consume a following argument
GIT_VALUE_FLAGS = frozenset(
    {
        "-C",
        "-c",
        "--git-dir",
        "--work-tree",
        "--namespace",
        "--super-prefix",
        "--config-env",
    }
)


def split_command_segments(command_line: str) -> list[list[str]]:
    """Split a shell command line into token lists per chained command segment."""
    lexer = shlex.shlex(command_line, posix=True, punctuation_chars=";&|")
    lexer.whitespace_split = False
    lexer.commenters = "#"
    tokens = list(lexer)

    segments: list[list[str]] = []
    current: list[str] = []
    for token in tokens:
        if token in CHAIN_DELIMITERS or token == "\n":
            if current:
                segments.append(current)
                current = []
        else:
            current.append(token)
    if current:
        segments.append(current)
    return segments


def extract_executable(segment: list[str]) -> tuple[str, list[str]]:
    """Skip leading env assignments and wrapper commands to find the executable."""
    idx = 0
    while idx < len(segment) and ENV_ASSIGN_RE.match(segment[idx]):
        idx += 1
    if idx >= len(segment):
        return "", []

    exe = os.path.basename(segment[idx])
    rest = segment[idx + 1 :]

    if exe in {"env", "nohup"}:
        return extract_executable(rest)
    if exe == "nice":
        j = 0
        while j < len(rest) and rest[j].startswith("-"):
            if rest[j] == "-n" and j + 1 < len(rest):
                j += 2
            else:
                j += 1
        return extract_executable(rest[j:])
    if exe == "timeout" and len(rest) >= 2:
        j = 0
        while j < len(rest) and rest[j].startswith("-"):
            j += 1
        return extract_executable(rest[j + 1 :])

    return exe, rest


def extract_git_subcommand(rest: list[str]) -> tuple[str, list[str]]:
    """Return (subcommand, subcommand_args) for a `git` invocation."""
    i = 0
    while i < len(rest):
        tok = rest[i]
        if tok in GIT_VALUE_FLAGS:
            i += 2
            continue
        if tok.startswith("-"):
            i += 1
            continue
        return tok, rest[i + 1 :]
    return "", []


def is_secret_env_target(arg: str) -> bool:
    """Return True if arg targets a `.env` secret file (not `.env.example`/sample)."""
    if arg.startswith("-"):
        return False
    base = os.path.basename(arg.rstrip("/"))
    if base == ".env":
        return True
    if base.startswith(".env.") and base not in {".env.example", ".env.sample", ".env.template"}:
        return True
    return False


def inspect_command(command_line: str, depth: int = 0) -> tuple[str | None, str | None, bool]:
    """Return (forbidden_host_bin, secret_leak_reason, has_git_push)."""
    if depth > 4:
        return None, None, False
    try:
        segments = split_command_segments(command_line)
    except ValueError:
        return None, None, False

    has_git_push = False
    for segment in segments:
        exe, rest = extract_executable(segment)
        if not exe:
            continue

        # Commands executed via docker are explicitly allowed.
        if exe == "docker":
            continue

        # Recursively inspect `sh -c "..."` / `bash -c "..."` subshells
        if exe in SHELL_BINARIES:
            for i, tok in enumerate(rest):
                if tok in {"-c", "-lc", "-ec", "-xc"} and i + 1 < len(rest):
                    sub_forb, sub_sec, sub_push = inspect_command(rest[i + 1], depth + 1)
                    if sub_forb or sub_sec:
                        return sub_forb, sub_sec, has_git_push or sub_push
                    has_git_push = has_git_push or sub_push
                    break
            continue

        if exe in FORBIDDEN_HOST_BINARIES:
            return exe, None, has_git_push

        # Catch `python -m pytest|pip|alembic|ruff|uvicorn|mypy` on host
        if exe in {"python", "python3"} and len(rest) >= 2 and rest[0] == "-m":
            mod = rest[1].split(".")[0]
            if mod in FORBIDDEN_HOST_BINARIES:
                return f"{exe} -m {mod}", None, has_git_push

        if exe == "git":
            subcmd, subargs = extract_git_subcommand(rest)
            if subcmd == "push":
                has_git_push = True
            elif subcmd == "add":
                for arg in subargs:
                    if is_secret_env_target(arg):
                        return None, f"Refusing to stage secret file '{arg}' via git add.", has_git_push

    return None, None, has_git_push


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        print(json.dumps({"decision": "allow"}))
        return 0

    args = payload.get("toolCall", {}).get("args", {})
    command_line = args.get("CommandLine", "")
    bypass_sandbox = bool(args.get("BypassSandbox", False))

    forbidden, secret_leak, has_git_push = inspect_command(command_line)
    if forbidden:
        print(
            json.dumps(
                {
                    "decision": "deny",
                    "reason": (
                        f"Blocked by Docker-only guardrail (.agents/hooks.json): "
                        f"'{forbidden}' must not run directly on the host. "
                        f"Run it inside Docker via 'docker compose exec <backend|frontend> ...' "
                        f"or 'docker compose run --rm <service> ...'."
                    ),
                }
            )
        )
        return 0

    if secret_leak:
        print(json.dumps({"decision": "deny", "reason": secret_leak}))
        return 0

    if has_git_push:
        print(
            json.dumps(
                {
                    "decision": "force_ask",
                    "reason": "git push always requires explicit user confirmation.",
                }
            )
        )
        return 0

    if bypass_sandbox:
        print(
            json.dumps(
                {
                    "decision": "ask",
                    "reason": "Requires confirmation for unsandboxed execution.",
                }
            )
        )
        return 0

    print(json.dumps({"decision": "allow"}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
