# AGENTS.md — Mini Game Workspace Rules

Workspace root: `d:\My AI Project\Mini Game\`  
Active projects:
- `d:\My AI Project\Mini Game\Digimon Card Battle\` — *Digimon Digital Card Battle* (PS1 1:1 battle recreation)
- `d:\My AI Project\Mini Game\Bravely Default II - BnD Card Game\` — *B'n'D (Bind and Divide)* (1:1 tactical card game recreation)
- `d:\My AI Project\Mini Game\Final Fantasy VIII - Triple Triad\` — *Final Fantasy VIII - Triple Triad* (PS1 1:1 3×3 card game recreation)

---

## 🧠 Shared Obsidian Second Brain Integration

This workspace shares persistent cross-session memory with `D:\My AI Project\Game Guide\` inside the Obsidian vault:

- **Vault Path:** `D:\My AI Project\Agent_Second_Brain\`
- **Entry Point:** `00 - Home.md`
- **Mini Game MOCs & Tracker:**
  - `03 - Areas/Mini Game MOC.md`
  - `03 - Areas/Digimon Digital Card Battle (Mini Game) MOC.md`
  - `03 - Areas/Bravely Default II - BnD Card Game MOC.md`
  - `03 - Areas/Final Fantasy VIII - Triple Triad MOC.md`
  - `02 - Projects/Mini Game Roadmap & Backlog.md`
  - `99 - Meta/Bases/Second Brain Tracker.base`
- **Cross-Workspace Reference Codexes (from `Game Guide`):**
  - `03 - Areas/Digimon Digital Card Battle MOC.md`
  - `03 - Areas/Bravely Default II MOC.md`

### Session & Sync Protocol
1. **Orient Early:** On non-trivial tasks, consult `03 - Areas/Mini Game MOC.md` and the relevant project MOC + `02 - Projects/Mini Game Roadmap & Backlog.md` before inventing conventions.
2. **Sync Milestones:** When completing features, bugfixes, or architectural changes, append a concise entry to `01 - Daily Notes/YYYY-MM-DD.md` and update the relevant MOC / roadmap if status or architecture changed. Use existing vault YAML frontmatter (`created`, `up`, `game`, `status`, `area`, `tags` such as `domain/mini-game`).
3. **Final Report Footer:** Whenever Second Brain notes are consulted or updated, append a `🧠 Second Brain Sync` section to your final response listing the consulted/updated notes with clickable `file://` links.

---

## ⚙️ Windows PowerShell & Toolchain Conventions
- **Shell:** PowerShell on Windows — chain commands with `;` or `if ($LASTEXITCODE -eq 0) { ... }`, never `&&`.
- **Node Shims:** Prefer `npm.cmd` and `npx.cmd` in automated shell calls to avoid PowerShell `npm.ps1` execution policy blocks.
- **Standard Verification Gate (both repos use React 18 + TypeScript + Vite + Vitest):**
  - `npx.cmd tsc --noEmit`
  - `npx.cmd vitest run`
  - `npm.cmd run build`

---

## 🏗️ Engineering Invariants
- **Pure Engine Separation:** Keep deterministic rules, turn/phase transitions, and card effects in `src/engine/` with injectable RNG — never couple `src/engine/` to React DOM or `window`.
- **Information Hiding:** AI bots and visible UI views must consume visibility-filtered state (`getVisibleState` in Digimon — keeping `online` deck order and unrevealed `attackSelect`/`supportSelect` choices hidden while both 4-card hands stay open face-up per PS1 rules; `createAiPerceivedState` in BnD & Triple Triad — hiding unknown opponent/player hands when `Open` is inactive).
- **No Unverified Claims:** Report only file paths, symbols, and post-edit test/build outputs observed directly in the current session.
