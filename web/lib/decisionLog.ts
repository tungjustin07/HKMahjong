/**
 * The player's moves in recent hands, kept for the post-hand review. Each
 * entry holds the table as it stood just before the move, because the turn
 * history logs discards but not draws and can't rebuild a hand.
 */

import type { GameState } from '@/models/GameState';
import type { GameAction } from '@/engine/types';
import type { RecordedDecision } from '@/engine/playReview';
import { getLegalClaims } from '@/engine/turnManager';

const KEEP_HANDS = 3;
const log = new Map<string, RecordedDecision[]>();

/** Record a move made by `playerId`. Automatic draws and passes with nothing to claim are skipped. */
export function recordMove(state: GameState, playerId: string, action: GameAction): void {
  if (action.type === 'DRAW') return;
  const playerIndex = state.players.findIndex(p => p.id === playerId);
  if (playerIndex === -1) return;
  const claims = state.turnPhase === 'claim' ? getLegalClaims(state, playerIndex) : [];
  if (action.type === 'PASS' && claims.length === 0) return;

  let moves = log.get(state.id);
  const lastWall = moves?.[moves.length - 1]?.state.wall.length ?? Infinity;
  // A replayed seed reuses the hand id, and the wall only shrinks within a
  // hand: a bigger wall means a fresh deal, so start over rather than mix two hands.
  if (!moves || state.wall.length > lastWall) {
    moves = [];
    log.delete(state.id);
    log.set(state.id, moves);
    while (log.size > KEEP_HANDS) log.delete(log.keys().next().value as string);
  }
  moves.push({ state, playerIndex, action, claims });
}

export function movesFor(gameId: string): RecordedDecision[] {
  return log.get(gameId) ?? [];
}
