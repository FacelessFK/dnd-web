import assert from 'node:assert/strict';
import test from 'node:test';

import type { MapToken } from '../tactical-map-render';
import { buildCellAriaLabel } from './cell-aria-label';

const labels = {
  movementTarget: 'reachable',
  selected: 'selected',
  target: 'target',
  turn: 'turn',
};

const token: MapToken = {
  conditions: ['poisoned', 'prone'],
  defeated: false,
  entityId: null,
  footprint: { height: 1, width: 1 },
  hp: { current: 5, max: 10 },
  id: 'participant:p1',
  initials: 'AR',
  isCurrentTurn: true,
  isSelected: false,
  isTarget: true,
  kind: 'player',
  name: 'Aria',
  participantId: 'p1',
  position: { x: 2, y: 3 },
};

test('a cell names itself in the caller language, then its occupant and state', () => {
  const label = buildCellAriaLabel({
    cell: { x: 2, y: 3 },
    cellName: 'خانه ۲، ۳',
    decor: [],
    describeConditions: (conditions) => conditions.join(' / '),
    isSelected: true,
    labels,
    reachableCellKeys: new Set(['2,3']),
    tokens: [token],
  });

  assert.equal(
    label,
    'خانه ۲، ۳, Aria, poisoned / prone, turn, target, selected, reachable',
  );
  assert.ok(!label.includes('Cell'), 'no hardcoded English cell word');
});

test('a token with no conditions adds no empty part', () => {
  const label = buildCellAriaLabel({
    cell: { x: 2, y: 3 },
    cellName: 'Cell 2, 3',
    decor: [],
    describeConditions: () => '',
    isSelected: false,
    labels,
    reachableCellKeys: new Set(),
    tokens: [
      { ...token, conditions: [], isCurrentTurn: false, isTarget: false },
    ],
  });

  assert.equal(label, 'Cell 2, 3, Aria');
});
