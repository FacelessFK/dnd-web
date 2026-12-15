/**
 * The accessible name of one map cell: where it is, who stands on it, what
 * they are suffering from, what prop sits there, and whether it is selected,
 * a target or reachable. Labels come in already localized; condition tags are
 * localized by the caller, so this stays a pure function.
 */
import type { ScenePosition } from '@dnd/protocol';

import { toCellKey } from '../tactical-map-render';
import type { MapDecor, MapToken } from '../tactical-map-render';

export function buildCellAriaLabel(params: {
  cell: ScenePosition;
  /** The cell's own name, localized - e.g. "Cell 3, 4" / "خانه ۳، ۴". */
  cellName: string;
  describeConditions: (conditions: readonly string[]) => string;
  decor: MapDecor[];
  isSelected: boolean;
  labels: {
    movementTarget: string;
    selected: string;
    target: string;
    turn: string;
  };
  reachableCellKeys: ReadonlySet<string>;
  tokens: MapToken[];
}): string {
  const parts: string[] = [params.cellName];
  const token = params.tokens.find(
    (candidate) =>
      candidate.position.x === params.cell.x &&
      candidate.position.y === params.cell.y,
  );

  if (token) {
    parts.push(token.name);

    const conditions = params.describeConditions(token.conditions);

    if (conditions) {
      parts.push(conditions);
    }

    if (token.isCurrentTurn) {
      parts.push(params.labels.turn);
    }

    if (token.isTarget) {
      parts.push(params.labels.target);
    }
  }

  const decorItem = params.decor.find(
    (candidate) =>
      candidate.position.x === params.cell.x &&
      candidate.position.y === params.cell.y,
  );

  if (decorItem) {
    parts.push(decorItem.name);
  }

  if (params.isSelected) {
    parts.push(params.labels.selected);
  }

  if (params.reachableCellKeys.has(toCellKey(params.cell))) {
    parts.push(params.labels.movementTarget);
  }

  return parts.join(', ');
}
