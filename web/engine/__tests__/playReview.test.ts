import { describe, it, expect } from 'vitest';
import { compareThrows, countedDraws, efficiencyScore, reviewPlay, RecordedDecision } from '../playReview';
import { GamePhase, GameState, Player } from '@/models/GameState';
import { DragonTile, Tile, WindTile } from '@/models/Tile';
import { kindOf } from '../efficiency';
import { bam, char, dot, dragonTile, makePlayer, windTile } from './testHelpers';

function makeGameState(overrides: Partial<GameState> & { players: Player[] }): GameState {
  return {
    id: 'review-game',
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
    minFaan: 0,
    ...overrides,
  };
}

const rivals = () => [
  makePlayer({ id: 'p1', name: 'Mei', hand: [] }),
  makePlayer({ id: 'p2', name: 'Hana', hand: [] }),
  makePlayer({ id: 'p3', name: 'Yuki', hand: [] }),
];

// Two-away hand from a real guided game: 1 or 9 Bamboo keep 16 helpful
// tiles; 6 Bamboo keeps 12; a 4 Dot breaks a pair and sets the hand back.
const hand = (): Tile[] => [
  dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
  bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN),
];

function discardDecision(tile: (h: Tile[]) => Tile): { decision: RecordedDecision; state: GameState } {
  const tiles = hand();
  const state = makeGameState({ players: [makePlayer({ id: 'me', name: 'You', hand: tiles }), ...rivals()] });
  return { state, decision: { state, playerIndex: 0, action: { type: 'DISCARD', tile: tile(tiles) }, claims: [] } };
}

describe('efficiencyScore', () => {
  it('scores helpful tiles kept against the best, halved per step back', () => {
    expect(efficiencyScore({ shanten: 2, tiles: 16 }, { shanten: 2, tiles: 16 })).toBe(100);
    expect(efficiencyScore({ shanten: 2, tiles: 12 }, { shanten: 2, tiles: 16 })).toBe(75);
    expect(efficiencyScore({ shanten: 3, tiles: 56 }, { shanten: 2, tiles: 16 })).toBe(50);
  });
});

