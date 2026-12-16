import { describe, expect, it } from 'vitest';
import { answerMoveQuestion, answerReviewQuestion, moveQuestions, reviewQuestions, type ReviewAskContext } from '../askReview';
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

  it('weighs a named tile against the one thrown, in words', () => {
    // Move 2 threw 1 Bamboo; 9 Bamboo was as fast. Mei won on the 1 Bamboo.
    const lines = answerReviewQuestion('What if I threw 9 Bamboo at move 2?', context());
    expect(lines[0]).toBe('**9 Bamboo would have been just as good.**');
    expect(lines[1]).toMatch(/^Throwing either left you 3 tiles from winning/);
    expect(lines[2]).toMatch(/^It was no safer, though: 1 of the 4 copies of 9 Bamboo were in sight against 1 of 1 Bamboo/);
  });

  it('says which throw was better when the named tile was faster', () => {
    // Move 1 threw 9 Dot; 1 Bamboo was the faster throw.
    const lines = answerReviewQuestion('what if I threw 1 bamboo at move 1', context());
    expect(lines[0]).toBe('**Yes: 1 Bamboo was the better throw.**');
    expect(lines[1]).toContain('Throwing 1 Bamboo would have left you 3 tiles from winning. Throwing 9 Dot left you 4 tiles from winning');
  });

  it('says so when the named tile was slower', () => {
    expect(answerMoveQuestion(1, 'why not 4 bamboo?', context())[0]).toBe('**No: 9 Dot was the better throw here.**');
  });

  it('says when the named tile was not in hand', () => {
    expect(answerMoveQuestion(1, 'why not red dragon?', context())[0]).toMatch(/^You didn't hold Red Dragon at move 1, so it wasn't a choice then\. You held: 4 Dot, /);
  });

  it('argues the verdict when the player pushes back', () => {
    const lines = answerMoveQuestion(1, 'I think 9 Dot was fine', context());
    expect(lines[0]).toBe('**The review stands: 1 Bamboo was the better throw.**');
    // Push-back gets the numbers recounted from the table, so the verdict can be checked.
    expect(lines[1]).toMatch(/^\*\*Recount from the table at that moment\.\*\* \d+ tiles were out of your sight/);
    expect(lines).toContainEqual(expect.stringMatching(/^Throw 9 Dot: 4 tiles from winning, \d+ tiles help, about \d+% on your next draw\.$/));
    expect(lines).toContainEqual(expect.stringMatching(/^Throw 1 Bamboo: 3 tiles from winning, /));
    expect(lines[lines.length - 1]).toBe('So 1 Bamboo was the better throw: it kept you a step closer to winning.');
  });

  it('recounts the live tiles when asked to check the numbers', () => {
    const lines = answerMoveQuestion(2, 'recount the tiles on the table', context());
    expect(lines[0]).toMatch(/^\*\*Recount from the table/);
    // Where the copies already in sight sit, tile by tile.
    expect(lines.join(' ')).toMatch(/ \d left \((\d discarded|\d in open sets|\d in your hand|none in sight)/);
  });

  it('explains, rather than agrees, when asked why about the tile thrown', () => {
    expect(answerMoveQuestion(1, 'Why 9 Dot?', context())[0]).toMatch(/^\*\*Move 1: Discarded 9 Dot\*\*/);
  });

  it('defends a deal-in on its safety, not its speed', () => {
    expect(answerMoveQuestion(2, "that wasn't a mistake", context())[0]).toMatch(/^\*\*The review stands\.\*\* 1 Bamboo was fine for your own hand, but it won the hand for someone else\./);
  });

  it('explains without odds unless asked to check the numbers', () => {
    const ctx = context();
    const questions = ['why?', 'why is this a mistake?', 'what happened here'];
    for (const n of [1, 2]) for (const q of questions) {
      expect(answerMoveQuestion(n, q, ctx).join(' '), `move ${n}: ${q}`).not.toMatch(/%/);
    }
  });

  it('offers questions and push-back for each move', () => {
    const ctx = context();
    expect(moveQuestions(ctx.review.moves[0], ctx)).toEqual(['Why is this a mistake?', 'I think 9 Dot was fine', 'Why 1 Bamboo?', 'Recount the tiles']);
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
