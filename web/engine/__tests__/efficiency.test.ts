import { describe, it, expect } from 'vitest';
import {
  analyzeClaims,
  analyzeDiscards,
  countsOf,
  drawChance,
  Position,
  shantenOf,
  tileLabel,
  unseenCount,
} from '../efficiency';
import { canPlayerWin, isTenpai } from '../winDetection';
import { createRng, shuffleInPlace } from '../rng';
import { TileFactory, DragonTile, Tile, WindTile } from '@/models/Tile';
import { bam, char, dot, dragonTile, windTile } from './testHelpers';

/** A position where the only visible tiles are the player's own. */
function ownTilesOnly(hand: Tile[], seatWind = WindTile.EAST, prevailingWind = WindTile.EAST): Position {
  return { hand, melds: [], visible: countsOf(hand), seatWind, prevailingWind };
}

const labels = (tiles: Tile[]) => tiles.map(tileLabel);

describe('shantenOf', () => {
  it('reads a complete hand as -1 and a ready hand as 0', () => {
    const ready = [bam(1), bam(2), bam(3), bam(4), bam(5), bam(6), bam(7), bam(8), bam(9), dot(1), dot(2), dot(3), char(1)];
    expect(shantenOf(ready)).toBe(0);
    expect(shantenOf([...ready, char(1, 2)])).toBe(-1);
  });

  it('counts two sets, two partials and no pair as two away', () => {
    const hand = [char(1), char(2), char(3), char(4), char(5), char(6), char(7), char(8), dot(1), dot(2), bam(5), bam(6), bam(9)];
    expect(shantenOf(hand)).toBe(2);
  });

  it('uses seven pairs and thirteen orphans only while nothing is declared', () => {
    const sixPairs = [dot(1), dot(1, 2), dot(4), dot(4, 2), bam(7), bam(7, 2), char(2), char(2, 2),
      windTile(WindTile.EAST), windTile(WindTile.EAST, 2), dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2), char(9)];
    expect(shantenOf(sixPairs)).toBe(0);
    const pung = { type: 'pung' as const, tiles: [bam(5), bam(5, 2), bam(5, 3)], isConcealed: false };
    expect(shantenOf(sixPairs.slice(0, 10), [pung])).toBeGreaterThan(0);
  });

  it('agrees with the win detector on random hands', () => {
    const rng = createRng('efficiency-agreement');
    const all = TileFactory.getAllTiles().filter(t => t.type !== 'bonus');
    for (let round = 0; round < 150; round++) {
      const wall = shuffleInPlace([...all], rng);
      const thirteen = wall.slice(0, 13);
      expect(shantenOf(thirteen) === 0).toBe(isTenpai(thirteen, []));
      const fourteen = wall.slice(0, 14);
      expect(shantenOf(fourteen) === -1).toBe(canPlayerWin(fourteen, []));
    }
  });

  it('calls every hand one tile short of a win ready', () => {
    const rng = createRng('efficiency-ready');
    const all = TileFactory.getAllTiles().filter(t => t.type !== 'bonus');
    let checked = 0;
    for (let round = 0; round < 400 && checked < 60; round++) {
      const wall = shuffleInPlace([...all], rng);
      // Build a winning hand from the shuffled wall: four sets and a pair.
      const hand: Tile[] = [];
      const pool = [...wall];
      const take = (pred: (t: Tile) => boolean) => {
        const i = pool.findIndex(pred);
        return i === -1 ? null : pool.splice(i, 1)[0];
      };
      for (let s = 0; s < 4; s++) {
        const first = pool[0];
        const group = [take(t => t === first)];
        const sameKind = (t: Tile) => t.suit === first.suit && t.number === first.number && t.wind === first.wind && t.dragon === first.dragon;
        if (first.number !== undefined && first.number <= 7 && rng() < 0.6) {
          group.push(take(t => t.suit === first.suit && t.number === first.number! + 1));
          group.push(take(t => t.suit === first.suit && t.number === first.number! + 2));
        } else {
          group.push(take(sameKind), take(sameKind));
        }
        if (group.some(t => !t)) break;
        hand.push(...(group as Tile[]));
      }
      const head = pool[0];
      const mate = pool.find((t, i) => i > 0 && t.suit === head.suit && t.number === head.number && t.wind === head.wind && t.dragon === head.dragon);
      if (hand.length !== 12 || !mate) continue;
      hand.push(head, mate);
      expect(canPlayerWin(hand, [])).toBe(true);
      expect(shantenOf(hand)).toBe(-1);
      for (let drop = 0; drop < hand.length; drop += 5) {
        const thirteen = hand.filter((_, i) => i !== drop);
        expect(shantenOf(thirteen)).toBe(0);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });
});

describe('analyzeDiscards', () => {
  it('throws the lone guest wind instead of breaking the Dot pair', () => {
    // Dealt in this hand's first turn: the old tutor suggested a 1 Dot.
    const hand = [dot(1), dot(1, 2), dot(2), dot(3), dot(7), bam(2), bam(4), bam(5),
      char(3), char(6), char(7), char(8), windTile(WindTile.SOUTH), dragonTile(DragonTile.RED)];
    const options = analyzeDiscards(ownTilesOnly(hand));
    const byLabel = Object.fromEntries(options.map(o => [tileLabel(o.tile), o]));

    expect(tileLabel(options[0].tile)).toBe('South Wind');
    expect(options[0]).toMatchObject({ shanten: 3, tiles: 78 });
    // Same efficiency, but a Red Dragon pung would score 1 faan, so it waits.
    expect(byLabel['Red Dragon']).toMatchObject({ shanten: 3, tiles: 78, faanValue: 1 });
    expect(byLabel['1 Dot']).toMatchObject({ shanten: 3, tiles: 69 });
  });

  it('keeps the 6-7 Bamboo two-sided shape', () => {
    // The old tutor suggested 6 Bamboo here, turning a 5-or-8 wait into a lone 8.
    const hand = [dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
      bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN)];
    const options = analyzeDiscards(ownTilesOnly(hand));
    const byLabel = Object.fromEntries(options.map(o => [tileLabel(o.tile), o]));

    expect(['1 Bamboo', '9 Bamboo']).toContain(tileLabel(options[0].tile));
    expect(options[0]).toMatchObject({ shanten: 2, tiles: 16 });
    expect(byLabel['6 Bamboo']).toMatchObject({ shanten: 2, tiles: 12 });
    expect(labels(options[0].kinds.map(k => k.tile))).toEqual(
      expect.arrayContaining(['5 Bamboo', '8 Bamboo', '8 Dot', '4 Dot', '6 Character']),
    );
  });

  it('counts only copies the player cannot see', () => {
    const hand = [dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
      bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN)];
    const position = ownTilesOnly(hand);
    position.visible[countsOf([bam(8)]).indexOf(1)] += 3; // three 8 Bamboo already thrown
    const best = analyzeDiscards(position)[0];
    expect(best.tiles).toBe(13);
    expect(unseenCount(position)).toBe(136 - 14 - 3);
  });
});

