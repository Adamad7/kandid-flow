---
name: git-commit
description: Create a structured, multi-line git commit and push to remote repository (main or user-specified branch) upon explicit user approval.
---

# Git Commit & Push Workflow Skill

Use this skill only when the user explicitly approves committing and pushing changes (e.g., via the `ask_question` modal, or typing *"wrzuć na gita"*, *"push to git"*, *"Zatwierdzam zmiany"*, *"Działa, możesz commitować"*, *"Wypchnij na repo"*).

> [!IMPORTANT]
> **Authorization Requirement:** Never commit or push autonomously during development. Only execute this workflow after explicit user approval. `.agents/hooks/docker-guard.py` enforces `force_ask` on `git push` during normal tasks and blocks staging `.env` files. When the user's message explicitly contains **"wrzuć na gita"** or **"push to git"**, the hook automatically allows non-force `git push`, `git fetch`, and `git pull` (including `BypassSandbox: true` for those git network commands).

---

## 1. Step-by-Step Procedure

### Step 1: Inspect Changes & Guard Against Leaks
1. Check repository status and diff summary:
   ```bash
   git status
   git diff --stat
   ```
2. Verify that NO secrets (`.env`), credentials, untracked temporary files, or unrelated working-tree changes are staged.
3. If temporary/scratch files exist, leave them unstaged, clean them, or add them to `.gitignore`.

### Step 2: Compose Structured Commit Message
Format the commit message following Conventional Commits with a concise, multi-line explanation in English:

* **Header (Line 1):** `<type>(<scope>): <summary>` (max 72 characters, imperative mood, lowercase).
  - Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`.
* **Blank Line (Line 2)**
* **Body (Lines 3+):** 2–5 bullet points explaining **what** was changed and **why**. Keep it concise yet informative (extend only for large multi-module features or extensive refactorings).

#### Example Commit Message
```text
feat(cv-editor): add multi-page SVG preview and debounced rendering

- Implement TypstCompiler service generating SVG vector arrays per page
- Add 400ms debounced live preview in split-view CV editor
- Add mobile tab switching between editor and live preview
- Cover Typst compilation with hermetic pytest unit tests
```

### Step 3: Stage and Commit
Stage **only** the tracked and newly added files belonging to the current conversation's task — explicitly by path:
```bash
git add <target_files_or_directories>
git commit -m "<header>" -m "<bulleted_body>"
```
> [!IMPORTANT]
> **Multi-Conversation Isolation:** Never run `git add -A`, `git add .`, or `git commit -a`. If `git status` shows modified or untracked files from another conversation or unrelated work, leave them **unstaged** and mention them in your final report to the user.

### Step 4: Remote Sync Check & Push
1. Determine the target branch:
   - Default: `main`
   - If the user explicitly requested another branch (e.g., *"Wypchnij na feature/xyz"*), switch to or create it:
     ```bash
     git checkout -b <branch_name>
     ```
2. Check remote sync state before pushing:
   ```bash
   git fetch origin
   git status -sb
   ```
   - If the local branch is behind `origin/<target_branch>` or diverged, **do not force-push**. Rebase cleanly (`git pull --rebase origin <target_branch>`) or stop and report any merge conflicts to the user.
3. Push to remote origin:
   ```bash
   git push origin <target_branch>
   ```

### Step 5: Report to User
Report the commit hash, target branch, any unrelated files intentionally left unstaged, and a brief confirmation to the user in Polish.
