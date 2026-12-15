import type { MapToken } from './tactical-map-render';

// Pure animation logic for the game board. The server stays authoritative:
// nothing here decides where a token is or how much HP it has. These helpers
// only compare the previous read model with the next one and describe what the
// renderer should tween or flash to make that change visible.

export type TokenSnapshot = Pick<
  MapToken,
  'id' | 'position' | 'hp' | 'defeated' | 'footprint'
>;

export type TokenMovement = {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
};

export type TokenHpChange = {
  id: string;
  /** Positive for damage taken, negative for healing. */
  delta: number;
};

export type TokenDiff = {
  moved: TokenMovement[];
  hpChanged: TokenHpChange[];
  defeated: string[];
  revived: string[];
  appeared: string[];
  removed: string[];
};

export function diffTokens(
  previous: readonly TokenSnapshot[],
  next: readonly TokenSnapshot[],
): TokenDiff {
  const before = new Map(previous.map((token) => [token.id, token]));
  const after = new Map(next.map((token) => [token.id, token]));
  const diff: TokenDiff = {
    appeared: [],
    defeated: [],
    hpChanged: [],
    moved: [],
    removed: [],
    revived: [],
  };

  for (const token of next) {
    const old = before.get(token.id);

    if (!old) {
      diff.appeared.push(token.id);
      continue;
    }

    if (
      old.position.x !== token.position.x ||
      old.position.y !== token.position.y
    ) {
      diff.moved.push({
        from: { x: old.position.x, y: old.position.y },
        id: token.id,
        to: { x: token.position.x, y: token.position.y },
      });
    }

    if (old.hp && token.hp && old.hp.current !== token.hp.current) {
      diff.hpChanged.push({
        delta: old.hp.current - token.hp.current,
        id: token.id,
      });
    }

    if (!old.defeated && token.defeated) {
      diff.defeated.push(token.id);
    } else if (old.defeated && !token.defeated) {
      diff.revived.push(token.id);
    }
  }

  for (const token of previous) {
    if (!after.has(token.id)) {
      diff.removed.push(token.id);
    }
  }

  return diff;
}

export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));

  return 1 - (1 - clamped) ** 3;
}

export function easeInOutQuad(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));

  return clamped < 0.5
    ? 2 * clamped * clamped
    : 1 - (-2 * clamped + 2) ** 2 / 2;
}

export const MOVE_SECONDS_PER_CELL = 0.11;
export const MOVE_MAX_SECONDS = 0.9;

/** Longer walks take longer, but never so long the board feels laggy. */
export function getMoveDurationSeconds(
  from: { x: number; y: number },
  to: { x: number; y: number },
): number {
  const cells = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));

  return Math.min(
    MOVE_MAX_SECONDS,
    Math.max(0.12, cells * MOVE_SECONDS_PER_CELL),
  );
}

export function interpolatePosition(
  from: { x: number; y: number },
  to: { x: number; y: number },
  progress: number,
): { x: number; y: number } {
  const eased = easeInOutQuad(progress);

  return {
    x: from.x + (to.x - from.x) * eased,
    y: from.y + (to.y - from.y) * eased,
  };
}

/** A small hop so a walking token reads as stepping rather than sliding. */
export function getStepHop(progress: number, cells: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  const steps = Math.max(1, Math.round(cells));

  return Math.abs(Math.sin(clamped * Math.PI * steps));
}

/** Damped horizontal shake used on a hit. Returns an offset in -1..1. */
export function getHitShake(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));

  return Math.sin(clamped * Math.PI * 7) * (1 - clamped);
}
