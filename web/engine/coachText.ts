/**
 * Plain-English explanations shared by the live tutor and the post-hand
 * review. The numbers come from efficiency.ts; nothing here picks a move.
 */

import { DragonTile, Tile, TileSuit, TileType, WindTile } from '@/models/Tile';
import {
  AcceptedKind,
  ClaimChoice,
  Position,
  countsOf,
  honorFaan,
  kindOf,
  tileLabel,
} from './efficiency';

const SUIT_WORD: Partial<Record<TileSuit, string>> = {
  [TileSuit.BAMBOO]: 'Bamboo',
  [TileSuit.CHARACTER]: 'Character',
  [TileSuit.DOT]: 'Dot',
};

const SUIT_ORDER: Partial<Record<TileSuit, number>> = {
  [TileSuit.DOT]: 0, [TileSuit.BAMBOO]: 1, [TileSuit.CHARACTER]: 2, [TileSuit.WIND]: 3, [TileSuit.DRAGON]: 4,
};
const HONOR_ORDER: string[] = [
  WindTile.EAST, WindTile.SOUTH, WindTile.WEST, WindTile.NORTH, DragonTile.RED, DragonTile.GREEN, DragonTile.WHITE,
];
const rank = (t: Tile) => t.number ?? HONOR_ORDER.indexOf(t.wind ?? t.dragon ?? '');

/** Rack order: Dot, Bamboo, Character, winds, dragons, each low to high. */
export function compareTiles(a: Tile, b: Tile): number {
  return (SUIT_ORDER[a.suit] ?? 5) - (SUIT_ORDER[b.suit] ?? 5) || rank(a) - rank(b);
}

