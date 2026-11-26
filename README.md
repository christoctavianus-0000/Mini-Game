# Mini Game Arcade

**Live Hub:** [https://christoctavianus-0000.github.io/Mini-Game/](https://christoctavianus-0000.github.io/Mini-Game/)

Playable browser recreations of classic RPG card mini-games, anchored by the [Mini Game Arcade Hub](index.html) landing page:

- [Digimon Digital Card Battle](https://christoctavianus-0000.github.io/Digimon-Card-Battle/) (`Digimon Card Battle/`): 1:1 PS1 tactical card battler with all 301 cards, 138 canonical decks, Armor Digivolution, Deck Builder, Card Codex, and 3-tier AI.
- [Bravely Default II — B'n'D](https://christoctavianus-0000.github.io/BnD-Card-Game/) (`Bravely Default II - BnD Card Game/`): 105-card 5×5 tactical board game with 21 duelists (Ranks C–S), Keepsies rules, Sandbox Mode, and PWA/Android support.
- [Final Fantasy VIII — Triple Triad](https://christoctavianus-0000.github.io/FF8-Triple-Triad/) (`Final Fantasy VIII - Triple Triad/`): 110 canonical cards across 8 regions with Same, Same Wall, Plus, Combo, Elemental, Sudden Death, CC Group, and Queen of Cards.

## Landing Page Behavior (`index.html`)

- **Live / `file://` Safe Default:** Static card links point to each game's live GitHub Pages deployment so opening `index.html` directly or hosting the hub standalone works with zero broken links.
- **Smart Local Mode (`launcher.js`):** When served locally via `npm.cmd start`, `launcher.js` probes each game's built `dist/index.html` and reveals a `Local | Live` switcher in the section header so you can launch local production builds or switch back to the live deployments at any time.
- **Theme Sync (`themeToggle.js`):** Supports Dark and Light themes persisted in `localStorage` (`mini_game_theme` + `game_guide_theme`), cookies, and `window.name`.

## Local Commands

```powershell
# Start local Arcade Hub server (http://127.0.0.1:4173/)
npm.cmd start

# Run syntax checks and landing page tests
npm.cmd run check
```
