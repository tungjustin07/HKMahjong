/**
 * Tile efficiency for the tutor and the post-hand review: how far a hand is
 * from ready (shanten), which live tiles would move it closer (acceptance),
 * and the odds that the next draw is one of them.
 *
 * Ranking discards by acceptance evaluates a shanten number about 500 times
 * per decision. `calculateShanten` in winDetection brute-forces tenpai through
 * `canPlayerWin` on every call, so this module counts on a 34-slot array
 * instead. It accepts the same shapes as the win detector: four sets and a
 * pair, plus seven pairs and thirteen orphans while no meld is declared.
 */

import { Tile, TileSuit, TileType, WindTile, tileKey } from '@/models/Tile';
import { GameState, MeldInfo } from '@/models/GameState';
import { ALL_TILE_PROTOTYPES } from './winDetection';
import { countVisibleTiles } from './ai/aiUtils';
import { AvailableClaim, ClaimType } from './types';

const KINDS = 34;
/** Bamboo, Character and Dot 1-9 come first in ALL_TILE_PROTOTYPES. */
const SUITED_KINDS = 27;
/** Non-bonus tiles in a Hong Kong set: 34 kinds, 4 copies each. */
export const TOTAL_TILES = KINDS * 4;

const INDEX_BY_KEY = new Map<string, number>(
  ALL_TILE_PROTOTYPES.map((t, i) => [tileKey(t), i]),
);
const ORPHAN_KINDS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const IS_ORPHAN = new Set(ORPHAN_KINDS);

export function kindOf(tile: Tile): number {
  return INDEX_BY_KEY.get(tileKey(tile)) ?? -1;
}

export function prototypeOf(kind: number): Tile {
  return ALL_TILE_PROTOTYPES[kind];
}

export function countsOf(tiles: Tile[]): number[] {
  const counts = new Array<number>(KINDS).fill(0);
  for (const t of tiles) {
    if (t.type === TileType.BONUS) continue;
    const k = kindOf(t);
    if (k >= 0) counts[k]++;
  }
  return counts;
}

/* ── Shanten ─────────────────────────────────────────────────────────── */