const inRackOrder = (kinds: AcceptedKind[]) => [...kinds].sort((a, b) => compareTiles(a.tile, b.tile));

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a", "a or b", "a, b or c" */
export function joinOr(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** Distance as the fewest good tiles still needed to win: shanten + 1. */
export function awayText(shanten: number): string {
  if (shanten < 0) return 'a winning hand';
  if (shanten === 0) return '1 tile from winning (ready)';
  return `${shanten + 1} tiles from winning`;
}

/** The compact form, for tables and comparisons. */
export function awayShort(shanten: number): string {
  if (shanten < 0) return 'complete';
  if (shanten === 0) return '1 tile (ready)';
  return `${shanten + 1} tiles`;
}

/** "3 Bamboo, 6 Dot (4 left of each)" or "5 Bamboo (4 left), 8 Dot (2 left)" */
export function helpfulList(kinds: AcceptedKind[], max = 6): string {
  const shown = inRackOrder(kinds.slice(0, max));
  const same = shown.every(k => k.left === shown[0].left);
  let text = same
    ? `${shown.map(k => tileLabel(k.tile)).join(', ')} (${shown[0]?.left ?? 0} left${shown.length > 1 ? ' of each' : ''})`
    : shown.map(k => `${tileLabel(k.tile)} (${k.left} left)`).join(', ');
  const rest = kinds.length - shown.length;
  if (rest > 0) text += ` + ${rest} more kind${rest > 1 ? 's' : ''}`;
  return text;
}

/** Names only, for a table cell. */
export function helpfulNames(kinds: AcceptedKind[], max = 6): string {
  const rest = kinds.length - max;
  return inRackOrder(kinds.slice(0, max)).map(k => tileLabel(k.tile)).join(', ') + (rest > 0 ? ` +${rest} more` : '');
}

function copiesHeld(tile: Tile, hand: Tile[]): number {
  return countsOf(hand)[kindOf(tile)] ?? 0;
}

const withArticle = (n: number) => (n === 8 ? `an ${n}` : `a ${n}`);

/** The partial run a suited tile belongs to, and what finishes it. */
/** "3 left" or "none left": copies of a kind not yet in sight on the table or in your hand. */
function leftText(n: number): string {
  return n > 0 ? `${n} left` : 'none left';
}

function partialRun(tile: Tile, hand: Tile[], visible: number[]): { name: string; ways: string } | null {
  if (tile.number === undefined) return null;
  const n = tile.number;
  const suit = SUIT_WORD[tile.suit] ?? '';
  const has = (m: number) => hand.some(t => t.suit === tile.suit && t.number === m);
  // Copies of the same suit at number m that nobody has shown yet.
  const live = (m: number) => {
    const k = kindOf({ ...tile, number: m } as Tile);
    return Math.max(4 - (visible[k] ?? 0), 0);
  };

  const adjacent = [n - 1, n + 1].find(has);
  if (adjacent !== undefined) {
    const lo = Math.min(n, adjacent);
    const hi = lo + 1;
    const needs = [lo - 1, hi + 1].filter(m => m >= 1 && m <= 9);
    const total = needs.reduce((sum, m) => sum + live(m), 0);
    return {
      name: `${lo}-${hi} ${suit}`,
      ways: needs.length === 2
        ? `${withArticle(needs[0])} (${leftText(live(needs[0]))}) or ${withArticle(needs[1])} (${leftText(live(needs[1]))}) finishes the run (two ways in, ${total} copies in all${total <= 4 ? ', weaker than it looks' : ''})`
        : `only ${withArticle(needs[0])} (${leftText(live(needs[0]))}) finishes the run (one way in, because it sits at the edge)`,
    };
  }
  const gap = [n - 2, n + 2].find(has);
  if (gap !== undefined) {
    const lo = Math.min(n, gap);
    return {
      name: `${lo}-${lo + 2} ${suit}`,
      ways: `only ${withArticle(lo + 1)} (${leftText(live(lo + 1))}) finishes the run (one way in, the middle)`,
    };
  }
  return null;
}

export interface TileRole {
  /** Fits after "Discard X: ", e.g. "it breaks up your 6-7 Bamboo". */
  short: string;
  /** A sentence or two on what the tile does in this hand. */
  long: string;
  /** Throwing it breaks a pair, a set or a partial run. */
  breaks: boolean;
  /** The rule of thumb behind throwing it, for a beginner. */
  lesson: string;
}

type Seats = Pick<Position, 'visible' | 'seatWind' | 'prevailingWind'>;

/** What a tile contributes, so throwing it (or keeping it) can be explained. */
export function tileRole(tile: Tile, hand: Tile[], position: Seats): TileRole {
  const label = tileLabel(tile);
  const held = copiesHeld(tile, hand);
  const unseenCopies = Math.max(4 - (position.visible[kindOf(tile)] ?? 0), 0);

  if (held >= 3) {
    return {
      breaks: true,
      short: `it breaks your ${label} set`,
      lesson: 'Keep finished sets. Break one only when nothing else is left to throw.',
      long: `You hold ${held === 4 ? 'four' : 'three'} ${label}: a finished set. Throwing one turns it back into a pair.`,
    };
  }
  if (held === 2) {
    return {
      breaks: true,
      short: `it breaks your ${label} pair`,
      lesson: 'You need just one pair. Spare pairs are slow: they can only grow into a pung.',
      long: unseenCopies > 0
        ? `It's half of your ${label} pair. A pair can become a pung (${unseenCopies === 1 ? '1 copy' : `${unseenCopies} copies`} still unseen), and every winning hand needs one pair, so breaking one usually costs tiles.`
        : `It's half of your ${label} pair. Every other ${label} is already in sight, so it can never become a pung, but every winning hand still needs one pair.`,
    };
  }

  if (tile.type === TileType.HONOR) {
    const faan = honorFaan(tile, position);
    if (tile.suit === TileSuit.DRAGON) {
      return {
        breaks: false,
        short: "it's a lone dragon",
        lesson: 'A lone dragon only pays as a pung. Without a second copy, let it go early.',
        long: `Lone ${label}: a pung of it scores 1 faan, but you'd need 2 of the ${unseenCopies} copies you can't see, and honors can't be part of a run.`,
      };
    }
    if (faan > 0) {
      const isSeat = tile.wind === position.seatWind;
      const isRound = tile.wind === position.prevailingWind;
      const which = isSeat && isRound ? 'both your seat wind and the prevailing wind'
        : isSeat ? 'your seat wind' : 'the prevailing wind';
      return {
        breaks: false,
        short: `it's a lone ${isSeat ? 'seat wind' : 'prevailing wind'}`,
        lesson: 'Honors never make runs. A lone one is worth keeping only while a second copy is likely.',
        long: `Lone ${label}: it's ${which}, so a pung would score ${faan} faan, but you'd need 2 of the ${unseenCopies} copies you can't see.`,
      };
    }
    return {
      breaks: false,
      short: "it's a lone wind that scores nothing for you",
      lesson: "Throw lone winds that don't score for you first: they can't make runs.",
      long: `Lone ${label}: it isn't your seat wind (${capitalize(position.seatWind)}) or the prevailing wind (${capitalize(position.prevailingWind)}), so even a pung of it scores 0 faan, and winds can't be part of a run.`,
    };
  }

  const run = partialRun(tile, hand, position.visible);
  if (run) {
    return {
      breaks: true,
      short: `it breaks up your ${run.name}`,
      lesson: 'When every tile is useful, break the shape with the fewest ways to finish.',
      long: `${label} is part of your ${run.name}: ${run.ways}.`,
    };
  }
  const terminal = tile.number === 1 || tile.number === 9;
  return {
    breaks: false,
    short: 'it has no pair or run partner',
    lesson: terminal
      ? 'Throw lone 1s and 9s early: they can only join a run one way.'
      : 'Throw lone tiles first: a lone tile needs two more exact tiles to become a set.',
    long: `Lone ${label}: no second copy and nothing within 2 of it in ${SUIT_WORD[tile.suit] ?? 'its suit'}${terminal ? ', and a 1 or 9 can only grow a run in one direction' : ''}. It needs two more specific tiles before it's a set.`,
  };
}

export function claimLabel(choice: ClaimChoice, discarded: Tile): string {
  switch (choice.kind) {
    case 'pass': return 'Pass';
    case 'win': return 'Mahjong';
    case 'pung': return `Pung ${tileLabel(discarded)}`;
    case 'kong': return `Kong ${tileLabel(discarded)}`;
    case 'chow': {
      const nums = [...choice.tilesFromHand, discarded].map(t => t.number ?? 0).sort((a, b) => a - b);
      return `Chow ${nums.join('-')} ${SUIT_WORD[discarded.suit] ?? ''}`.trim();
    }
  }
}
