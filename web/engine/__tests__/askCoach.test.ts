import { describe, expect, it } from 'vitest';
import { answerQuestion, suggestedQuestions, tilesIn, type AskContext } from '../askCoach';
import { kindOf } from '../efficiency';
import { GamePhase, type GameState, type MeldInfo, type Player } from '@/models/GameState';
import { DragonTile, WindTile, type Tile } from '@/models/Tile';
import type { AvailableClaim } from '../types';
import { bam, char, dot, dragonTile, makePlayer, windTile } from './testHelpers';

function makeGameState(overrides: Partial<GameState> & { players: Player[] }): GameState {
  return {
    id: 'test-game',
    variant: 'hong-kong',
    phase: GamePhase.PLAYING,
    turnPhase: 'discard',
    currentPlayerIndex: 0,
    wall: [],
    deadWall: [],
    discardPile: [],
    playerDiscards: {},
    pendingClaims: [],
    claimablePlayers: [],
    passedPlayers: [],
    prevailingWind: WindTile.EAST,
    finalScores: {},
    createdAt: new Date(),
    turnHistory: [],
    turnTimeLimit: 20,
    ...overrides,
  };
}

const ask = (q: string, ctx: AskContext) => answerQuestion(q, ctx).join('\n');

describe('tilesIn', () => {
  it('reads tiles however a beginner types them, in the order named', () => {
    expect(tilesIn('why not 5c instead of 8 bam?')).toEqual([kindOf(char(5)), kindOf(bam(8))]);
    expect(tilesIn('Eight Bamboo vs five characters')).toEqual([kindOf(bam(8)), kindOf(char(5))]);
    expect(tilesIn('dot 3 or the red dragon or 東')).toEqual([
      kindOf(dot(3)), kindOf(dragonTile(DragonTile.RED)), kindOf(windTile(WindTile.EAST)),
    ]);
  });

  it('ignores words that only look like tiles', () => {
    expect(tilesIn('what does 2 tiles from winning mean?')).toEqual([]);
    expect(tilesIn('how much faan is a ready hand worth')).toEqual([]);
  });
});

