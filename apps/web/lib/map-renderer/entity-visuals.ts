/**
 * Pure decisions about how conditions and scene entities *look* on the map.
 *
 * Presentation only. Nothing here decides whether a condition applies or
 * whether a door is passable - the server does. A door is drawn shut exactly
 * when the server says it blocks vision, and a condition is drawn exactly
 * when its tag is on the live overlay.
 */
import { hashCell } from '../tactical-map-render';
import type { MapDecor } from '../tactical-map-render';
import { easeOutCubic } from './token-motion';

// --- Conditions -----------------------------------------------------------

/** Pip colours per canonical condition; anything else is a neutral pip. */
const CONDITION_COLORS: Record<string, number> = {
  blinded: 0x3a3a46,
  charmed: 0xff7ab8,
  deafened: 0x9aa3ad,
  exhaustion: 0xb08a5a,
  frightened: 0xa66bff,
  grappled: 0xd99a3c,
  incapacitated: 0x8c8c8c,
  invisible: 0x9fe8ff,
  paralyzed: 0xf2e05a,
  petrified: 0xa8a196,
  poisoned: 0x6fdc5a,
  prone: 0xc07a4a,
  restrained: 0xd96b3c,
  stunned: 0xffe27a,
  unconscious: 0x5a6a8c,
};
const OTHER_CONDITION_COLOR = 0xd8cfc2;

/** Conditions that leave a creature unable to act: drawn drained of colour. */
const INCAPACITATING = new Set([
  'incapacitated',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
]);

/** Conditions loud enough to colour the air around the token. */
const AURA_PRIORITY = ['poisoned', 'frightened', 'charmed', 'blinded'];

export const MAX_CONDITION_PIPS = 4;

export type TokenConditionEffects = {
  /** Up to `MAX_CONDITION_PIPS` colours, in the order the tags arrived. */
  pips: number[];
  /** Conditions beyond the pips, shown as a count. */
  overflow: number;
  aura: number | null;
  /** Whole-token opacity multiplier. */
  alpha: number;
  desaturated: boolean;
  petrified: boolean;
  prone: boolean;
};

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function getTokenConditionEffects(
  conditions: readonly string[],
): TokenConditionEffects {
  const unique = [...new Set(conditions.map(normalize).filter(Boolean))];
  const colors = unique.map(
    (condition) => CONDITION_COLORS[condition] ?? OTHER_CONDITION_COLOR,
  );
  const has = (condition: string) => unique.includes(condition);

  return {
    alpha: has('invisible') ? 0.45 : 1,
    aura:
      AURA_PRIORITY.filter(has).map(
        (condition) => CONDITION_COLORS[condition]!,
      )[0] ?? null,
    desaturated: unique.some((condition) => INCAPACITATING.has(condition)),
    overflow: Math.max(0, colors.length - MAX_CONDITION_PIPS),
    petrified: has('petrified'),
    pips: colors.slice(0, MAX_CONDITION_PIPS),
    prone: has('prone'),
  };
}

// --- Scene entities -------------------------------------------------------

export type DecorVisual =
  | 'door'
  | 'stairs'
  | 'portal'
  | 'gate'
  | 'archway'
  | 'crate'
  | 'barrel'
  | 'chest'
  | 'bush'
  | 'boulder'
  | 'spawn';

const OBJECT_VISUALS: DecorVisual[] = ['crate', 'barrel', 'chest'];
const TERRAIN_VISUALS: DecorVisual[] = ['bush', 'boulder'];

function stableIndex(id: string, count: number): number {
  let sum = 0;

  for (let index = 0; index < id.length; index += 1) {
    sum = (sum * 31 + id.charCodeAt(index)) | 0;
  }

  return Math.floor(hashCell(sum, id.length, 17) * count);
}

/**
 * Which prop to draw. Transitions follow their kind; generic objects and
 * terrain features pick a stable variant from their ID, so a prop never
 * changes appearance between frames or between viewers.
 */
export function resolveDecorVisual(
  decor: Pick<MapDecor, 'id' | 'kind' | 'transitionKind'>,
): DecorVisual {
  switch (decor.kind) {
    case 'transition':
      switch (decor.transitionKind) {
        case 'door':
          return 'door';
        case 'stairs':
          return 'stairs';
        case 'portal':
          return 'portal';
        case 'gate':
          return 'gate';
        default:
          return 'archway';
      }
    case 'spawn':
      return 'spawn';
    case 'terrain':
      return TERRAIN_VISUALS[stableIndex(decor.id, TERRAIN_VISUALS.length)]!;
    default:
      return OBJECT_VISUALS[stableIndex(decor.id, OBJECT_VISUALS.length)]!;
  }
}

/** Doors and gates are drawn shut exactly when they block vision. */
export function hasOpenState(visual: DecorVisual): boolean {
  return visual === 'door' || visual === 'gate';
}

export type OpennessMotion = {
  from: number;
  to: number;
  startedAt: number;
};

export const DOOR_SWING_MS = 420;

export function sampleOpenness(motion: OpennessMotion, now: number): number {
  const t = (now - motion.startedAt) / DOOR_SWING_MS;

  if (t >= 1) {
    return motion.to;
  }

  return motion.from + (motion.to - motion.from) * easeOutCubic(Math.max(0, t));
}

/**
 * The openness animation after the server reports a door state.
 * A door seen for the first time starts in that state - it does not swing on
 * arrival - and a reversal mid-swing continues from where it is drawn.
 */
export function retargetOpenness(
  current: OpennessMotion | undefined,
  open: boolean,
  now: number,
): OpennessMotion {
  const target = open ? 1 : 0;

  if (!current) {
    return { from: target, startedAt: now, to: target };
  }

  if (current.to === target) {
    return current;
  }

  return { from: sampleOpenness(current, now), startedAt: now, to: target };
}
