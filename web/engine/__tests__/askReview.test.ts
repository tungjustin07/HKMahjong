import { describe, expect, it } from 'vitest';
import { answerReviewQuestion, reviewQuestions, type ReviewAskContext } from '../askReview';
import { reviewPlay, type RecordedDecision } from '../playReview';
import { GamePhase, GameState, Player } from '@/models/GameState';
import { DragonTile, Tile, WindTile } from '@/models/Tile';
import { bam, char, dot, dragonTile, makePlayer } from './testHelpers';

function makeGameState(players: Player[], overrides: Partial<GameState> = {}): GameState {
  return {
    id: 'ask-review', players, variant: 'hong-kong', phase: GamePhase.PLAYING, turnPhase: 'discard', currentPlayerIndex: 0,
    wall: [], deadWall: [], discardPile: [], playerDiscards: {}, pendingClaims: [], claimablePlayers: [],
    passedPlayers: [], prevailingWind: WindTile.EAST, finalScores: {}, createdAt: new Date(),
    turnHistory: [], turnTimeLimit: 20, minFaan: 0, ...overrides,
  };
}

// The same two-away hand as the play review tests: 1 or 9 Bamboo are the fastest throws.
const hand = (): Tile[] => [
  dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
  bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN),
];

function context(): ReviewAskContext {
  const tiles = hand();
  const rivals = [makePlayer({ id: 'p1', name: 'Mei', hand: [] }), makePlayer({ id: 'p2', name: 'Hana', hand: [] }), makePlayer({ id: 'p3', name: 'Yuki', hand: [] })];
  const state = makeGameState([makePlayer({ id: 'me', name: 'You', hand: tiles }), ...rivals]);
  const decisions: RecordedDecision[] = [
    { state, playerIndex: 0, action: { type: 'DISCARD', tile: tiles[3] }, claims: [] }, // 9 Dot
    { state, playerIndex: 0, action: { type: 'DISCARD', tile: tiles[4] }, claims: [] }, // 1 Bamboo, which Mei wins on
  ];
  const finalState = { ...state, phase: GamePhase.FINISHED, winnerId: 'p1', isSelfDrawn: false, winningTile: tiles[4], lastDiscardedBy: 'me' };
  const win = { winner: 'Mei', groups: [], lines: ['**4 sets and a pair**: 4 runs, plus a pair.', "Mei won on your discard of 1 Bamboo, finishing the **1-2-3 Bamboo run**."] };
  return { review: reviewPlay(decisions, finalState, 0), finalState, playerIndex: 0, win };
}

describe('answerReviewQuestion', () => {
  it('explains a move asked about by number', () => {
    const lines = answerReviewQuestion('Why was move 2 a mistake?', context());
    expect(lines[0]).toBe('**Move 2: Discarded 1 Bamboo** (a mistake, and it lost the hand), with 0 tiles left in the wall.');
    expect(lines[1]).toBe('Better: Discard 4 Bamboo.');
    expect(lines[2]).toContain('Then Mei won off it.');
  });

  it('replays the position when a tile is named with the move', () => {
    const lines = answerReviewQuestion('What if I threw 9 Bamboo at move 2?', context());
    expect(lines).toContain('**At that moment:**');
    const replay = lines.slice(lines.indexOf('**At that moment:**') + 1).join(' ');
    // Compared with the tile actually thrown (1 Bamboo), not the hint's runner-up.
    expect(replay).toMatch(/\*\*Throw 9 Bamboo\*\*/);
    expect(replay).toMatch(/\*\*Throw 1 Bamboo\*\*/);
  });

  it('compares the named tile with the one thrown, even when the hint also picked it', () => {
    // Move 1 threw 9 Dot; 1 Bamboo was the hint's own pick.
    const replay = answerReviewQuestion('what if I threw 1 bamboo at move 1', context()).join(' ');
    expect(replay).toMatch(/\*\*Throw 1 Bamboo\*\*/);
    expect(replay).toMatch(/\*\*Throw 9 Dot\*\*/);
  });

  it('says when there is no such move', () => {
    expect(answerReviewQuestion('move 9?', context())).toEqual(['There\'s no move 9: you made 2 moves this hand, numbered in the play-by-play.']);
  });

  it('tells how the hand was won', () => {
    expect(answerReviewQuestion('How did Mei win?', context())[1]).toMatch(/^Mei won on your discard of 1 Bamboo/);
  });

  it('leads the worst moves with the one that lost the hand', () => {
    expect(answerReviewQuestion('what was my worst move', context())[0]).toMatch(/^\*\*Move 2: Discarded 1 Bamboo\*\*/);
  });

  it('finds the moves that involved a tile', () => {
    expect(answerReviewQuestion('when did I throw 9 dot?', context())[0]).toMatch(/^\*\*Move 1: Discarded 9 Dot\*\* \(/);
    expect(answerReviewQuestion('what about the red dragon', context())).toEqual(['You never threw, claimed or passed on Red Dragon this hand.']);
  });

  it('points to what it can answer when it cannot', () => {
    expect(answerReviewQuestion('hello', context())[0]).toMatch(/^Ask about a move by its number/);
  });
});

describe('reviewQuestions', () => {
  it('offers the winner, the costly move and its alternative', () => {
    expect(reviewQuestions(context())).toEqual([
      'How did Mei win?',
      'Why was move 2 a mistake?',
      'What if I threw 4 Bamboo at move 2?',
      'When was I closest to winning?',
    ]);
  });
});
