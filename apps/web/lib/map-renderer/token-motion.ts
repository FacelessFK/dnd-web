/**
 * Pure animation maths for map tokens.
 *
 * The server says where a token *is*; the renderer decides how it *gets
 * there*. Everything here is presentation only: a motion never changes a
 * position, it only interpolates between two positions the server already
 * reported, and it always ends exactly on the reported cell.
 */

export type CellPoint = { x: number; y: number };

export type TokenMotion = {
  from: CellPoint;
  to: CellPoint;
  startedAt: number;
  durationMs: number;
};

export type TokenMotionSample = CellPoint & {
  /** 0..1 eased progress. */
  progress: number;
  /** Height of the step arc, in cells. 0 when standing still. */
  lift: number;
};

const BASE_DURATION_MS = 140;
const PER_CELL_DURATION_MS = 70;
const MAX_DURATION_MS = 650;
const STEP_LIFT_CELLS = 0.14;

export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));

  return 1 - (1 - clamped) ** 3;
}

export function getMotionDurationMs(from: CellPoint, to: CellPoint): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);

  if (distance === 0) {
    return 0;
  }

  return Math.min(
    MAX_DURATION_MS,
    BASE_DURATION_MS + distance * PER_CELL_DURATION_MS,
  );
}

/** A token that is simply standing on a cell. */
export function createRestingMotion(at: CellPoint, now: number): TokenMotion {
  return { from: at, to: at, startedAt: now, durationMs: 0 };
}

export function sampleTokenMotion(
  motion: TokenMotion,
  now: number,
): TokenMotionSample {
  if (motion.durationMs <= 0 || now >= motion.startedAt + motion.durationMs) {
    return { ...motion.to, lift: 0, progress: 1 };
  }

  const linear = Math.max(0, (now - motion.startedAt) / motion.durationMs);
  const progress = easeOutCubic(linear);

  return {
    lift: Math.sin(Math.PI * linear) * STEP_LIFT_CELLS,
    progress,
    x: motion.from.x + (motion.to.x - motion.from.x) * progress,
    y: motion.from.y + (motion.to.y - motion.from.y) * progress,
  };
}

/**
 * The motion a token should follow after the server reports `target`.
 *
 * Retargeting mid-flight starts from where the token is currently *drawn*,
 * not from where it last stood, so a second move arriving during the first
 * never makes the token jump backwards.
 */
export function retargetTokenMotion(
  current: TokenMotion | undefined,
  target: CellPoint,
  now: number,
): TokenMotion {
  if (!current) {
    return createRestingMotion(target, now);
  }

  if (current.to.x === target.x && current.to.y === target.y) {
    return current;
  }

  const drawnAt = sampleTokenMotion(current, now);
  const from = { x: drawnAt.x, y: drawnAt.y };

  return {
    durationMs: getMotionDurationMs(from, target),
    from,
    startedAt: now,
    to: target,
  };
}

export type HpChange = {
  tokenId: string;
  /** Signed: negative is damage, positive is healing. */
  delta: number;
};

/**
 * HP changes between two consecutive frames, for hit and heal effects.
 *
 * A token seen for the first time, or one whose HP the viewer does not know,
 * produces nothing: an effect has to be caused by a change the viewer
 * witnessed, never by a token arriving or leaving view.
 */
export function detectHpChanges(
  previous: ReadonlyMap<string, number>,
  tokens: ReadonlyArray<{ id: string; hp: { current: number } | null }>,
): HpChange[] {
  const changes: HpChange[] = [];

  for (const token of tokens) {
    if (!token.hp) {
      continue;
    }

    const before = previous.get(token.id);

    if (before === undefined || before === token.hp.current) {
      continue;
    }

    changes.push({ delta: token.hp.current - before, tokenId: token.id });
  }

  return changes;
}

export type FloatingNumber = {
  tokenId: string;
  text: string;
  kind: 'damage' | 'heal';
  startedAt: number;
};

export const FLOATING_NUMBER_DURATION_MS = 1100;

export function toFloatingNumber(
  change: HpChange,
  now: number,
): FloatingNumber {
  return {
    kind: change.delta < 0 ? 'damage' : 'heal',
    startedAt: now,
    text: change.delta < 0 ? `${change.delta}` : `+${change.delta}`,
    tokenId: change.tokenId,
  };
}

/** Rise (cells) and opacity of a floating number at `now`; null once done. */
export function sampleFloatingNumber(
  floating: FloatingNumber,
  now: number,
): { rise: number; alpha: number; scale: number } | null {
  const t = (now - floating.startedAt) / FLOATING_NUMBER_DURATION_MS;

  if (t < 0 || t >= 1) {
    return null;
  }

  return {
    alpha: t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3,
    rise: easeOutCubic(t) * 0.9,
    // A short overshoot pop on arrival reads as an impact.
    scale: t < 0.12 ? 0.6 + (t / 0.12) * 0.6 : 1.2 - Math.min(0.2, t * 0.4),
  };
}

/** 1 at the moment of a hit, fading to 0; used for flash and shake. */
export function getHitIntensity(
  hitAt: number | undefined,
  now: number,
): number {
  if (hitAt === undefined) {
    return 0;
  }

  const t = (now - hitAt) / 380;

  return t < 0 || t >= 1 ? 0 : (1 - t) ** 2;
}

export const DEFEAT_DURATION_MS = 450;

/**
 * 0..1 progress of the collapse a token plays when the viewer sees it go down.
 * A token that was already defeated when first seen has no timestamp and is
 * simply drawn in its final state (1).
 */
export function getDefeatProgress(
  defeatedAt: number | undefined,
  now: number,
): number {
  if (defeatedAt === undefined) {
    return 1;
  }

  return easeOutCubic((now - defeatedAt) / DEFEAT_DURATION_MS);
}
