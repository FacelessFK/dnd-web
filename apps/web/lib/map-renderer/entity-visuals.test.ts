import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DOOR_SWING_MS,
  MAX_CONDITION_PIPS,
  getTokenConditionEffects,
  hasOpenState,
  resolveDecorVisual,
  retargetOpenness,
  sampleOpenness,
} from './entity-visuals';

test('no conditions means no condition effects', () => {
  assert.deepEqual(getTokenConditionEffects([]), {
    alpha: 1,
    aura: null,
    desaturated: false,
    overflow: 0,
    petrified: false,
    pips: [],
    prone: false,
  });
});

test('canonical conditions get their own look, case and spacing aside', () => {
  const effects = getTokenConditionEffects([' Poisoned', 'prone', 'invisible']);

  assert.equal(effects.pips.length, 3);
  assert.equal(effects.aura, 0x6fdc5a);
  assert.equal(effects.prone, true);
  assert.equal(effects.alpha, 0.45);
  assert.equal(effects.desaturated, false);
});

test('incapacitating conditions drain the token of colour', () => {
  for (const condition of [
    'stunned',
    'paralyzed',
    'unconscious',
    'petrified',
  ]) {
    assert.equal(getTokenConditionEffects([condition]).desaturated, true);
  }

  assert.equal(getTokenConditionEffects(['petrified']).petrified, true);
});

test('free text a GM typed still shows, as a neutral pip, never as an aura', () => {
  const effects = getTokenConditionEffects(['Cursed by the lich']);

  assert.equal(effects.pips.length, 1);
  assert.equal(effects.aura, null);
});

test('duplicates collapse and extras overflow into a count', () => {
  const effects = getTokenConditionEffects([
    'poisoned',
    'POISONED',
    'blinded',
    'deafened',
    'charmed',
    'grappled',
    'restrained',
  ]);

  assert.equal(effects.pips.length, MAX_CONDITION_PIPS);
  assert.equal(effects.overflow, 2);
});

test('transitions are drawn by kind, and only doors and gates open', () => {
  const visual = (
    transitionKind: 'door' | 'stairs' | 'portal' | 'gate' | 'other',
  ) => resolveDecorVisual({ id: 'x', kind: 'transition', transitionKind });

  assert.equal(visual('door'), 'door');
  assert.equal(visual('stairs'), 'stairs');
  assert.equal(visual('portal'), 'portal');
  assert.equal(visual('gate'), 'gate');
  assert.equal(visual('other'), 'archway');
  assert.equal(hasOpenState('door'), true);
  assert.equal(hasOpenState('gate'), true);
  assert.equal(hasOpenState('portal'), false);
});

test('props pick a stable variant from their id', () => {
  const object = {
    id: 'entity_crate_7',
    kind: 'object',
    transitionKind: null,
  } as const;
  const terrain = {
    id: 'entity_bush_2',
    kind: 'terrain',
    transitionKind: null,
  } as const;

  assert.equal(resolveDecorVisual(object), resolveDecorVisual(object));
  assert.ok(['crate', 'barrel', 'chest'].includes(resolveDecorVisual(object)));
  assert.ok(['bush', 'boulder'].includes(resolveDecorVisual(terrain)));
  assert.equal(
    resolveDecorVisual({ id: 's', kind: 'spawn', transitionKind: null }),
    'spawn',
  );
});

test('a door first seen does not swing; a state change swings it', () => {
  const first = retargetOpenness(undefined, true, 0);

  assert.equal(sampleOpenness(first, 0), 1);

  const closing = retargetOpenness(first, false, 100);

  assert.equal(sampleOpenness(closing, 100), 1);
  assert.ok(sampleOpenness(closing, 100 + DOOR_SWING_MS / 2) < 1);
  assert.equal(sampleOpenness(closing, 100 + DOOR_SWING_MS), 0);
  assert.equal(retargetOpenness(closing, false, 200), closing);
});

test('reversing mid-swing continues from where the door is drawn', () => {
  const closing = retargetOpenness(
    retargetOpenness(undefined, true, 0),
    false,
    0,
  );
  const at = DOOR_SWING_MS / 3;
  const drawn = sampleOpenness(closing, at);
  const reopening = retargetOpenness(closing, true, at);

  assert.equal(sampleOpenness(reopening, at), drawn);
  assert.equal(sampleOpenness(reopening, at + DOOR_SWING_MS), 1);
});
