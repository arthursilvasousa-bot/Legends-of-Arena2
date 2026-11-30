import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUND_INITIAL_SECONDS,
  formatMatchTimer,
  getEnergyFillPercent,
  getHealthColorTier,
  getHealthFillPercent,
  isCriticalHealth,
  isEnergyFull,
} from './combatHudHelpers';
import { CHARACTERS, CHARACTER_LIST, NORMAL_MOVES } from './roster';
import { createEmptyInput, createMatchState, stepMatch } from './combatEngine';

test('formatMatchTimer formats 99s as 01:39 and counts down cleanly in MM:SS', () => {
  assert.equal(ROUND_INITIAL_SECONDS, 99);
  assert.equal(formatMatchTimer(99), '01:39');
  assert.equal(formatMatchTimer(98.05), '01:39');
  assert.equal(formatMatchTimer(60), '01:00');
  assert.equal(formatMatchTimer(59), '00:59');
  assert.equal(formatMatchTimer(9.1), '00:10');
  assert.equal(formatMatchTimer(9), '00:09');
  assert.equal(formatMatchTimer(0.1), '00:01');
  assert.equal(formatMatchTimer(0), '00:00');
  assert.equal(formatMatchTimer(-3), '00:00');
});

test('getHealthColorTier switches cleanly at 70% and 30% thresholds and flags critical HP', () => {
  assert.equal(getHealthColorTier(1500, 1500), 'green');
  assert.equal(getHealthColorTier(1050, 1500), 'green'); // exact 70%
  assert.equal(getHealthColorTier(1049, 1500), 'yellow'); // < 70%
  assert.equal(getHealthColorTier(450, 1500), 'yellow'); // exact 30%
  assert.equal(getHealthColorTier(449, 1500), 'red'); // < 30%
  assert.equal(getHealthColorTier(0, 1500), 'red');

  assert.equal(isCriticalHealth(450, 1500), false);
  assert.equal(isCriticalHealth(449, 1500), true);
  assert.equal(isCriticalHealth(1, 1500), true);
  assert.equal(isCriticalHealth(0, 1500), false);
  assert.equal(getHealthFillPercent(750, 1500), 50);
});

test('energy helpers clamp 0..100 and detect 100% full energy', () => {
  assert.equal(getEnergyFillPercent(-5), 0);
  assert.equal(getEnergyFillPercent(50), 50);
  assert.equal(getEnergyFillPercent(120), 100);
  assert.equal(isEnergyFull(99.9), false);
  assert.equal(isEnergyFull(100), true);
});

test('all 12 fighters have +50% maxHp preserving relative tank/speed hierarchy and round progression resets HP & 99s timer', () => {
  const expectedMaxHp: Record<string, number> = {
    ninja: 1410,
    minotaur: 1710,
    elf: 1395,
    necromancer: 1440,
    priest: 1530,
    troll: 1680,
    jaylon: 1500,
    tesla: 1455,
    beelzebu: 1410,
    dono: 1440,
    adao: 1500,
    jack: 1470,
  };

  for (const ch of CHARACTER_LIST) {
    assert.equal(ch.maxHp, expectedMaxHp[ch.id], `${ch.id} maxHp should be +50% (${expectedMaxHp[ch.id]})`);
  }

  assert.ok(CHARACTERS.minotaur.maxHp > CHARACTERS.troll.maxHp);
  assert.ok(CHARACTERS.troll.maxHp > CHARACTERS.priest.maxHp);
  assert.ok(CHARACTERS.priest.maxHp > CHARACTERS.ninja.maxHp);
  assert.ok(CHARACTERS.ninja.maxHp > CHARACTERS.elf.maxHp);

  const match = createMatchState('ninja', 'minotaur', 'favela_vida_loka', 'versus', 'normal', true);
  assert.equal(match.roundTimeLeft, 99);
  assert.equal(match.f1.maxHp, 1410);
  assert.equal(match.f1.hp, 1410);
  assert.equal(match.f1.ghostHp, 1410);
  assert.equal(match.f2.maxHp, 1710);
  assert.equal(match.f2.hp, 1710);
  assert.equal(match.f2.ghostHp, 1710);

  // Deal damage in Round 1 and verify real HP & energy sync
  match.f1.x = 200;
  match.f2.x = 224;
  stepMatch(match, { ...createEmptyInput(), punchPressed: true }, createEmptyInput(), 1 / 60);
  for (let i = 0; i < 10; i++) stepMatch(match, createEmptyInput(), createEmptyInput(), 1 / 60);
  assert.equal(match.f2.hp, 1710 - NORMAL_MOVES.punch.damage);
  assert.ok(match.f1.energy > 50, 'Landing punch should gain energy');

  // Win Round 1 -> Round 2 resets timer to 99 (01:39) and restores full 50% boosted HP
  match.f2.hp = 1;
  stepMatch(match, { ...createEmptyInput(), punchPressed: true }, createEmptyInput(), 1 / 60);
  for (let i = 0; i < 250; i++) {
    stepMatch(match, createEmptyInput(), createEmptyInput(), 1 / 60);
    if (match.roundNumber === 2 && match.roundPhase === 'fighting') break;
  }
  assert.equal(match.roundNumber, 2);
  assert.equal(match.roundPhase, 'fighting');
  assert.equal(match.roundTimeLeft, 99);
  assert.equal(formatMatchTimer(match.roundTimeLeft), '01:39');
  assert.equal(match.f1.hp, 1410);
  assert.equal(match.f2.hp, 1710);
});
