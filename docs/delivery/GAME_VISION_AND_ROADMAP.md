# Game Vision And Roadmap

Status: authoritative direction as of 2026-12-15. It supersedes the narrower
"polish Training Room Skirmish" milestone in `NEXT_MILESTONE.md`,
`CODEX_FACTORY_PROGRESS.md`, and the scope guardrails in older docs where they
conflict. The human owner explicitly changed the scope.

## The Product

A browser-based, multiplayer **Dungeons & Dragons video game** with the look
and feel of Hades / Diablo (top-down or isometric, art-driven, animated), not a
management dashboard. The Game Master controls the whole world; players play
characters inside it. We are building a next-generation Virtual Tabletop.

Every technical artifact (DB, API, tests, skills, MCPs, docs) exists only to
serve this game. If a task does not move the playable game forward, it is not
the priority.

## Pillars

1. **Feels like a game.** The board is the screen. Terrain, walls, water, fire,
   lighting, tokens that move and animate, combat effects, a fantasy HUD.
   Panels are overlays/drawers around the board, not the main surface.
2. **GM has total control.** Story, NPCs/enemies, encounters, hide/reveal,
   map edits mid-session, events, player state, rulings.
   Players only receive what the GM allows (filtered server-side).
3. **Map Builder.** Paint terrain, walls, doors, stairs, obstacles, water,
   fire, lava; place objects, enemies, NPCs; design rooms and dungeons; save,
   re-edit, and use the map in a live session. A playable-environment tool,
   not a drawing toy.
4. **Real D&D.** Character creation (race, class, abilities, skills, spells,
   equipment), dice, initiative, turn-based combat, HP/damage, conditions,
   movement rules. Server is the final authority.
5. **Simple UX.** A GM runs a fight without leaving the board. A player can
   build a character, join, see status, move, fight, use abilities and items
   without confusion.
6. **Live multiplayer.** Many people in one session, synced, respecting roles
   and secret information.

## Honest Baseline (2026-12-15)

Strong:

- Authoritative Node server, Zod protocol, Drizzle/Postgres, idempotency,
  outbox, SSE, auth MVP, Character Library + builder + PDF, i18n EN/FA RTL.
- Narrow combat loop: scenes, entities, placement, movement, encounters,
  turns, melee attack, DM overrides.

Weak against the vision:

- `/runtime` is one 8.3k-line component (`runtime-cockpit.tsx`) rendering the
  board as a DOM CSS grid of buttons. No canvas/sprites/animation/lighting.
- No terrain art, no map builder, no saved maps, no real dice/attack rolls
  (fixed hit damage), no spells, no equipment, no hidden-info filtering.
- Recent effort went to process (skills, guards, checklists) instead of the
  game. Stop that.
- ADR 0003 deferred isometric/heavier visuals; AGENTS.md forbade fog of war and
  spells. Those guardrails are lifted in stages below.

## Scope Changes (replaces old guardrails)

Now in scope, staged: tile/terrain rendering, canvas renderer, animations,
Map Builder, GM hide/reveal with server-side visibility filtering, real dice,
attack/damage rolls, conditions with mechanical effects, a data-driven spell
and equipment subset.

Still out of scope unless re-approved: autonomous monster AI (GM drives
monsters), production auth/deployment hardening, replay/cursor/exactly-once
realtime claims, marketplace/asset store.

Still non-negotiable: server owns truth; DM-only commands role-gated
server-side; Character Library stays separate from runtime overlays;
EN/FA i18n and RTL/LTR; honest claims about limitations.

## Technical Direction

- **Renderer:** PixiJS (WebGL/2D canvas) inside the Next.js client, loaded
  dynamically (`ssr: false`). 2D top-down with depth cues first; isometric
  projection can be added at the render layer later without touching protocol.
  The existing DOM grid stays as an accessible fallback and keeps the smoke
  test alive until the canvas path has equal coverage.
- **Art:** start with a consistent permissively licensed tileset/sprite pack
  (record license in `docs/` before committing assets), generated/procedural
  effects for fire/water/lighting. Replace later with custom art.
- **Maps:** a `MapDocument` (authored template: tile layers, terrain types,
  objects, spawn points, transitions) is separate from a live Scene/runtime
  overlay, same way Character Library is separate from runtime copies.
- **Rules:** deterministic, seedable dice and rule helpers in `packages/rules`;
  the server rolls, clients only display.
- **Visibility:** the server builds per-role read models; hidden entities and
  GM-only data never reach player payloads.
- **Frontend structure:** break `runtime-cockpit.tsx` into a board layer and
  HUD overlays as part of M1; do not do a standalone refactor.

## Milestones

Each milestone ends with something a human can see and play.

- **M0 - Unblock (days):** clean install, green baseline gates, scope docs
  updated, work board live. File-mode noise (230 files show mode-only diffs)
  neutralized locally with `git config core.fileMode false`.
- **M1 - It looks like a game:** PixiJS board with terrain tiles, wall/water/
  fire visuals, sprite tokens, smooth movement and hit animations, camera,
  game-style HUD with panels as overlays. Playable on the existing runtime
  commands. Training Room Skirmish is the demo.
- **M2 - Map Builder v1:** paint terrain/walls/doors/stairs/objects, place
  enemies/NPCs/spawns, save/load/edit maps (server-stored `MapDocument`),
  start a session from a saved map.
- **M3 - GM powers:** hide/reveal entities and tiles, secret info filtered
  server-side, GM NPC control, mid-session map edits, simple event triggers.
- **M4 - Real D&D rules:** visible dice rolls, initiative rolls, d20 attack vs
  AC, damage dice, conditions with effects, spell and equipment subset wired
  to the Character Library.
- **M5 - Polish and launch:** VFX/audio, lighting, onboarding for GM and
  players, performance, deployment posture.

## Definition Of Done For A Slice

- A person can see/feel the change in the running game.
- Relevant gates from `docs/codex-workflow.md` pass or blockers are reported
  exactly.
- i18n EN/FA and RTL checked for any new UI text.
- Docs updated only where truth changed (`CURRENT_STATE.md`, this file).
