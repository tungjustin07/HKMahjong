import { describe, expect, it } from 'vitest';
import { clampLevel, levelLabel, levelNote, levelSeats, levelTopBot, nextLevel, sharpenPersonality } from '../guidedLevels';
import { launchStandardMatch } from '@/components/game/matchLaunch';

describe('guided levels', () => {
  it('swaps one bot at a time for a stronger one, then sharpens the hard bots', () => {
    expect(levelSeats(1).map(s => s.difficulty)).toEqual(['easy', 'easy', 'easy']);
    expect(levelSeats(5).map(s => s.difficulty)).toEqual(['medium', 'medium', 'hard']);
    expect(levelSeats(7)).toEqual([1, 1, 1].map(sharpen => ({ difficulty: 'hard', sharpen })));
    expect(levelSeats(9).every(s => s.difficulty === 'hard' && s.sharpen === 2)).toBe(true);
    expect(levelTopBot(3)).toBe('medium');
    expect(levelLabel(8)).toBe('3 Hard bots, sharper');
  });

  it('moves up on a win, down on a loss, and stays on a draw, inside 1-9', () => {
    expect(nextLevel(4, 'win')).toBe(5);
    expect(nextLevel(4, 'loss')).toBe(3);
    expect(nextLevel(4, 'draw')).toBe(4);
    expect(nextLevel(9, 'win')).toBe(9);
    expect(nextLevel(1, 'loss')).toBe(1);
  });

  it('says what happened to the level', () => {
    expect(levelNote(4, 'win')).toBe('Level up: now Level 5 (2 Medium, 1 Hard).');
    expect(levelNote(4, 'loss')).toBe('Level down: now Level 3 (1 Easy, 2 Medium).');
    expect(levelNote(4, 'draw')).toBe('Draw: you stay on Level 4.');
    expect(levelNote(9, 'win')).toBe("You're on the top level, 9.");
    expect(levelNote(1, 'loss')).toBe('You stay on Level 1, the first level.');
  });

  it('turns junk into a whole level between 1 and 9', () => {
    expect(clampLevel('7')).toBe(7);
    expect(clampLevel(12)).toBe(9);
    expect(clampLevel(0)).toBe(1);
    expect(clampLevel('abc')).toBe(1);
    expect(clampLevel(null)).toBe(1);
  });

  it('sharpens defense and claiming only', () => {
    const p = { claimAppetite: 0.8, fanGreed: 0.8, defenseBias: 0.6, speedBias: 1 };
    expect(sharpenPersonality(p, 1)).toBe(p);
    expect(sharpenPersonality(p, 2)).toEqual({ claimAppetite: 1.6, fanGreed: 0.8, defenseBias: 1.2, speedBias: 1 });
    expect(sharpenPersonality(undefined, 1.5)).toEqual({ claimAppetite: 1.5, fanGreed: 1, defenseBias: 1.5, speedBias: 1 });
  });

  it('seats each bot at its own strength', () => {
    const { match } = launchStandardMatch({
      difficulty: 'medium', mode: 'single', minFaan: 0, npcRosterMode: 'fixed', fixedNpcRoster: 'default',
      seats: levelSeats(2),
    });
    expect(match.currentHand.players.map(p => p.aiDifficulty)).toEqual([undefined, 'easy', 'easy', 'medium']);
  });
});
