#!/usr/bin/env python3
"""Antigravity PostToolUse hook enforcing strict typing in schemas and TS types.

- For `backend/app/schemas/*.py`: uses Python's `ast` to inspect class-level
  annotated fields (`AnnAssign` directly inside `ClassDef`) for forbidden raw
  `dict`, `dict[str, Any]`, or `Any` types, avoiding false positives in helper
  functions or `@model_validator(mode="before")` signatures.
- For `frontend/src/types/*.ts(x)`: scans for forbidden `: any`, `as any`,
  `<any>`, and `Record<string, unknown|any>`.

Leaves normal edits untouched (`{}`) when clean; emits an inline warning via
`overwriteResult` only when violations are found.
"""

from __future__ import annotations

import ast
import json
import re
import sys
from pathlib import Path

TS_FORBIDDEN_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r":\s*any\b"), "': any'"),
    (re.compile(r"\bas\s+any\b"), "'as any'"),
    (re.compile(r"<\s*any\s*>"), "'<any>'"),
    (re.compile(r"\bRecord\s*<\s*string\s*,\s*(?:unknown|any)\s*>"), "Record<string, unknown|any>"),
]

TS_BLOCK_COMMENT_RE = re.compile(r"/\*[\s\S]*?\*/")


def _check_py_annotation(node: ast.AST) -> str | None:
    """Return a violation label if a Pydantic field annotation uses raw dict or Any."""
    if isinstance(node, ast.Name):
        if node.id == "Any":
            return "Any"
        if node.id in {"dict", "Dict"}:
            return f"raw '{node.id}'"
    elif isinstance(node, ast.Subscript):
        base = node.value
        if isinstance(base, ast.Name) and base.id in {"dict", "Dict"}:
            # Flag dict[str, Any] or any dict containing Any
            for child in ast.walk(node.slice):
                if isinstance(child, ast.Name) and child.id == "Any":
                    return f"{base.id}[..., Any]"
        # Recurse into container types like list[dict[str, Any]], Optional[dict], etc.
        for child in ast.iter_child_nodes(node.slice):
            hit = _check_py_annotation(child)
            if hit:
                return hit
        if isinstance(node.slice, (ast.Name, ast.Subscript, ast.BinOp)):
            hit = _check_py_annotation(node.slice)
            if hit:
                return hit
    elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return _check_py_annotation(node.left) or _check_py_annotation(node.right)
    elif isinstance(node, ast.Constant) and isinstance(node.value, str):
        # Handle stringified forward-ref annotations
        try:
            parsed = ast.parse(node.value, mode="eval").body
            return _check_py_annotation(parsed)
        except SyntaxError:
            return None
    return None


def scan_python_schema(text: str) -> list[str]:
    """Inspect class-level field annotations in a Pydantic schema module."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return []

    findings: list[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.ClassDef):
            continue
        for stmt in node.body:
            if isinstance(stmt, ast.AnnAssign) and stmt.annotation is not None:
                hit = _check_py_annotation(stmt.annotation)
                if hit:
                    field_name = stmt.target.id if isinstance(stmt.target, ast.Name) else "<field>"
                    findings.append(f"L{stmt.lineno}: {node.name}.{field_name} uses forbidden {hit}")
    return findings


def scan_file(path: Path) -> list[str]:
    """Return human-readable violation strings for a schema or TS type file."""
    norm = path.as_posix()
    is_py_schema = "/backend/app/schemas/" in norm and norm.endswith(".py")
    is_ts_type = "/frontend/src/types/" in norm and (norm.endswith(".ts") or norm.endswith(".tsx"))
    if not (is_py_schema or is_ts_type) or not path.is_file():
        return []

    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return []

    if is_py_schema:
        return scan_python_schema(text)

    findings: list[str] = []
    cleaned = TS_BLOCK_COMMENT_RE.sub(lambda m: "\n" * m.group(0).count("\n"), text)
    for lineno, raw_line in enumerate(cleaned.splitlines(), start=1):
        code_line = raw_line.split("//", 1)[0]
        for pattern, label in TS_FORBIDDEN_PATTERNS:
            if pattern.search(code_line):
                findings.append(f"L{lineno}: forbidden {label}")
    return findings


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        print("{}")
        return 0

    args = payload.get("toolCall", {}).get("args", {})
    raw_path = args.get("Path", "")
    if not raw_path:
        print("{}")
        return 0

    target = Path(raw_path)
    findings = scan_file(target)
    if not findings:
        print("{}")
        return 0

    summary = "\n".join(f"  - {item}" for item in findings[:10])
    msg = (
        f"Edit applied to {target.name}, BUT [schema-type-guard] detected forbidden untyped patterns:\n"
        f"{summary}\n"
        "Replace these with explicit nested Pydantic v2 BaseModel classes or strict 1:1 TypeScript interfaces."
    )
    print(json.dumps({"overwriteResult": msg}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
