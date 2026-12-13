import { describe, expect, it } from 'vitest';
import { getTutorAdvice } from '../tutor';
import { reviewPlay, type RecordedDecision } from '../playReview';
import { answerMoveQuestion } from '../askReview';
import { GamePhase, GameState, MeldInfo, Player } from '@/models/GameState';
import { Tile, WindTile } from '@/models/Tile';
import { bam, char, dot, makePlayer, windTile } from './testHelpers';

function makeGameState(o: Partial<GameState> & { players: Player[] }): GameState {
  return {
    id: 'safe', variant: 'hong-kong', phase: GamePhase.PLAYING, turnPhase: 'discard', currentPlayerIndex: 0,
    wall: [], deadWall: [], discardPile: [], playerDiscards: {}, pendingClaims: [], claimablePlayers: [],
    passedPlayers: [], prevailingWind: WindTile.EAST, finalScores: {}, createdAt: new Date(), turnHistory: [],
    turnTimeLimit: 20, ...o,
  };
}

// Lone North Wind and a 5 Character beside the 3 Character pair are equally fast
// throws. Mei has three sets out, one a pung of 5 Character, so every 5 Character
// is in sight while only one North Wind is.
const north = windTile(WindTile.NORTH);
const fiveChar = char(5);
const hand = [dot(4), dot(5), bam(4), bam(5), char(3), char(3, 2), fiveChar, north];
const melds: MeldInfo[] = [
  { type: 'pung', tiles: [windTile(WindTile.SOUTH), windTile(WindTile.SOUTH, 2), windTile(WindTile.SOUTH, 3)], isConcealed: false },
  { type: 'pung', tiles: [char(1), char(1, 2), char(1, 3)], isConcealed: false },
];
const meiMelds: MeldInfo[] = [
  { type: 'pung', tiles: [char(5, 2), char(5, 3), char(5, 4)], isConcealed: false },
  { type: 'chow', tiles: [dot(7), dot(8), dot(9)], isConcealed: false },
  { type: 'chow', tiles: [bam(1), bam(2), bam(3)], isConcealed: false },
];
const state = makeGameState({
  players: [
    makePlayer({ id: 'me', name: 'You', hand, melds }),
    makePlayer({ id: 'mei', name: 'Mei', hand: [dot(1), dot(1, 2), dot(2), dot(3)], melds: meiMelds }),
  ],
  wall: Array.from({ length: 40 }, (_, i) => dot(6, i + 10)),
});

const decision = (tile: Tile): RecordedDecision => ({ state, playerIndex: 0, action: { type: 'DISCARD', tile }, claims: [] });
const dealtInOn = (tile: Tile): GameState => ({ ...state, phase: GamePhase.FINISHED, winnerId: 'mei', winningTile: tile, isSelfDrawn: false });
const finishedQuietly: GameState = { ...state, phase: GamePhase.FINISHED };

describe('the safe throw when someone looks close', () => {
  it('the hint throws the safest tile that keeps the hand just as fast', () => {
    const advice = getTutorAdvice(state, 0)!;
    expect(advice.suggestedTileId).toBe(fiveChar.id);
    expect(advice.message).toBe('Discard 5 Character. Mei looks close to winning, and all 4 copies of 5 Character are in sight against 1 of North Wind. It keeps you just as close to winning, and fewer players can be waiting on it.');
    expect(advice.lesson).toBe('When someone looks close, throw tiles that are already showing.');
    expect(advice.details).toContain('North Wind is just as fast, but fewer of its copies are in sight.');
    expect(advice.options?.find(o => o.best)?.label).toBe('Discard 5 Character');
  });

  it('the review calls following that hint the best move', () => {
    const [move] = reviewPlay([decision(fiveChar)], finishedQuietly, 0).moves;
    expect(move.verdict).toBe('best');
    expect(move.better).toBeUndefined();
    expect(move.why).toMatch(/^Safe throw\. Mei looks close/);
  });

  it('the review marks the faster, less safe throw down and names the safe one', () => {
    const [move] = reviewPlay([decision(north)], finishedQuietly, 0).moves;
    expect(move.verdict).toBe('good');
    expect(move.better).toBe('Discard 5 Character');
  });

  it('dealing in with the less safe throw is a mistake, and push-back gets the safety argument', () => {
    const review = reviewPlay([decision(north)], dealtInOn(north), 0);
    expect(review.moves[0].verdict).toBe('mistake');
    expect(review.moves[0].better).toBe('Discard 5 Character');
    // The story names the same tile as "Better", never a third one.
    expect(review.moves[0].story).toMatch(/^North Wind was a fast throw for your own hand\. Then Mei won off it\./);
    expect(review.moves[0].story).toContain('5 Character kept you just as close to winning, and with all 4 of its copies already in sight');
    const ctx = { review, finalState: dealtInOn(north), playerIndex: 0, win: null };
    expect(answerMoveQuestion(1, 'I think North Wind was fine', ctx)[0]).toMatch(/^\*\*The review stands\.\*\* North Wind was fine for your own hand/);
    expect(answerMoveQuestion(1, 'why not 5 character', ctx).join(' ')).toMatch(/all 4 copies of 5 Character were in sight against 1 of North Wind/);
  });

  it('following the safe hint and still dealing in is bad luck, not a mistake', () => {
    const [move] = reviewPlay([decision(fiveChar)], dealtInOn(fiveChar), 0).moves;
    expect(move.verdict).not.toBe('mistake');
  });

  it('push-back on the less safe throw without a deal-in gets the safety argument', () => {
    const review = reviewPlay([decision(north)], finishedQuietly, 0);
    const ctx = { review, finalState: finishedQuietly, playerIndex: 0, win: null };
    const lines = answerMoveQuestion(1, 'I think North Wind was fine', ctx);
    expect(lines[0]).toBe('**The review stands: 5 Character was the safer throw.**');
    expect(lines[1]).toContain('all 4 copies of 5 Character were in sight against 1 of North Wind');
  });
});
