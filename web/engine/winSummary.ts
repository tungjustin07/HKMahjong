/**
 * The finished winning hand, split into its sets and pair, with a few lines
 * on how it won: where the winning tile came from and what it completed.
 */

import { GameState, MeldInfo } from '@/models/GameState';
import { Tile, TileType } from '@/models/Tile';
import { tileLabel } from './efficiency';
import { findDecompositionsWithMelds } from './winDetection';

export type WinGroupKind = 'run' | 'pung' | 'kong' | 'pair' | 'orphans';

export interface WinGroup {
  kind: WinGroupKind;
  tiles: Tile[];
  /** Taken from a discard (or a declared kong) and shown on the table before the win. */
  shown: boolean;
  /** Holds the winning tile. */
  winning: boolean;
}

export interface WinSummary {
  /** "You" or the winner's name. */
  winner: string;
  groups: WinGroup[];
  /** Plain-words lines, `**bold**` for the key fact. */
  lines: string[];
  winningTileId?: string;
}

const KIND: Record<MeldInfo['type'], WinGroupKind> = { chow: 'run', pung: 'pung', kong: 'kong', pair: 'pair' };
const NAME: Record<WinGroupKind, string> = { run: 'run', pung: 'pung', kong: 'kong', pair: 'pair', orphans: 'set' };

function groupName(g: WinGroup): string {
  if (g.kind === 'run') {
    const nums = g.tiles.map(t => t.number ?? 0).sort((a, b) => a - b);
    return `${nums.join('-')} ${tileLabel(g.tiles[0]).replace(/^\d+ /, '')} run`;
  }
  return `${tileLabel(g.tiles[0])} ${NAME[g.kind]}`;
}

function countWords(groups: WinGroup[]): string {
  const sets = groups.filter(g => g.kind !== 'pair');
  const parts = (['run', 'pung', 'kong'] as const)
    .map(kind => [kind, sets.filter(g => g.kind === kind).length] as const)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${kind}${n > 1 ? 's' : ''}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `${list}, plus a pair`;
}

/** Null for a draw, or when the hand can't be split (it always can after a legal win). */
export function summarizeWin(state: GameState, humanPlayerId: string): WinSummary | null {
  const winnerIndex = state.players.findIndex(p => p.id === state.winnerId);
  if (winnerIndex < 0) return null;
  const player = state.players[winnerIndex];
  const you = player.id === humanPlayerId;
  const winner = you ? 'You' : player.name;
  const winTile = state.winningTile;
  const concealed = player.hand.filter(t => t.type !== TileType.BONUS);

  const decompositions = findDecompositionsWithMelds(concealed, player.melds);
  const standard = decompositions.find(d => d.pair.length === 2);
  const sevenPairs = decompositions.find(d => d.melds.length === 7);
  const isWinning = (tiles: Tile[]) => !!winTile && tiles.some(t => t.id === winTile.id);
  const shownSet = new Set(player.melds);

  let groups: WinGroup[];
  let shape: string;
  if (standard) {
    groups = [
      ...standard.melds.map(m => ({
        kind: KIND[m.type], tiles: m.tiles, shown: shownSet.has(m), winning: !shownSet.has(m) && isWinning(m.tiles),
      })),
      { kind: 'pair' as const, tiles: standard.pair, shown: false, winning: isWinning(standard.pair) },
    ];
    shape = `**4 sets and a pair**: ${countWords(groups)}. That is the shape every standard winning hand needs.`;
  } else if (sevenPairs) {
    groups = sevenPairs.melds.map(m => ({ kind: 'pair' as const, tiles: m.tiles, shown: false, winning: isWinning(m.tiles) }));
    shape = '**Seven Pairs**: a special hand of 7 different pairs instead of 4 sets and a pair.';
  } else if (decompositions.length) {
    groups = [{ kind: 'orphans', tiles: concealed, shown: false, winning: true }];
    shape = '**Thirteen Orphans**: one of every 1, 9, wind and dragon, plus a second copy of one of them. A limit hand.';
  } else {
    return null;
  }

  const lines = [shape];
  const won = groups.find(g => g.winning);
  if (winTile) {
    const tile = tileLabel(winTile);
    const what = won && won.kind !== 'orphans' ? `, finishing the **${groupName(won)}**` : '';
    if (state.isSelfDrawn) {
      lines.push(`${winner} drew the ${tile} from the wall${what}. A win on your own draw is called self-drawn.`);
    } else {
      const from = state.players.find(p => p.id === state.lastDiscardedBy);
      const fromName = from ? (from.id === humanPlayerId ? 'your' : `${from.name}'s`) : "an opponent's";
      const how = state.winMethod === 'robKong' ? `took the ${tile} from ${fromName} kong (robbing the kong)` : `won on ${fromName} discard of ${tile}`;
      lines.push(`${winner} ${how}${what}.`);
      const leftIndex = (winnerIndex + state.players.length - 1) % state.players.length;
      if (won?.kind === 'run' && from && state.players.indexOf(from) !== leftIndex) {
        lines.push('A run can normally only be claimed from the player on your left, but a tile that **wins** the hand can be taken from anyone, even to finish a run.');
      }
    }
  }
  if (groups.some(g => g.shown)) {
    lines.push('Sets marked "shown" were claimed or declared earlier and laid face up; the rest stayed hidden in the hand until the win.');
  }
  return { winner, groups, lines, ...(winTile ? { winningTileId: winTile.id } : {}) };
}
