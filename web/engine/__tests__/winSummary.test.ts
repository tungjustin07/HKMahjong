import { describe, expect, it } from 'vitest';
import { summarizeWin } from '../winSummary';
import { GamePhase, GameState, Player } from '@/models/GameState';
import { DragonTile, Tile, WindTile } from '@/models/Tile';
import { bam, char, dot, dragonTile, makePlayer } from './testHelpers';

function finished(players: Player[], overrides: Partial<GameState>): GameState {
  return {
    id: 'win', players, variant: 'hong-kong', phase: GamePhase.FINISHED, turnPhase: 'discard', currentPlayerIndex: 0,
    wall: [], deadWall: [], discardPile: [], playerDiscards: {}, pendingClaims: [], claimablePlayers: [],
    passedPlayers: [], prevailingWind: WindTile.EAST, finalScores: {}, createdAt: new Date(),
    turnHistory: [], turnTimeLimit: 20, minFaan: 0, ...overrides,
  };
}

const others = () => [
  makePlayer({ id: 'p1', name: 'Mei', hand: [] }),
  makePlayer({ id: 'p2', name: 'Hana', hand: [] }),
  makePlayer({ id: 'p3', name: 'Yuki', hand: [] }),
];

describe('summarizeWin', () => {
  it('splits a discard win into sets and a pair and says a winning tile can finish a run from anyone', () => {
    const winTile = dot(6, 2);
    const hand: Tile[] = [dot(4), dot(5), winTile, bam(1), bam(2), bam(3), char(7), char(7, 2), char(7, 3),
      bam(9), bam(9, 2), bam(9, 3), dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2)];
    // You sit at 0; your left is Yuki (3). Hana (2) threw the winning tile.
    const state = finished([makePlayer({ id: 'me', name: 'You', hand }), ...others()],
      { winnerId: 'me', winningTile: winTile, isSelfDrawn: false, lastDiscardedBy: 'p2', winMethod: 'discard' });
    const s = summarizeWin(state, 'me')!;

    expect(s.winner).toBe('You');
    expect(s.groups.map(g => g.kind).sort()).toEqual(['pair', 'pung', 'pung', 'run', 'run']);
    expect(s.groups.filter(g => g.winning)).toHaveLength(1);
    expect(s.winningTileId).toBe(winTile.id);
    expect(s.lines[0]).toBe('**4 sets and a pair**: 2 runs and 2 pungs, plus a pair. That is the shape every standard winning hand needs.');
    expect(s.lines[1]).toBe("You won on Hana's discard of 6 Dot, finishing the **4-5-6 Dot run**.");
    expect(s.lines[2]).toMatch(/a tile that \*\*wins\*\* the hand can be taken from anyone, even to finish a run/);
  });

  it('marks shown sets and tells a self-drawn win', () => {
    const claimed = { tiles: [char(2), char(3), char(4)], type: 'chow' as const, isConcealed: false };
    const winTile = dragonTile(DragonTile.GREEN, 2);
    const hand: Tile[] = [dot(1), dot(1, 2), dot(1, 3), bam(5), bam(6), bam(7), dot(7), dot(8), dot(9),
      dragonTile(DragonTile.GREEN), winTile];
    const state = finished([...others(), makePlayer({ id: 'p4', name: 'Bo', hand, melds: [claimed] })],
      { winnerId: 'p4', winningTile: winTile, isSelfDrawn: true, winMethod: 'selfDraw' });
    const s = summarizeWin(state, 'me')!;

    expect(s.winner).toBe('Bo');
    expect(s.groups.find(g => g.shown)?.kind).toBe('run');
    expect(s.groups.find(g => g.winning)?.kind).toBe('pair');
    expect(s.lines[1]).toBe('Bo drew the Green Dragon from the wall, finishing the **Green Dragon pair**. A win on your own draw is called self-drawn.');
    expect(s.lines[2]).toMatch(/^Sets marked "shown"/);
  });

  it('names Seven Pairs', () => {
    const hand: Tile[] = [dot(1), dot(1, 2), dot(4), dot(4, 2), bam(2), bam(2, 2), bam(8), bam(8, 2),
      char(5), char(5, 2), char(9), char(9, 2), dragonTile(DragonTile.WHITE), dragonTile(DragonTile.WHITE, 2)];
    const state = finished([makePlayer({ id: 'me', name: 'You', hand }), ...others()],
      { winnerId: 'me', winningTile: hand[13], isSelfDrawn: true });
    const s = summarizeWin(state, 'me')!;
    expect(s.groups).toHaveLength(7);
    expect(s.lines[0]).toMatch(/^\*\*Seven Pairs\*\*/);
  });

  it('has nothing to show for a draw', () => {
    expect(summarizeWin(finished([makePlayer({ id: 'me', name: 'You', hand: [] }), ...others()], {}), 'me')).toBeNull();
  });
});
