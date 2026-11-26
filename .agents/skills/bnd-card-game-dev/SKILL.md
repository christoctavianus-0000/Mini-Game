---
name: bnd-card-game-dev
description: Architecture, 5x5 tactical rules invariants, privacy-safe AI, Keepsies save safety, mobile/PWA & Capacitor Android workflow, and verification guide for Bravely Default II - BnD Card Game (d:\My AI Project\Mini Game\Bravely Default II - BnD Card Game). Use when modifying board/card mechanics, AI search, save/profile storage, responsive mobile/touch UI, or building and deploying web/Android releases.
---

# Bravely Default II - BnD Card Game Developer Skill

Project root: `d:\My AI Project\Mini Game\Bravely Default II - BnD Card Game\`

## Codebase Map
- `src/data/cards/` — `monsters.ts`, `specialCards.ts`, `cardImages.ts`, `index.ts` (105-card catalog `001`–`105`, exporting shared `MONSTER_TRIBES`).
- `src/data/opponents.ts` — 21 canonical duelists across Ranks `C`–`S`, regional rules (*No Keepsies*, *Wipeout*, *First Past the Post*, *Wraparound*), and dedicated Going-First/Going-Second decks for Rank A/S.
- `src/engine/` — Pure immutable 5×5 tactical engine (`engine.ts`, `rules.ts`, `ai.ts`) + `src/types/bnd.ts`.
- `src/state/profileStore.ts` — `localStorage` save persistence, Keepsies forfeiture/protection, deck repair, Point Shop, and Sandbox toggle.
- `src/audio/soundEngine.ts` — Procedural Web Audio API SFX synthesizer + background suspend/resume.
- `src/hooks/` — `useViewportMode.ts` (Desktop, Mobile Portrait, Mobile Landscape breakpoint/orientation state) and `useCardDrag.ts` (GPU-composited drag controller).
- `src/components/` — `MatchScreen.tsx`, `MobileSheet.tsx`, `CardView.tsx`, `DeckBuilder.tsx`, `CardBinder.tsx`, `OpponentSelect.tsx`.
- `src/native/` — Capacitor Android lifecycle (`lifecycle.ts`) and priority hardware Back button stack (`backButton.ts`).
- `public/manifest.webmanifest` & `public/icons/` — Standalone PWA manifest (`./` relative paths) and app icons (`icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`).
- `capacitor.config.ts` & `android/` — Capacitor 8 portrait-locked Android shell (`com.christoctavianus.bnd`) with bundled `@fontsource/cinzel` & `@fontsource/inter`.
- `.github/workflows/deploy.yml` & `.github/workflows/android.yml` — GitHub Pages deploy & Android debug APK CI workflows.

## Critical Engine, Save & UI Invariants
1. **Pure DOM-Free Engine:** Keep deterministic board rules, turn/phase transitions, and card effects in `src/engine/` with injectable RNG — never reference `window`, DOM, or React inside `src/engine/`.
2. **Poison Turn Delay & Accurate Logging:** Pass `freshlyPoisonedKeys` from `playCard` into `applyPoisonToCell` and `resolveEndOfTurn` so `#077` Ranger and `#078` Spiritmaster poison never decrements on the same turn it is applied, and use typed outcomes from `applyPoisonToCell` (`'poisoned' | 'fortified' | 'shield_broken' | 'blocked'`) so `#079` Lady Emma logs accurate board results.
3. **AI Information Hiding:** Route Rank A/S minimax lookahead through `createAiPerceivedState` (`src/engine/ai.ts`) to mask hidden enemy medals, replace private enemy hand identities with neutral `PUBLIC_PROBE_CARDS` (preserving exact hand length), and strip `initialDecks`.
4. **Keepsies Minimum-Deck & Save Safety:** Enforce `getTotalOwnedCardCount` / `canForfeitCardOnKeepsies` in `src/state/profileStore.ts` so the player's last 6 owned cards cannot be lost to Keepsies, keep `repairDeckCards` tracking live per-deck copy counts without phantom duplicates, and keep `loadProfile()` schema sanitization intact.
5. **GPU-Composited Drag & Touch Gestures:** Keep drag pointer tracking inside `useCardDrag` (`translate3d` directly on `ghostRef.current`, `useLayoutEffect` initial placement, multi-touch active-pointer lock, cell-change-only hover updates, and `wasJustDragged()` click guard) and keep `MobileSheet` swipe-to-dismiss (`dx`/`dy`/velocity + upward rubber-banding) free of per-frame React state updates.
6. **Mobile, CSS & Accessibility Craft:** Keep `<meta name="viewport">` zoom-accessible (`interactive-widget=resizes-content`, no `user-scalable=no` or `maximum-scale=1.0`), gate `:hover` styles behind `@media (hover: hover) and (pointer: fine)`, avoid `transition: all` (list explicit properties), use `font-variant-numeric: tabular-nums` on dynamic counters, provide `role="dialog" aria-modal="true"` + `Escape` dismissal on modals/sheets, keep `>= 16px` mobile form inputs under `@media (pointer: coarse)`, and honor `@media (prefers-reduced-motion: reduce)`.

## Verification & Release Workflow (Windows PowerShell)
Run after any code, engine, UI, data, or config change:
```powershell
cd "d:\My AI Project\Mini Game\Bravely Default II - BnD Card Game"
npx.cmd tsc --noEmit; if ($LASTEXITCODE -eq 0) { npx.cmd vitest run }; if ($LASTEXITCODE -eq 0) { npm.cmd run build }; if ($LASTEXITCODE -eq 0) { npx.cmd cap sync android }
```
- **Regression Suites:** `src/engine/__tests__/engine.test.ts`, `src/engine/__tests__/opponents_ai.test.ts`, `src/state/__tests__/profileStore.test.ts`, `src/hooks/__tests__/useViewportMode.test.ts`, `src/data/cards/__tests__/{monsters,catalog}.test.ts`.
- **CI Releases:** Pushing `main` triggers `.github/workflows/deploy.yml` (GitHub Pages) and `.github/workflows/android.yml` (Android debug APK).
