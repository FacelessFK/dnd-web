# Work Board

Manager: Claude (this repo's project manager session).
Executors: Claude implementation session(s) and Codex.
Direction: `docs/delivery/GAME_VISION_AND_ROADMAP.md`.

## Parallel Work Rules

- One owner per area at a time. Ownership prevents merge conflicts.
  - **Claude implementation session:** `apps/web/app/runtime/**` (board,
    renderer, HUD), `apps/web/lib/**` for rendering/camera/animation, visual
    assets.
  - **Codex:** `packages/rules`, `packages/protocol`, `packages/shared`,
    `packages/db`, `apps/server/**`, plus tests for those.
  - Cross-area change (for example protocol needed by the UI): the protocol
    owner lands the schema first, the UI owner consumes it. Never edit the
    other side's files in the same change.
- Each agent works on its own git branch/worktree: `claude/<slice>` and
  `codex/<slice>`. Nobody commits to `main` directly; the manager merges.
- A task card is done only when its acceptance list is met and validation is
  reported honestly.
- Update a card's status in this file in the same branch that finishes it.

## Task Cards

Status: `todo` | `doing` | `review` | `done`

### M0

| ID   | Task                                                                            | Owner | Status |
| ---- | ------------------------------------------------------------------------------- | ----- | ------ |
| M0-1 | Run `corepack pnpm install` and the full baseline gates; report exact pass/fail | Codex | todo   |
| M0-2 | `git config core.fileMode false` locally (volume causes mode-only diffs)        | user  | todo   |

### M1 (visual game board)

| ID   | Task                                                                                                                                   | Owner  | Status |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ |
| M1-1 | PixiJS board spike inside `/runtime`: terrain tiles, wall/water/fire look, sprite tokens, camera, behind a flag with DOM grid fallback | Claude | review |
| M1-2 | Movement/hit animations driven by existing events                                                                                      | Claude | review |
| M1-3 | Game-style HUD: board fullscreen, panels as drawers/overlays                                                                           | Claude | review |

### M2 prerequisites (server/protocol, can start now, no UI dependency)

| ID   | Task                                                                                                      | Owner | Status |
| ---- | --------------------------------------------------------------------------------------------------------- | ----- | ------ |
| M2-1 | `MapDocument` schema + validation + tests (protocol/shared), design note first                            | Codex | todo   |
| M4-1 | Deterministic seedable dice engine in `packages/rules` (d20, advantage/disadvantage, expressions) + tests | Codex | todo   |

### M1 implementation notes (branch `claude/m1-pixi-board-f2060c`)

- The board was already a Canvas 2D `TacticalMap` (not a DOM CSS grid). Pixi is
  now the default drawing layer inside it; `?renderer=canvas` (alias `dom`)
  keeps the Canvas 2D path and its keyboard-operable DOM grid. WebGL being
  unavailable, or a map over 12,000 cells, also falls back automatically.
- Art is generated procedurally at runtime (`apps/web/lib/board-textures.ts`):
  no binary assets, no third-party licence. `pixi.js` 8.23.0 is MIT licensed.
- Game view: the "Game view" button or `?view=game`. Opt-in because the smoke
  harness clicks cockpit buttons by position; making it the default needs the
  harness to open the drawer first.
- Animations only interpolate between two server read-model snapshots
  (`apps/web/lib/board-animation.ts`); the server stays authoritative.

## Codex Prompts

Paste one at a time. All must follow `AGENTS.md`.

### M0-1 baseline

```text
Context: DND-web, read AGENTS.md and docs/delivery/GAME_VISION_AND_ROADMAP.md.
Goal: establish a verified baseline. Do not change code.
Run, from repo root: corepack pnpm install, then every command in the
"Standard Validation" list of docs/codex-workflow.md.
Note: ~230 files show mode-only git diffs because of the volume; ignore them
and do not commit or stage them.
Report in Persian: for each command pass/fail, exact error text for failures,
and whether a Chrome binary was found for test:smoke. No fixes yet.
```

### M2-1 MapDocument

```text
Context: DND-web. Read AGENTS.md, docs/delivery/GAME_VISION_AND_ROADMAP.md,
docs/domain/DOMAIN_MODEL.md, and the existing scene/entity schemas in
packages/protocol and packages/shared.
Goal: add a MapDocument model: an authored, reusable map template (grid size,
tile layers with terrain types floor/wall/water/fire/lava/door/stairs,
objects, enemy/NPC/player spawn points, transitions). It is separate from the
live Scene/runtime overlay, like Character Library vs runtime copies.
Step 1: write a short design note in docs/domain/ describing how MapDocument
relates to existing Scene. Proceed to step 2 only if no breaking change to
existing scene commands is needed; otherwise stop and report.
Step 2: Zod schema + pure validation helpers + unit tests. No server routes,
no DB migration, no UI.
Non-goals: map builder UI, fog of war, rendering.
Validation: git diff --check, lint, typecheck, test for touched packages.
Report in Persian: summary, files, validation, risks.
```

### M4-1 dice

```text
Context: DND-web. Read AGENTS.md and packages/rules/src/index.ts.
Goal: add a deterministic, seedable dice engine in packages/rules: NdM
expressions with modifiers, d20 advantage/disadvantage, roll results that
record every die (for UI display later). The RNG is injected so the server
can seed it and tests are deterministic.
Non-goals: wiring into server commands, changing attack behavior, UI.
Add thorough unit tests. Validation: git diff --check, lint, typecheck,
tests for packages/rules.
Report in Persian: summary, files, validation, risks.
```