function standardShanten(counts: number[], setsNeeded: number): number {
  const c = counts.slice();
  const memo = new Map<string, number>();

  // Tiles before `start` are already used up, so the counts from `start` on
  // plus the running tallies identify a state completely.
  const search = (start: number, sets: number, partials: number, pair: number): number => {
    let i = start;
    while (i < KINDS && c[i] === 0) i++;
    if (i === KINDS) {
      const s = Math.min(sets, setsNeeded);
      return 2 * setsNeeded - 2 * s - Math.min(partials, setsNeeded - s) - pair;
    }
    const key = `${i}|${sets}|${partials}|${pair}|${c.slice(i).join('')}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    let best = Infinity;
    const suited = i < SUITED_KINDS;
    const pos = i % 9;

    if (c[i] >= 3) {
      c[i] -= 3;
      best = Math.min(best, search(i, sets + 1, partials, pair));
      c[i] += 3;
    }
    if (suited && pos <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      best = Math.min(best, search(i, sets + 1, partials, pair));
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (pair === 0) best = Math.min(best, search(i, sets, partials, 1));
      best = Math.min(best, search(i, sets, partials + 1, pair));
      c[i] += 2;
    }
    if (suited && pos <= 7 && c[i + 1] > 0) {
      c[i]--; c[i + 1]--;
      best = Math.min(best, search(i, sets, partials + 1, pair));
      c[i]++; c[i + 1]++;
    }
    if (suited && pos <= 6 && c[i + 2] > 0) {
      c[i]--; c[i + 2]--;
      best = Math.min(best, search(i, sets, partials + 1, pair));
      c[i]++; c[i + 2]++;
    }
    c[i]--;
    best = Math.min(best, search(i, sets, partials, pair));
    c[i]++;

    memo.set(key, best);
    return best;
  };

  return search(0, 0, 0, 0);
}

/** Mirrors winDetection: four of a kind counts as two of the seven pairs. */
function sevenPairsShanten(counts: number[]): number {
  let pairs = 0;
  for (const n of counts) pairs += Math.floor(n / 2);
  return 6 - pairs;
}

function thirteenOrphansShanten(counts: number[]): number {
  let found = 0;
  let pair = 0;
  for (const k of ORPHAN_KINDS) {
    if (counts[k] >= 1) found++;
    if (counts[k] >= 2) pair = 1;
  }
  return 13 - found - pair;
}

/**
 * Tiles away from ready: 0 is ready (one tile from winning), -1 a complete
 * hand. `meldCount` counts declared sets, exposed or concealed kongs alike.
 */
export function shantenFromCounts(counts: number[], meldCount: number): number {
  const setsNeeded = Math.max(4 - meldCount, 0);
  let best = standardShanten(counts, setsNeeded);
  if (meldCount === 0) {
    best = Math.min(best, sevenPairsShanten(counts), thirteenOrphansShanten(counts));
  }
  return best;
}

export function shantenOf(hand: Tile[], melds: MeldInfo[] = []): number {
  return shantenFromCounts(countsOf(hand), melds.length);
}

/* ── Acceptance ──────────────────────────────────────────────────────── */

export interface AcceptedKind {
  tile: Tile;
  /** Copies not yet visible to this player. */
  left: number;
}

export interface Acceptance {
  shanten: number;
  /** Unseen tiles that would lower the shanten if drawn. */
  tiles: number;
  kinds: AcceptedKind[];
}

/** A tile can only change the shape if it touches something already held. */
function couldHelp(counts: number[], k: number, meldCount: number): boolean {
  if (counts[k] > 0) return true;
  if (meldCount === 0 && IS_ORPHAN.has(k)) return true;
  if (k >= SUITED_KINDS) return false;
  const pos = k % 9;
  for (let d = -2; d <= 2; d++) {
    if (d === 0) continue;
    const p = pos + d;
    if (p >= 0 && p <= 8 && counts[k + d] > 0) return true;
  }
  return false;
}

export function acceptanceFromCounts(counts: number[], meldCount: number, visible: number[]): Acceptance {
  const shanten = shantenFromCounts(counts, meldCount);
  const kinds: AcceptedKind[] = [];
  let tiles = 0;
  for (let k = 0; k < KINDS; k++) {
    const left = 4 - visible[k];
    if (left <= 0 || !couldHelp(counts, k, meldCount)) continue;
    counts[k]++;
    const after = shantenFromCounts(counts, meldCount);
    counts[k]--;
    if (after < shanten) {
      kinds.push({ tile: ALL_TILE_PROTOTYPES[k], left });
      tiles += left;
    }
  }
  kinds.sort((a, b) => b.left - a.left);
  return { shanten, tiles, kinds };
}

/** For a ready hand: every kind that completes it, with the copies left. */
export function winningKinds(hand: Tile[], meldCount: number, visible: number[]): AcceptedKind[] {
  const counts = countsOf(hand);
  const wins: AcceptedKind[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (counts[k] >= 4) continue;
    counts[k]++;
    if (shantenFromCounts(counts, meldCount) === -1) {
      wins.push({ tile: ALL_TILE_PROTOTYPES[k], left: Math.max(4 - visible[k], 0) });
    }
    counts[k]--;
  }
  return wins;
}

/* ── Positions ───────────────────────────────────────────────────────── */

/** What one player can see when deciding: their tiles and every public tile. */
export interface Position {
  /** Concealed tiles, bonus tiles excluded. */
  hand: Tile[];
  melds: MeldInfo[];
  /** Copies of each kind this player can see, their own hand included. */
  visible: number[];
  seatWind: WindTile;
  prevailingWind: WindTile;
}

export function positionFromState(state: GameState, playerIndex: number): Position {
  const player = state.players[playerIndex];
  const visible = new Array<number>(KINDS).fill(0);
  countVisibleTiles(state, playerIndex).forEach((n, key) => {
    const k = INDEX_BY_KEY.get(key);
    if (k !== undefined) visible[k] = Math.min(4, n);
  });
  return {
    hand: player.hand.filter(t => t.type !== TileType.BONUS),
    melds: player.melds,
    visible,
    seatWind: player.seatWind,
    prevailingWind: state.prevailingWind as WindTile,
  };
}

/** Where the copies a player can see sit, per kind: the basis of every "N left" count. */
export interface SeenTiles {
  /** Your hand and your own concealed sets. */
  inHand: number[];
  discarded: number[];
  /** Everyone's exposed sets, yours included. */
  inSets: number[];
}

/** Splits what countVisibleTiles counts, so the tutor can show its arithmetic. */
export function seenTiles(state: GameState, playerIndex: number): SeenTiles {
  const inHand = new Array<number>(KINDS).fill(0);
  const discarded = new Array<number>(KINDS).fill(0);
  const inSets = new Array<number>(KINDS).fill(0);
  const add = (into: number[], t: Tile) => {
    const k = kindOf(t);
    if (k >= 0) into[k]++;
  };
  const me = state.players[playerIndex];
  me.hand.forEach(t => add(inHand, t));
  const handIds = new Set(me.hand.map(t => t.id));
  for (const meld of me.melds) {
    if (meld.isConcealed) meld.tiles.forEach(t => { if (!handIds.has(t.id)) add(inHand, t); });
  }
  state.discardPile.forEach(t => add(discarded, t));
  for (const p of state.players) {
    for (const meld of p.melds) if (!meld.isConcealed) meld.tiles.forEach(t => add(inSets, t));
  }
  return { inHand, discarded, inSets };
}

/** Tiles this player cannot see: the wall plus the other three hands. */
export function unseenCount(position: Position): number {
  return TOTAL_TILES - position.visible.reduce((a, b) => a + b, 0);
}

/** Chance, 0-100, that at least one of the next `draws` draws is a helpful tile. */
export function drawChance(helpful: number, unseen: number, draws = 1): number {
  if (helpful <= 0 || unseen <= 0) return 0;
  let miss = 1;
  for (let i = 0; i < draws; i++) {
    const pool = unseen - i;
    if (pool <= 0) break;
    miss *= Math.max(pool - helpful, 0) / pool;
  }
  return Math.round((1 - miss) * 100);
}

/** Faan a pung of this tile would score: dragons, your seat wind, the round wind. */
export function honorFaan(tile: Tile, position: Pick<Position, 'seatWind' | 'prevailingWind'>): number {
  if (tile.suit === TileSuit.DRAGON) return 1;
  if (tile.suit !== TileSuit.WIND) return 0;
  return (tile.wind === position.seatWind ? 1 : 0) + (tile.wind === position.prevailingWind ? 1 : 0);
}

/* ── Discards ────────────────────────────────────────────────────────── */

export interface DiscardOption extends Acceptance {
  /** The copy from the hand to throw. */
  tile: Tile;
  /** Faan a pung of this tile could score (kept as a tie-break). */
  faanValue: number;
  /** Chance, 0-100, that the next draw helps after this discard. */
  nextDraw: number;
}

/** Honors and terminals go before middle tiles when everything else is equal. */
function shapeOrder(tile: Tile): number {
  if (tile.type === TileType.HONOR) return 0;
  if (tile.number === 1 || tile.number === 9) return 1;
  if (tile.number === 2 || tile.number === 8) return 2;
  return 3;
}

/** A shape no live tile can improve is effectively one step further away. */
const effectiveShanten = (o: Acceptance) => o.shanten + (o.tiles === 0 ? 1 : 0);

export function compareDiscards(a: DiscardOption, b: DiscardOption): number {
  return effectiveShanten(a) - effectiveShanten(b)
    || b.tiles - a.tiles
    || a.faanValue - b.faanValue
    || shapeOrder(a.tile) - shapeOrder(b.tile);
}

/**
 * Every distinct discard from a hand that owes one, best first: fewest tiles
 * from ready, then most helpful tiles, then keep faan tiles, then throw
 * honors and terminals before middle tiles.
 */
export function analyzeDiscards(position: Position): DiscardOption[] {
  const counts = countsOf(position.hand);
  const unseen = unseenCount(position);
  const seen = new Set<number>();
  const options: DiscardOption[] = [];
  for (const tile of position.hand) {
    const k = kindOf(tile);
    if (k < 0 || seen.has(k)) continue;
    seen.add(k);
    counts[k]--;
    const acc = acceptanceFromCounts(counts, position.melds.length, position.visible);
    counts[k]++;
    options.push({
      ...acc,
      tile,
      faanValue: honorFaan(tile, position),
      nextDraw: drawChance(acc.tiles, unseen),
    });
  }
  return options.sort(compareDiscards);
}

/* ── Claims ──────────────────────────────────────────────────────────── */

export type ClaimChoiceKind = ClaimType | 'pass';

export interface ClaimChoice {
  kind: ClaimChoiceKind;
  /** Tiles taken from the hand to make the set (empty for pass and win). */
  tilesFromHand: Tile[];
  /** After the claim and its best follow-up discard; for pass, as things stand. */
  shanten: number;
  tiles: number;
  kinds: AcceptedKind[];
  nextDraw: number;
  /** The discard that follows a chow or pung. */
  followUp?: DiscardOption;
}

function withoutTiles(hand: Tile[], remove: Tile[]): Tile[] {
  const ids = new Set(remove.map(t => t.id));
  return hand.filter(t => !ids.has(t.id));
}

/**
 * Pass, and every legal way to claim `discarded`, measured the same way: how
 * far from ready you would be and how many tiles would help next.
 */
export function analyzeClaims(position: Position, discarded: Tile, claims: AvailableClaim[]): ClaimChoice[] {
  const unseen = unseenCount(position);
  const passAcc = acceptanceFromCounts(countsOf(position.hand), position.melds.length, position.visible);
  const choices: ClaimChoice[] = [{
    kind: 'pass',
    tilesFromHand: [],
    ...passAcc,
    nextDraw: drawChance(passAcc.tiles, unseen),
  }];

  for (const claim of claims) {
    if (claim.claimType === 'win') {
      choices.push({ kind: 'win', tilesFromHand: [], shanten: -1, tiles: 0, kinds: [], nextDraw: 0 });
      continue;
    }
    for (const fromHand of claim.tilesFromHand) {
      const hand = withoutTiles(position.hand, fromHand);
      const meld: MeldInfo = {
        type: claim.claimType,
        tiles: [...fromHand, discarded],
        isConcealed: false,
      };
      const after: Position = { ...position, hand, melds: [...position.melds, meld] };
      if (claim.claimType === 'kong') {
        // A kong draws a replacement tile instead of discarding straight away.
        const acc = acceptanceFromCounts(countsOf(hand), after.melds.length, position.visible);
        choices.push({ kind: 'kong', tilesFromHand: fromHand, ...acc, nextDraw: drawChance(acc.tiles, unseen) });
        continue;
      }
      const followUp = analyzeDiscards(after)[0];
      if (!followUp) continue;
      choices.push({
        kind: claim.claimType,
        tilesFromHand: fromHand,
        shanten: followUp.shanten,
        tiles: followUp.tiles,
        kinds: followUp.kinds,
        nextDraw: followUp.nextDraw,
        followUp,
      });
    }
  }
  return choices;
}

/* ── Names ───────────────────────────────────────────────────────────── */

const SUIT_NAMES: Partial<Record<TileSuit, string>> = {
  [TileSuit.BAMBOO]: 'Bamboo',
  [TileSuit.CHARACTER]: 'Character',
  [TileSuit.DOT]: 'Dot',
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "5 Bamboo", "East Wind", "Red Dragon": short enough to list several. */
export function tileLabel(tile: Tile): string {
  if (tile.number !== undefined && SUIT_NAMES[tile.suit]) return `${tile.number} ${SUIT_NAMES[tile.suit]}`;
  if (tile.wind) return `${capitalize(tile.wind)} Wind`;
  if (tile.dragon) return `${capitalize(tile.dragon)} Dragon`;
  return tile.nameEnglish;
}
