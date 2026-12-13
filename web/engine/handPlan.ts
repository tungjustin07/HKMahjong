/**
 * A route to a win from 13 tiles: which groups are finished, which pieces
 * still need one tile (and how many copies of that tile are out there), which
 * pair is the eyes, and which tiles are spare. The split chosen is the one
 * with the fewest tiles from winning; on a tie, the one most copies complete.
 * Standard hands only (four sets and a pair).
 */
import type { Tile } from '@/models/Tile';
import { countsOf, prototypeOf, shantenFromCounts } from './efficiency';

export type PieceKind = 'set' | 'pair' | 'run' | 'gap';

export interface Piece {
  kind: PieceKind;
  /** Tile kinds in the piece, low to high. */
  kinds: number[];
  /** Tile kinds that finish it, with copies you can't see. */
  needs: { tile: Tile; left: number }[];
}

export interface HandPlan {
  /** Tiles from winning minus one (shanten), by this split. */
  shanten: number;
  /** What the engine's full count says, seven pairs included. */
  engineShanten: number;
  sets: Piece[];
  eyes?: Piece;
  /** Pieces that need one tile, the ones worth filling first. */
  partials: Piece[];
  /** Pieces past what the hand has room for. */
  extras: Piece[];
  spare: number[];
}

const suitOf = (k: number) => (k < 27 ? Math.floor(k / 9) : -1);
const sameSuit = (a: number, b: number) => b < 34 && suitOf(a) >= 0 && suitOf(a) === suitOf(b);

interface Split { sets: number[][]; partials: number[][]; spare: number[] }

function* splits(counts: number[], from: number, acc: Split): Generator<Split> {
  let i = from;
  while (i < 34 && counts[i] === 0) i++;
  if (i >= 34) { yield { sets: [...acc.sets], partials: [...acc.partials], spare: [...acc.spare] }; return; }
  const take = (kinds: number[], into: 'sets' | 'partials') => {
    kinds.forEach(k => counts[k]--);
    acc[into].push(kinds);
  };
  const undo = (kinds: number[], into: 'sets' | 'partials') => {
    kinds.forEach(k => counts[k]++);
    acc[into].pop();
  };
  const shapes: [number[], 'sets' | 'partials'][] = [];
  if (counts[i] >= 3) shapes.push([[i, i, i], 'sets']);
  if (sameSuit(i, i + 2) && counts[i + 1] && counts[i + 2]) shapes.push([[i, i + 1, i + 2], 'sets']);
  if (counts[i] >= 2) shapes.push([[i, i], 'partials']);
  if (sameSuit(i, i + 1) && counts[i + 1]) shapes.push([[i, i + 1], 'partials']);
  if (sameSuit(i, i + 2) && counts[i + 2]) shapes.push([[i, i + 2], 'partials']);
  for (const [kinds, into] of shapes) {
    take(kinds, into);
    yield* splits(counts, i, acc);
    undo(kinds, into);
  }
  counts[i]--;
  acc.spare.push(i);
  yield* splits(counts, i, acc);
  acc.spare.pop();
  counts[i]++;
}

function piece(kinds: number[], visible: number[]): Piece {
  const [a, b] = kinds;
  let finish: number[];
  if (kinds.length === 3) finish = [];
  else if (a === b) finish = [a];
  else if (b === a + 2) finish = [a + 1];
  else finish = [a - 1, b + 1].filter(k => k >= 0 && sameSuit(a, k));
  const kind: PieceKind = kinds.length === 3 ? 'set' : a === b ? 'pair' : b === a + 2 ? 'gap' : 'run';
  return { kind, kinds, needs: finish.map(k => ({ tile: prototypeOf(k), left: Math.max(4 - visible[k], 0) })) };
}

const live = (p: Piece) => p.needs.reduce((s, n) => s + n.left, 0);

/** The best route to a standard win for these concealed tiles. */
export function planHand(hand: Tile[], meldCount: number, visible: number[]): HandPlan {
  const counts = countsOf(hand);
  const engineShanten = shantenFromCounts([...counts], meldCount);
  let best: { plan: HandPlan; score: number } | undefined;
  for (const split of splits([...counts], 0, { sets: [], partials: [], spare: [] })) {
    const blocks = meldCount + split.sets.length;
    if (blocks > 4) continue;
    const pairs = split.partials.map((p, i) => (p[0] === p[1] ? i : -1)).filter(i => i >= 0);
    for (const head of [-1, ...pairs]) {
      const rest = split.partials.filter((_, i) => i !== head).map(p => piece(p, visible))
        .sort((x, y) => live(y) - live(x));
      const room = 4 - blocks;
      const used = rest.slice(0, room);
      const shanten = 8 - 2 * blocks - used.length - (head >= 0 ? 1 : 0);
      // Same distance: keep a pair as eyes, then whichever split more copies complete.
      const score = -shanten * 1000 + (head >= 0 ? 500 : 0) + used.reduce((s, p) => s + live(p), 0);
      if (!best || score > best.score) {
        best = {
          score,
          plan: {
            shanten,
            engineShanten,
            sets: split.sets.map(s => piece(s, visible)),
            eyes: head >= 0 ? piece(split.partials[head], visible) : undefined,
            partials: used,
            extras: rest.slice(room),
            spare: split.spare,
          },
        };
      }
    }
  }
  return best!.plan;
}