describe('reviewPlay', () => {
  it('marks the most efficient discard best', () => {
    const { decision, state } = discardDecision(h => h[4]); // 1 Bamboo
    const review = reviewPlay([decision], state, 0);
    expect(review.moves[0]).toMatchObject({ played: 'Discarded 1 Bamboo', verdict: 'best', efficiency: 100 });
    expect(review.moves[0].better).toBeUndefined();
    expect(review.moves[0].story).toBeUndefined();
  });

  it('tells a weaker discard as a story: what the tile did, what to throw, and which draws stopped helping', () => {
    const { decision, state } = discardDecision(h => h[8]); // 6 Bamboo
    const { story } = reviewPlay([decision], state, 0).moves[0];
    expect(story).toContain('6 Bamboo is part of your 6-7 Bamboo');
    expect(story).toContain('1 Bamboo was the tile to let go: it has no pair or run partner.');
    expect(story).toContain('a 5 (4 left) or an 8 (4 left) finishes the run (two ways in, 8 copies in all)');
    expect(story).toContain('Counting only copies not yet in sight, throwing 1 Bamboo left 16 tiles that help and throwing 6 Bamboo left 12.');
    expect(story).toContain('With 6 Bamboo still in your hand, drawing 5 Bamboo (4 left) would have moved you forward (4 copies).');
    expect(story).toContain('**Throw lone 1s and 9s early');
    expect(story).not.toMatch(/%|helpful tiles/);
  });

  it('names draws with the copies still out of sight, and totals them', () => {
    expect(countedDraws([{ tile: dot(5), left: 1 }, { tile: bam(2), left: 3 }])).toBe('5 Dot (1 left) or 2 Bamboo (3 left)');
    const many = [dot(5), dot(6), bam(7), char(2)].map(tile => ({ tile, left: 2 }));
    expect(countedDraws(many)).toBe('4 kinds of tile, such as 5 Dot (2 left), 6 Dot (2 left) and 7 Bamboo (2 left)');
  });

  it('ends a setback from breaking a pair on the pair lesson', () => {
    const { decision, state } = discardDecision(h => h[0]); // 4 Dot
    const { story } = reviewPlay([decision], state, 0).moves[0];
    expect(story).toContain('left you 4 tiles from winning, so you needed an extra good draw');
    expect(story).toContain('**You need just one pair.');
  });

  it('explains a weaker discard with the tile counts and the better choice', () => {
    const { decision, state } = discardDecision(h => h[8]); // 6 Bamboo
    const move = reviewPlay([decision], state, 0).moves[0];
    expect(move).toMatchObject({ verdict: 'ok', efficiency: 75, better: 'Discard 1 Bamboo' });
    expect(move.why).toContain('12 helpful tiles');
    expect(move.why).toContain('6-7 Bamboo');
  });

  it('turns repeated pair breaks into a takeaway', () => {
    const { decision, state } = discardDecision(h => h[0]); // 4 Dot, half a pair
    const review = reviewPlay([decision], state, 0);
    expect(review.moves[0].verdict).toBe('mistake');
    expect(review.moves[0].tags).toContain('broke-pair');
    expect(review.takeaways.join(' ')).toMatch(/pair/);
  });

  it('flags the discard an opponent won on', () => {
    const { decision, state } = discardDecision(h => h[4]);
    const final = { ...state, winnerId: 'p2', isSelfDrawn: false, winningTile: decision.action.type === 'DISCARD' ? decision.action.tile : undefined };
    const move = reviewPlay([decision], final, 0).moves[0];
    expect(move).toMatchObject({ dealtIn: true, verdict: 'mistake' });
    expect(move.why).toContain('Hana won on this tile');
    expect(move.story).toContain('1 Bamboo was the most efficient throw for your own hand. Then Hana won off it.');
    expect(move.story).toContain('**When someone looks close');
  });

  it('names the safer tile, never the tile that lost, as the better throw', () => {
    const { decision, state } = discardDecision(h => h[4]); // 1 Bamboo, the fastest throw
    const final = { ...state, winnerId: 'p1', isSelfDrawn: false, winningTile: decision.action.type === 'DISCARD' ? decision.action.tile : undefined };
    const review = reviewPlay([decision], final, 0);
    const move = review.moves[0];
    expect(move.verdict).toBe('mistake');
    expect(move.better).toBe('Discard 4 Bamboo');
    expect(move.story).toContain('4 Bamboo would have cost you some speed');
    expect(review.lowlights[0]).toMatch(/^Move 1: Discarded 1 Bamboo \(better: Discard 4 Bamboo\)/);
  });

  it('calls a deal-in bad luck when nothing in hand was safer', () => {
    const { decision, state } = discardDecision(h => h[4]);
    // Two more 1 Bamboo on the table: 3 of 4 in sight, as safe as anything held.
    const seen = { ...state, discardPile: [bam(1, 2), bam(1, 3)] };
    const d = { ...decision, state: seen };
    const final = { ...seen, winnerId: 'p1', isSelfDrawn: false, winningTile: decision.action.type === 'DISCARD' ? decision.action.tile : undefined };
    const move = reviewPlay([d], final, 0).moves[0];
    expect(move).toMatchObject({ dealtIn: true, verdict: 'ok' });
    expect(move.better).toBeUndefined();
    expect(move.story).toContain('Nothing in your hand was clearly safer: 3 of the 4 copies of 1 Bamboo were in sight');
  });

  it('scores a pass against the claim the tutor would make', () => {
    const tiles = [dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2), dot(2), dot(3), bam(5), bam(6),
      char(1), char(2), char(3), char(7), char(8), dot(9), dot(9, 2)];
    const state = makeGameState({
      players: [makePlayer({ id: 'me', name: 'You', hand: tiles }), ...rivals()],
      turnPhase: 'claim',
      currentPlayerIndex: 1,
      lastDiscardedTile: dragonTile(DragonTile.RED, 3),
      lastDiscardedBy: 'p1',
    });
    const claims = [{ playerId: 'me', claimType: 'pung' as const, priority: 2, tilesFromHand: [[tiles[0], tiles[1]]] }];
    const passed = reviewPlay([{ state, playerIndex: 0, action: { type: 'PASS' }, claims }], state, 0).moves[0];
    expect(passed).toMatchObject({ played: 'Passed on Red Dragon', better: 'Pung Red Dragon' });
    expect(passed.verdict).not.toBe('best');
    expect(passed.tags).toContain('missed-claim');
    expect(passed.story).toBe("Taking the Red Dragon would have finished a set with someone else's tile and moved you from 3 tiles from winning to 2 tiles from winning, without waiting for your own draw. A pung of it also scores 1 faan. **Claim when it gets you closer to winning.**");

    const took = reviewPlay([{ state, playerIndex: 0, action: { type: 'CLAIM', claimType: 'pung', tilesFromHand: claims[0].tilesFromHand[0] }, claims }], state, 0).moves[0];
    expect(took).toMatchObject({ played: 'Pung Red Dragon', verdict: 'best' });
  });

  it('ignores other players and moves with nothing to judge', () => {
    const { state } = discardDecision(h => h[0]);
    const review = reviewPlay([{ state, playerIndex: 1, action: { type: 'DISCARD', tile: windTile(WindTile.EAST) }, claims: [] }], state, 0);
    expect(review.moves).toHaveLength(0);
    expect(review.averageEfficiency).toBe(100);
  });
});

describe('compareThrows', () => {
  it('on a tie in speed, throws the tile whose pung would not score', () => {
    const north = windTile(WindTile.NORTH);
    const green = dragonTile(DragonTile.GREEN);
    const tiles = [dot(4), dot(4, 2), dot(7), north, bam(1), bam(4), bam(4, 2), bam(4, 3), bam(6), bam(7), bam(9), char(6), char(6, 2), green];
    const state = makeGameState({ players: [makePlayer({ id: 'me', name: 'You', hand: tiles }), ...rivals()] });
    const d: RecordedDecision = { state, playerIndex: 0, action: { type: 'DISCARD', tile: green }, claims: [] };
    const c = compareThrows(d, kindOf(green), kindOf(north))!;
    expect(c.better && kindOf(c.better.tile)).toBe(kindOf(north));
    expect(c.story).toContain('a pung of Green Dragon scores 1 faan and North Wind scores nothing, so North Wind was the one to let go');
  });
});