describe('answerQuestion on your discard', () => {
  // The hint test's position: two open pungs, 4-5 Dot, 4-5 Bamboo, a 3
  // Character pair beside a 5 Character, and a lone 8 Bamboo.
  const hand = [dot(4), dot(5), bam(4), bam(5), char(3), char(3, 2), char(5), bam(8)];
  const melds: MeldInfo[] = [
    { type: 'pung', tiles: [windTile(WindTile.SOUTH), windTile(WindTile.SOUTH, 2), windTile(WindTile.SOUTH, 3)], isConcealed: false },
    { type: 'pung', tiles: [char(1), char(1, 2), char(1, 3)], isConcealed: false },
  ];
  const discards = [dot(9), char(9), char(6), windTile(WindTile.EAST), dot(2), dragonTile(DragonTile.RED), bam(2), bam(2, 2), windTile(WindTile.WEST), bam(8, 2)];
  const state = makeGameState({
    players: [makePlayer({ hand, melds, isDealer: true })],
    discardPile: discards,
    wall: Array.from({ length: 43 }, (_, i) => dot(1, i + 10)),
  });
  const ctx: AskContext = { state, playerIndex: 0, suggestedTileId: hand[7].id };

  it('answers push-back with both throws side by side and the verdict', () => {
    const lines = answerQuestion('Why not 5 Character?', ctx);
    expect(lines[0]).toBe('The hint throws **8 Bamboo**. You asked about **5 Character**:');
    expect(lines).toContain('**Throw 8 Bamboo**: 2 tiles from winning, 16 tiles help (**14%** next draw).');
    expect(lines).toContain('**Throw 5 Character**: 2 tiles from winning, 16 tiles help (**14%** next draw).');
    expect(lines.join('\n')).toMatch(/\*\*A tie on the numbers\*\*: same distance, same 16 tiles/);
  });

  it('says plainly when the hint is better', () => {
    expect(ask('isnt 3c better to throw', ctx)).toMatch(/\*\*Throwing 8 Bamboo is better\.\*\* Throwing 3 Character leaves you 3 tiles from winning/);
  });

  it('shows the odds with the counting behind them', () => {
    const text = ask('What are my odds?', ctx);
    expect(text).toContain('**16 tiles help**: 3 Dot, 6 Dot, 3 Bamboo, 6 Bamboo (4 left of each).');
    expect(text).toContain('Chance: **14%** next draw');
    expect(text).toContain("Counted from the **112 tiles you can't see**: 136 − 8 in your hand − 10 discarded − 6 in open sets.");
  });

  it('counts the copies of a tile you ask about', () => {
    expect(ask('how many 8 bamboo are left?', ctx))
      .toBe('**8 Bamboo**: 2 of 4 in sight (1 in your hand, 1 discarded), so **2** are still out there, in the wall or another hand.');
  });

  it("explains a tile you can't throw, and whether it would help", () => {
    const text = ask('why not 6 dot', ctx);
    expect(text).toContain("You don't hold 6 Dot, so you can't throw it.");
    expect(text).toContain("It's one of the tiles that would help after throwing 8 Bamboo.");
  });

  it('answers terms and your seat from the rules, not guesses', () => {
    expect(ask('What does ready mean?', ctx)).toMatch(/^\*\*Tiles from winning\*\* is the fewest good tiles you still need/);
    expect(ask("what's a chow", ctx)).toMatch(/only chow the tile thrown by the player on your left/);
    expect(ask('what is my seat wind', ctx)).toBe('You sit **East** (dealer, plays first). The round wind is **East**.');
  });

  it('offers the pick, its closest rivals and the odds as one-tap questions', () => {
    const chips = suggestedQuestions(ctx);
    expect(chips[0]).toBe('Why 8 Bamboo?');
    expect(chips[1]).toBe('Why not 5 Character?');
    expect(chips.slice(-2)).toEqual(['What are my odds?', 'How do I win from here?']);
  });

  it('reads a bare number as the tile you hold with it', () => {
    expect(answerQuestion('why not 5?', ctx)[0]).toBe('You hold 5 Character, 5 Dot and 5 Bamboo. Answering for **5 Character**, the better throw of those.');
    expect(answerQuestion('why not 7', ctx)[0]).toBe("You don't hold a 7 of any suit, so there's no 7 to throw.");
  });

  it('walks through the route to a win after the throw you name', () => {
    const lines = answerQuestion('why not 5c? walk me through how to win', ctx);
    const route = lines.slice(lines.findIndex(l => l.startsWith('**Route')));
    expect(route).toEqual([
      '**Route after throwing 5 Character**: 2 tiles from winning.',
      'Done: 2 open sets.',
      'Eyes (your pair): 3-3 Character. Keep it.',
      '1. 4-5 Bamboo needs **3 Bamboo or 6 Bamboo** (8 left).',
      '2. 4-5 Dot needs **3 Dot or 6 Dot** (8 left).',
      'Spare, throw in this order: 8 Bamboo. Honors that score nothing go first, then 1s and 9s: they join the fewest runs.',
      "Each draw that fills a piece takes you a tile closer; order doesn't matter. Throw a spare each turn until there are none.",
    ]);
  });
});

describe('answerQuestion in the claim window', () => {
  const hand: Tile[] = [
    dot(1), dot(2), dot(3), bam(4), bam(5), bam(6), char(7), char(8), char(9),
    windTile(WindTile.EAST), windTile(WindTile.EAST),
    dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2),
  ];
  const red = dragonTile(DragonTile.RED, 3);
  const state = makeGameState({
    players: [makePlayer({ hand })],
    turnPhase: 'claim',
    currentPlayerIndex: 1,
    lastDiscardedTile: red,
    lastDiscardedBy: 'other',
  });
  const claims: AvailableClaim[] = [{ playerId: 'p0', claimType: 'pung', tilesFromHand: [[hand[11], hand[12]]], priority: 2 }];
  const ctx: AskContext = { state, playerIndex: 0, claims };

  it('weighs passing against the pick with the numbers for each', () => {
    const lines = answerQuestion('why not pass?', ctx);
    expect(lines[0]).toMatch(/^The hint says \*\*Pung Red Dragon\*\*: /);
    expect(lines.some(l => l.startsWith('**Pass**: '))).toBe(true);
  });

  it("says why a claim isn't on offer", () => {
    expect(answerQuestion('should I kong?', ctx)[0])
      .toBe("You can't kong this Red Dragon: you'd need three Red Dragon in your hand and you hold 2.");
  });

  it('suggests the pick and the alternative', () => {
    expect(suggestedQuestions(ctx)).toEqual(['Why Pung Red Dragon?', 'Why not pass?']);
  });
});