describe('analyzeClaims', () => {
  const redPung = (hand: Tile[]) => {
    const discarded = dragonTile(DragonTile.RED, 3);
    const position = ownTilesOnly(hand);
    position.visible[countsOf([discarded]).indexOf(1)] += 1;
    const choices = analyzeClaims(position, discarded, [{
      playerId: 'me', claimType: 'pung', priority: 2,
      tilesFromHand: [[hand[0], hand[1]]],
    }]);
    return { pass: choices.find(c => c.kind === 'pass')!, pung: choices.find(c => c.kind === 'pung')! };
  };

  it('moves a hand with a spare pair one step closer', () => {
    const { pass, pung } = redPung([dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2), dot(2), dot(3),
      bam(5), bam(6), char(1), char(2), char(3), char(7), char(8), dot(9), dot(9, 2)]);
    expect(pass.shanten).toBe(2);
    expect(pung.shanten).toBe(1);
    expect(pung.followUp).toBeDefined();
    // The 9 Dot pair becomes the head once the Red pair turns into a set.
    expect(tileLabel(pung.followUp!.tile)).not.toBe('9 Dot');
  });

  it('gains nothing from punging the only pair: it trades the head for a set', () => {
    const { pass, pung } = redPung([dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2), dot(2), dot(3),
      bam(5), bam(6), char(1), char(2), char(3), char(7), char(8), windTile(WindTile.NORTH), dot(9)]);
    expect(pung.shanten).toBe(pass.shanten);
  });
});

describe('drawChance', () => {
  it('turns helpful tiles into next-draw odds', () => {
    expect(drawChance(16, 84)).toBe(19);
    expect(drawChance(16, 84, 3)).toBeGreaterThan(45);
    expect(drawChance(0, 84)).toBe(0);
  });
});
