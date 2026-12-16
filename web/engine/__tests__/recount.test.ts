import { describe, expect, it } from 'vitest';
import { recountThrows, type RecordedDecision } from '../playReview';
import { kindOf } from '../efficiency';
import { GamePhase, GameState, MeldInfo, Player } from '@/models/GameState';
import { DragonTile, WindTile } from '@/models/Tile';
import { bam, char, dot, dragonTile, makePlayer, windTile } from './testHelpers';

function makeGameState(o: Partial<GameState> & { players: Player[] }): GameState {
  return {
    id: 'recount', variant: 'hong-kong', phase: GamePhase.PLAYING, turnPhase: 'discard', currentPlayerIndex: 0,
    wall: [], deadWall: [], discardPile: [], playerDiscards: {}, pendingClaims: [], claimablePlayers: [],
    passedPlayers: [], prevailingWind: WindTile.EAST, finalScores: {}, createdAt: new Date(), turnHistory: [],
    turnTimeLimit: 20, ...o,
  };
}

describe('recounting two throws from the table', () => {
  // 3-4 Dot beside a 4 Dot pair. Two 2 Dot are in the discards, and a 5 Dot sits
  // in the discards and another in Mei's open run, so the 3-4 Dot is weaker than it looks.
  const hand = [
    dot(3), dot(4), dot(4, 2), bam(2), bam(3), bam(4), char(6), char(7), char(8),
    bam(7), bam(8), char(9), windTile(WindTile.NORTH), dragonTile(DragonTile.GREEN),
  ];
  const meiRun: MeldInfo = { type: 'chow', tiles: [dot(5, 2), dot(6), dot(7)], isConcealed: false };
  const state = makeGameState({
    players: [
      makePlayer({ id: 'me', name: 'You', hand }),
      makePlayer({ id: 'mei', name: 'Mei', hand: [bam(1), bam(1, 2), bam(9), bam(9, 2), char(1), char(2), char(3), char(4), char(5), char(5, 2), char(5, 3)], melds: [meiRun] }),
    ],
    discardPile: [dot(2), dot(2, 2), dot(5)],
  });
  const d: RecordedDecision = { state, playerIndex: 0, action: { type: 'DISCARD', tile: hand[0] }, claims: [] };
  const lines = recountThrows(d, kindOf(dot(3)), kindOf(dot(4)))!;
  const text = lines.join('\n');

  it('counts copies in the discards and in everyone\'s open sets, not just your hand', () => {
    expect(text).toContain('2 Dot 2 left (2 discarded)');
    expect(text).toContain('5 Dot 2 left (1 discarded, 1 in open sets)');
  });

  it('gives each throw its live total and chance, and adds up', () => {
    expect(lines[1]).toMatch(/^Throw 3 Dot: \d+ tiles from winning, \d+ tiles help, about \d+% on your next draw\.$/);
    expect(lines[2]).toMatch(/^Throw 4 Dot: /);
    // Every listed tile: copies left plus copies in sight make 4.
    for (const [, left, where] of text.matchAll(/ (\d) left \(([^)]*)\)/g)) {
      const seen = [...where.matchAll(/(\d) (?:discarded|in open sets|in your hand)/g)].reduce((n, x) => n + Number(x[1]), 0);
      expect(Number(left) + seen).toBe(4);
    }
  });
});
