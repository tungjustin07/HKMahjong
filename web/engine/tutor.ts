/**
 * Tutor Engine: discard and claim advice ranked by tile efficiency (see
 * efficiency.ts), with the reasoning and the odds spelled out for a beginner.
 */

import { Tile, TileSuit, TileType } from '@/models/Tile';
import { GameState, MeldInfo } from '@/models/GameState';
import {
  AvailableClaim,
  DEFAULT_MIN_FAAN,
  TileClassification,
  TileColor,
  TutorAdvice,
  TutorOption,
} from './types';
import { canPlayerWin } from './winDetection';
import { calculateScore, flowerFans } from './scoring';
import { isOpponentDangerous } from './ai/aiUtils';
import {
  AcceptedKind,
  ClaimChoice,
  DiscardOption,
  Position,
  SeenTiles,
  analyzeClaims,
  analyzeDiscards,
  countsOf,
  drawChance,
  honorFaan,
  kindOf,
  positionFromState,
  prototypeOf,
  seenTiles,
  shantenFromCounts,
  tileLabel,
  unseenCount,
  winningKinds,
} from './efficiency';
import {
  awayShort,
  awayText,
  claimLabel,
  helpfulList,
  helpfulNames,
  joinOr,
  tileRole,
} from './coachText';

/**
 * Get the best move advice for the current player.
 */
export function getTutorAdvice(
  gameState: GameState,
  playerIndex: number,
  availableClaims: AvailableClaim[] = [],
): TutorAdvice | null {
  const player = gameState.players[playerIndex];

  // 1. Claim Phase Advice
  if (gameState.turnPhase === 'claim' && availableClaims.length > 0) {
    return buildClaimAdvice(gameState, playerIndex, availableClaims);
  }

  // 2. Discard Phase Advice
  if (gameState.turnPhase === 'discard' && gameState.currentPlayerIndex === playerIndex) {
    return buildDiscardAdvice(gameState, player.hand, playerIndex);
  }

  return null;
}

/* ── Faan ────────────────────────────────────────────────────────────── */

export function minFaanOf(state: GameState): number {
  return state.minFaan ?? DEFAULT_MIN_FAAN;
}

/** Faan a finished hand scores; the chicken-hand fallback counts as 0, as in the engine's minimum check. */
export function faanIfWon(
  hand: Tile[],
  position: Position,
  flowers: Tile[],
  winningTile: Tile,
  selfDrawn: boolean,
): number {
  const result = calculateScore(hand, position.melds, {
    winningTile,
    isSelfDrawn: selfDrawn,
    seatWind: position.seatWind,
    prevailingWind: position.prevailingWind,
    isConcealed: position.melds.every(m => m.isConcealed),
    flowers,
  });
  const chicken = result.fans.length === 1 && result.fans[0].name === 'Chicken Hand';
  return chicken ? 0 : result.totalFan;
}

export interface FaanPicture {
  /** Faan already certain: honor sets and flowers. */
  locked: number;
  lockedParts: string[];
  /** Patterns within reach, with what each would add. */
  chances: { text: string; faan: number }[];
}

const SUITS = [TileSuit.BAMBOO, TileSuit.CHARACTER, TileSuit.DOT];
const SUIT_NAME: Record<string, string> = { bamboo: 'Bamboo', character: 'Character', dot: 'Dot' };

/** A rough faan picture for explaining a plan. It isn't scoring: scoring.ts decides that. */
export function faanPicture(position: Position, flowers: Tile[]): FaanPicture {
  const lockedParts: string[] = [];
  let locked = 0;
  for (const fan of flowerFans(flowers, position.seatWind)) {
    locked += fan.fan;
    lockedParts.push(`${fan.name} ${fan.fan}`);
  }
  for (const meld of position.melds) {
    if (meld.type !== 'pung' && meld.type !== 'kong') continue;
    const faan = honorFaan(meld.tiles[0], position);
    if (faan > 0) {
      locked += faan;
      lockedParts.push(`${tileLabel(meld.tiles[0])} ${meld.type} ${faan}`);
    }
  }

  const counts = countsOf(position.hand);
  const chances: FaanPicture['chances'] = [];
  for (let k = 27; k < 34; k++) {
    if (counts[k] < 2) continue;
    const tile = prototypeOf(k);
    const faan = honorFaan(tile, position);
    if (faan === 0) continue;
    if (counts[k] >= 3) {
      locked += faan;
      lockedParts.push(`${tileLabel(tile)} set ${faan}`);
    } else {
      chances.push({ text: `${tileLabel(tile)} pair (${faan} faan as a pung)`, faan });
    }
  }

  const all = [...position.hand, ...position.melds.flatMap(m => m.tiles)].filter(t => t.type !== TileType.BONUS);
  const honors = all.filter(t => t.type === TileType.HONOR).length;
  for (const suit of SUITS) {
    const inSuit = all.filter(t => t.suit === suit).length;
    const off = all.length - inSuit - honors;
    if (inSuit < 7 || off > 4) continue;
    const name = SUIT_NAME[suit];
    if (off === 0 && honors === 0) {
      chances.push({ text: `Pure One Suit (7 faan): every tile is ${name}`, faan: 7 });
    } else {
      chances.push({
        text: off === 0
          ? `Mixed One Suit (3 faan): you're all ${name} and honors`
          : `Mixed One Suit (3 faan): swap out ${off} tile${off > 1 ? 's' : ''} that aren't ${name} or honors`,
        faan: 3,
      });
    }
  }

  const pungLike = position.melds.filter(m => m.type === 'pung' || m.type === 'kong').length
    + counts.filter(c => c >= 2).length;
  if (pungLike >= 4 && !position.melds.some(m => m.type === 'chow')) {
    chances.push({ text: `All Pungs (3 faan): you have ${pungLike} pairs and sets`, faan: 3 });
  }
  if (position.melds.every(m => m.isConcealed)) {
    chances.push({ text: 'Concealed Hand (1 faan) while you claim nothing', faan: 1 });
  }
  return { locked, lockedParts, chances };
}

/** The most faan the plan could plausibly reach, counting a self-drawn win. */
function faanReach(picture: FaanPicture): number {
  return picture.locked + picture.chances.reduce((sum, c) => sum + c.faan, 0) + 1;
}

export function faanSummary(picture: FaanPicture, minFaan: number): string {
  const locked = picture.locked > 0
    ? `Faan so far: ${picture.locked} (${picture.lockedParts.join(', ')}).`
    : 'Faan so far: none.';
  const need = minFaan > 0
    ? ` You need ${minFaan} to win, and a self-drawn win adds 1.`
    : ' This table has no faan minimum, so any complete hand wins.';
  const reach = picture.chances.length
    ? ` Within reach: ${picture.chances.map(c => c.text).join('; ')}.`
    : '';
  return `${locked}${need}${reach}`;
}

/* ── Odds ────────────────────────────────────────────────────────────── */

interface Odds {
  unseen: number;
  wall: number;
  /** Your draws left, roughly: you draw every fourth tile off the wall. */
  drawsLeft: number;
  seen: SeenTiles;
}

function oddsFor(gameState: GameState, playerIndex: number, position: Position): Odds {
  const wall = gameState.wall.length;
  return { unseen: unseenCount(position), wall, drawsLeft: Math.max(Math.floor(wall / 4), 1), seen: seenTiles(gameState, playerIndex) };
}

/** "18% (about 1 in 6)": a beginner reads the fraction more easily when the percentage is small. */
function chanceText(helpful: number, unseen: number): string {
  const p = drawChance(helpful, unseen);
  const oneIn = Math.round(unseen / helpful);
  return oneIn >= 2 && oneIn <= 20 ? `${p}% (about 1 in ${oneIn})` : `${p}%`;
}

/** Where the percentages come from, with this turn's numbers. */
function countingLine(odds: Odds, helpful?: number): string {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const { seen, unseen } = odds;
  const ratio = helpful
    ? `${helpful} helpful ÷ ${unseen} tiles you can't see = ${drawChance(helpful, unseen)}%`
    : `helpful tiles ÷ ${unseen} tiles you can't see`;
  return `The math: ${ratio}. 136 − ${sum(seen.inHand)} in your hand − ${sum(seen.discarded)} discarded − ${sum(seen.inSets)} in open sets = ${unseen}. `
    + `The wall holds ${odds.wall} of them (about ${odds.drawsLeft} more draw${odds.drawsLeft === 1 ? '' : 's'} for you).`;
}

const steps = awayText;

/** Name the helpful tiles only when there are few enough to read. */
const LIST_KINDS = 6;

const sameKinds = (a: AcceptedKind[], b: AcceptedKind[]) =>
  a.length === b.length && a.every(x => b.some(y => kindOf(y.tile) === kindOf(x.tile)));

/** Discards within a quarter of the best's helpful tiles at the same distance: the real decisions. */
function solidChoices(options: DiscardOption[]): DiscardOption[] {
  const best = options[0];
  return options.filter(o => o.shanten === best.shanten && o.tiles >= best.tiles * 0.75).slice(0, 3);
}

function afterLine(best: DiscardOption, odds: Odds): string {
  if (best.tiles === 0) return `After it: ${steps(best.shanten)}, but every tile that would help is already in sight.`;
  // Early on, a dozen kinds help and the list is noise; near ready, the list is the point.
  const which = best.kinds.length <= LIST_KINDS ? `: ${helpfulList(best.kinds)}` : ` (${best.kinds.length} different tiles)`;
  return `After it: **${steps(best.shanten)}**. **${best.tiles} tiles help**${which}. `
    + `Chance: **${chanceText(best.tiles, odds.unseen)}** next draw, ${drawChance(best.tiles, odds.unseen, 3)}% within 3 draws.`;
}

/** One line on a solid alternative to the pick. */
function altLine(o: DiscardOption, best: DiscardOption, position: Position): string {
  const label = tileLabel(o.tile);
  if (o.tiles === best.tiles && sameKinds(o.kinds, best.kinds)) {
    if (o.faanValue > best.faanValue) return `${label} ties (same ${o.tiles} tiles), but a pung of it scores ${o.faanValue} faan, so keep it.`;
    const loneBest = !tileRole(best.tile, position.hand, position).breaks;
    const loneAlt = !tileRole(o.tile, position.hand, position).breaks;
    return loneBest && !loneAlt
      ? `${label} ties (same ${o.tiles} tiles). On a tie, throw the lone tile and keep the one that touches others.`
      : `${label} ties (same ${o.tiles} tiles): either is fine.`;
  }
  if (o.tiles === best.tiles) {
    const honorFirst = best.tile.type === TileType.HONOR && o.tile.type === TileType.SUIT;
    return `${label}: also ${o.tiles} tiles (${o.nextDraw}%). ${honorFirst ? `On a tie, throw the honor first: ${label} can still grow into a run.` : 'Either works.'}`;
  }
  return `${label}: ${o.tiles} tiles help, ${o.nextDraw}% next draw. Close, but fewer.`;
}

function winLine(waits: AcceptedKind[], odds: Odds): string {
  const live = waits.reduce((sum, w) => sum + w.left, 0);
  if (live === 0) return "**Every winning tile is already in sight**, so this wait can't win. Switch waits when a new tile allows it.";
  return `You win on **${helpfulList(waits)}**: ${live} tile${live === 1 ? '' : 's'}. `
    + `Chance: **${chanceText(live, odds.unseen)}** to draw it next, ${drawChance(live, odds.unseen, odds.drawsLeft)}% before the wall runs out. Anyone's discard of it wins too.`;
}

/** Only on a table with a faan minimum, and only when a wait falls short of it. */
function scoringLine(hand13: Tile[], waits: AcceptedKind[], position: Position, flowers: Tile[], minFaan: number): string[] {
  if (minFaan <= 0 || waits.length === 0) return [];
  const scores = waits.map(w => ({
    label: tileLabel(w.tile),
    discard: faanIfWon(hand13, position, flowers, w.tile, false),
    self: faanIfWon(hand13, position, flowers, w.tile, true),
  }));
  if (scores.every(s => s.self < minFaan)) {
    return [`**Below the ${minFaan}-faan minimum:** this hand can't win yet. It needs more faan, like a dragon pung or one suit.`];
  }
  const selfOnly = scores.filter(s => s.discard < minFaan && s.self >= minFaan).map(s => s.label);
  const never = scores.filter(s => s.self < minFaan).map(s => s.label);
  const notes = [
    selfOnly.length ? `${joinOr(selfOnly)} only scores enough if you draw it yourself.` : '',
    never.length ? `${joinOr(never)} can't win (under ${minFaan} faan).` : '',
  ].filter(Boolean);
  return notes.length ? [notes.join(' ')] : [];
}

/* ── Discards ────────────────────────────────────────────────────────── */

function buildDiscardAdvice(
  gameState: GameState,
  hand: Tile[],
  playerIndex: number,
): TutorAdvice | null {
  // Check if player can win (accounting for exposed melds)
  const player = gameState.players[playerIndex];
  if (canPlayerWin(hand, player.melds)) {
    return {
      type: 'general',
      message: "You have a winning hand! Press [ WIN! ] to claim victory.",
    };
  }

  const position = positionFromState(gameState, playerIndex);
  if (position.hand.length === 0) return null;

  const options = analyzeDiscards(position);
  const fastest = options[0];
  // When someone looks close, the hint throws the safest tile that keeps the hand just as fast.
  const safe = safeThrow(gameState, playerIndex, options, position);
  const best = safe ?? fastest;
  const tileClassifications = classifyDiscards(options, position.hand);
  const minFaan = minFaanOf(gameState);
  // The safe pick's own message already says who looks close.
  const defense = safe ? null : defenseNote(gameState, playerIndex, best, position);
  const safeLine = safe ? safeReason(gameState, playerIndex, safe, fastest, position) : '';
  const odds = oddsFor(gameState, playerIndex, position);

  // Holding 13 (between draws) there is nothing to throw; a ready hand gets its waits.
  const between = position.hand.length + position.melds.length * 3 === 13;
  if (between && shantenFromCounts(countsOf(position.hand), position.melds.length) === 0) {
    const waits = winningKinds(position.hand, position.melds.length, position.visible);
    const live = waits.reduce((sum, w) => sum + w.left, 0);
    return {
      type: 'discard',
      message: `You're ready: you win on ${joinOr(waits.map(w => tileLabel(w.tile)))}.`,
      tileClassifications,
      isTenpai: true,
      tenpaiWaits: waits.map(w => w.tile.nameEnglish),
      details: [
        winLine(waits, odds),
        ...scoringLine(position.hand, waits, position, player.flowers, minFaan),
        ...(live > 0 ? [countingLine(odds, live)] : []),
      ],
    };
  }

  // Throw the copy just drawn when it ties, so the rest of the rack stays put.
  const drawn = gameState.lastDrawnTile;
  const suggested = drawn && kindOf(drawn) === kindOf(best.tile) && position.hand.some(t => t.id === drawn.id)
    ? drawn : best.tile;
  const rows = discardRows(options, position, best);

  if (best.shanten === 0 && best.tiles > 0) {
    const after = position.hand.filter(t => t.id !== suggested.id);
    const waits = winningKinds(after, position.melds.length, position.visible);
    return {
      type: 'discard',
      message: `Discard ${tileLabel(suggested)} and you're ready.${safeLine ? ` ${safeLine}` : ''}`,
      lesson: safe ? SAFE_LESSON : 'Ready means one tile from winning. Pick the wait with the most tiles left.',
      suggestedTileId: suggested.id,
      tileClassifications,
      isTenpai: true,
      tenpaiWaits: waits.map(w => w.tile.nameEnglish),
      details: [
        winLine(waits, odds),
        ...options.filter(o => o !== best && o.shanten === 0).slice(0, 2)
          .map(o => `Or discard ${tileLabel(o.tile)}: win on ${helpfulNames(o.kinds)}, ${o.tiles} tiles, ${o.nextDraw}% next draw.`),
        ...scoringLine(after, waits, position, player.flowers, minFaan),
        countingLine(odds, best.tiles),
        ...(defense ? [defense] : []),
      ],
      options: rows,
    };
  }

  const role = tileRole(suggested, position.hand, position);
  return {
    type: 'discard',
    message: safe
      ? `Discard ${tileLabel(suggested)}. ${safeLine}`
      : `Discard ${tileLabel(suggested)}: ${role.breaks ? `${role.short}, but that costs the fewest tiles` : role.short}.`,
    lesson: safe ? SAFE_LESSON : role.lesson,
    suggestedTileId: suggested.id,
    tileClassifications,
    details: [
      afterLine(best, odds),
      ...(safe
        ? [`${tileLabel(fastest.tile)} is just as fast${fastest.tiles > safe.tiles ? ` and leaves more tiles that help (${fastest.tiles} against ${safe.tiles})` : ''}, but fewer of its copies are in sight.`]
        : solidChoices(options).filter(o => o !== best).slice(0, 2).map(o => altLine(o, best, position))),
      ...(best.tiles > 0 ? [countingLine(odds, best.tiles)] : []),
      ...(minFaan > 0 ? [faanSummary(faanPicture(position, player.flowers), minFaan)] : []),
      ...(defense ? [defense] : []),
    ],
    options: rows,
  };
}

/**
 * Green ties the best discard, orange keeps the same distance with fewer
 * helpful tiles (or gives up faan), red sets the hand back. The legend under
 * the rack reads green "strong discard", orange "neutral", red "keep".
 */
function classifyDiscards(options: DiscardOption[], hand: Tile[]): TileClassification[] {
  const best = options[0];
  const colorByKind = new Map<number, TileColor>();
  for (const o of options) {
    const color: TileColor = o.shanten > best.shanten ? 'red'
      : o.tiles === best.tiles && o.faanValue <= best.faanValue ? 'green'
      : 'orange';
    colorByKind.set(kindOf(o.tile), color);
  }
  return hand
    .filter(t => t.type !== TileType.BONUS)
    .map(t => ({ tileId: t.id, color: colorByKind.get(kindOf(t)) ?? 'neutral' }));
}

function discardRows(options: DiscardOption[], position: Position, pick: DiscardOption): TutorOption[] {
  return options.slice(0, 6).map(o => {
    const role = tileRole(o.tile, position.hand, position);
    const notes = [
      role.breaks ? role.short.replace(/^it /, '') : null,
      o.faanValue > 0 ? `a pung of it scores ${o.faanValue} faan` : null,
    ].filter(Boolean);
    return {
      label: `Discard ${tileLabel(o.tile)}`,
      shanten: o.shanten,
      tiles: o.tiles,
      nextDraw: o.nextDraw,
      ...(o.tiles > 0 && o.kinds.length <= LIST_KINDS ? { helps: helpfulNames(o.kinds) } : {}),
      ...(o === pick ? { best: true } : {}),
      ...(notes.length ? { note: notes.join('; ') } : {}),
    };
  });
}

/**
 * HK has no furiten: a player can win on any tile, even one they threw. So
 * safety here is about copies: the more of a tile you can see, the fewer
 * ways an opponent can be waiting on it.
 */
const SAFE_LESSON = 'When someone looks close, throw tiles that are already showing.';

function threatsTo(gameState: GameState, playerIndex: number) {
  return gameState.players.filter((p, i) => i !== playerIndex && isOpponentDangerous(gameState, i));
}

/**
 * The throw to make when an opponent looks close: of the tiles that keep the
 * hand just as close to winning, the one with the most copies in sight.
 * Undefined when nobody looks close or the fastest throw is already as safe.
 * The review judges against the same pick, so the two never disagree.
 */
export function safeThrow(
  gameState: GameState,
  playerIndex: number,
  options: DiscardOption[],
  position: Position,
): DiscardOption | undefined {
  if (threatsTo(gameState, playerIndex).length === 0) return undefined;
  const seen = (o: DiscardOption) => position.visible[kindOf(o.tile)];
  const fastest = options[0];
  const safest = options
    // Never throw a ready hand onto a dead wait for safety's sake.
    .filter(o => o.shanten === fastest.shanten && (o.tiles > 0 || fastest.tiles === 0))
    .sort((a, b) => seen(b) - seen(a) || b.tiles - a.tiles)[0];
  return safest && seen(safest) > seen(fastest) ? safest : undefined;
}

/** One sentence on why the safe throw beats the fastest one. */
export function safeReason(
  gameState: GameState,
  playerIndex: number,
  safe: DiscardOption,
  fastest: DiscardOption,
  position: Position,
): string {
  const threats = threatsTo(gameState, playerIndex);
  const names = joinOr(threats.map(p => p.name));
  const seen = (o: DiscardOption) => position.visible[kindOf(o.tile)];
  const copies = (n: number) => (n === 4 ? 'all 4 copies' : `${n} of the 4 copies`);
  return `${names} ${threats.length > 1 ? 'look' : 'looks'} close to winning, and ${copies(seen(safe))} of ${tileLabel(safe.tile)} are in sight against ${seen(fastest)} of ${tileLabel(fastest.tile)}. It keeps you just as close to winning, and fewer players can be waiting on it.`;
}

function defenseNote(
  gameState: GameState,
  playerIndex: number,
  pick: DiscardOption,
  position: Position,
): string | null {
  const threats = threatsTo(gameState, playerIndex);
  if (threats.length === 0) return null;
  const names = joinOr(threats.map(p => p.name));
  return `**Careful:** ${names} ${threats.length > 1 ? 'look' : 'looks'} close to winning. ${tileLabel(pick.tile)} has ${position.visible[kindOf(pick.tile)]} of 4 copies in sight. The more copies you can see, the fewer ways they can be waiting on it.`;
}

/* ── Claims ──────────────────────────────────────────────────────────── */

/** Which rule decided a claim: the review and the lesson both key off it. */
export type ClaimRule = 'win' | 'none' | 'faan-min' | 'closer' | 'faan' | 'kong' | 'widens' | 'setback' | 'small' | 'same';

export interface ClaimJudgement {
  /** Pass first, then every legal claim. */
  choices: ClaimChoice[];
  /** The recommended choice. */
  pick: ClaimChoice;
  /** The strongest claim, whether or not it's recommended. */
  topClaim?: ClaimChoice;
  /** One clause on why `pick` wins. */
  reason: string;
  rule: ClaimRule;
  /** Faan a claim locks in that passing wouldn't. */
  gain: (choice: ClaimChoice) => number;
}

function positionAfterClaim(position: Position, choice: ClaimChoice, discarded: Tile): Position {
  const gone = new Set([...choice.tilesFromHand, ...(choice.followUp ? [choice.followUp.tile] : [])].map(t => t.id));
  const meld: MeldInfo = {
    type: choice.kind === 'chow' ? 'chow' : choice.kind === 'kong' ? 'kong' : 'pung',
    tiles: [...choice.tilesFromHand, discarded],
    isConcealed: false,
  };
  return { ...position, hand: position.hand.filter(t => !gone.has(t.id)), melds: [...position.melds, meld] };
}

/**
 * Claim when it gets you closer, or locks in faan at no cost in speed. On a
 * table with a faan minimum, don't open a hand that can no longer reach it.
 */
export function judgeClaims(
  position: Position,
  discarded: Tile,
  claims: AvailableClaim[],
  minFaan: number,
  flowers: Tile[],
): ClaimJudgement {
  const choices = analyzeClaims(position, discarded, claims);
  const pass = choices[0];
  const held = countsOf(position.hand)[kindOf(discarded)];
  const gain = (c: ClaimChoice) => (c.kind === 'pung' && held === 2 ? honorFaan(discarded, position) : 0);
  const verdict = (pick: ClaimChoice, rule: ClaimRule, reason: string, topClaim?: ClaimChoice): ClaimJudgement =>
    ({ choices, pick, rule, reason, gain, ...(topClaim ? { topClaim } : {}) });

  const win = choices.find(c => c.kind === 'win');
  if (win) return verdict(win, 'win', `the ${tileLabel(discarded)} completes your hand`, win);

  const ranked = choices
    .filter(c => c.kind !== 'pass')
    .sort((a, b) => a.shanten - b.shanten || gain(b) - gain(a) || b.tiles - a.tiles);
  const top = ranked[0];
  if (!top) return verdict(pass, 'none', 'there is nothing to claim');

  if (minFaan > 0 && top.kind !== 'kong') {
    const after = faanPicture(positionAfterClaim(position, top, discarded), flowers);
    if (faanReach(after) < minFaan) {
      return verdict(pass, 'faan-min', `a ${top.kind} would leave no way to reach ${minFaan} faan`, top);
    }
  }
  if (top.shanten < pass.shanten) {
    return verdict(top, 'closer', top.shanten === 0 ? 'it makes you ready (1 tile from winning)' : `it gets you closer: ${steps(top.shanten)} instead of ${pass.shanten + 1}`, top);
  }
  if (top.shanten === pass.shanten && gain(top) > 0) {
    return verdict(top, 'faan', `it locks in ${gain(top)} faan at no cost in speed`, top);
  }
  const concealed = position.melds.every(m => m.isConcealed);
  if (top.kind === 'kong' && top.shanten <= pass.shanten && !concealed) {
    return verdict(top, 'kong', 'your hand is already open, so the extra draw is free', top);
  }
  // Same distance, but far more ways forward: the claim stands in for your
  // draw and leaves a much wider hand.
  if (top.kind !== 'kong' && top.shanten === pass.shanten && widens(top, pass)) {
    return verdict(top, 'widens', `same distance from winning, but ${top.tiles} tiles help instead of ${pass.tiles}`, top);
  }
  if (top.shanten > pass.shanten) return verdict(pass, 'setback', `a ${top.kind} would put you a tile further from winning`, top);
  if (top.tiles > pass.tiles) {
    return verdict(pass, 'small', `a ${top.kind} adds only ${top.tiles - pass.tiles} helpful tiles${concealed ? ', not worth opening your hand' : ''}`, top);
  }
  return verdict(pass, 'same', `a ${top.kind} wouldn't get you closer`, top);
}

/** At least half again as many helpful tiles, and at least 8 more. */
function widens(claim: ClaimChoice, pass: ClaimChoice): boolean {
  return claim.tiles >= pass.tiles * 1.5 && claim.tiles - pass.tiles >= 8;
}

function claimLesson(rule: ClaimRule, minFaan: number, concealed: boolean): string | undefined {
  switch (rule) {
    case 'win': return 'Always take a win.';
    case 'faan': return 'A pung of a dragon or your own wind is free faan: take it.';
    case 'closer': return 'Claim when it gets you closer to winning.';
    case 'kong': return 'Once your hand is open, a kong costs nothing and gives you an extra draw.';
    case 'widens': return 'Claim when it gives you many more tiles to win with.';
    case 'faan-min': return `With a ${minFaan}-faan minimum, don't open a hand that can't reach it.`;
    case 'none': return undefined;
    default: return concealed
      ? 'Only claim when it moves you forward: a claim shows your tiles and costs the Concealed Hand faan.'
      : 'Only claim when it moves you forward.';
  }
}

function prosAndCons(
  choice: ClaimChoice,
  pass: ClaimChoice,
  position: Position,
  discarded: Tile,
  gain: number,
): { pros: string[]; cons: string[] } {
  const pros: string[] = [];
  const cons: string[] = [];
  if (choice.shanten < pass.shanten) pros.push('a tile closer to winning without waiting for a draw');
  if (choice.shanten === pass.shanten && choice.tiles > pass.tiles) pros.push(`${choice.tiles} tiles help instead of ${pass.tiles}`);
  if (gain > 0) pros.push(`+${gain} faan locked in`);
  if (choice.kind === 'kong') pros.push('an extra draw');
  if (choice.shanten > pass.shanten) cons.push('puts you a tile further from winning');
  if (position.melds.every(m => m.isConcealed)) cons.push('gives up Concealed Hand (1 faan)');
  if (choice.kind === 'chow' && countsOf(position.hand).filter(c => c >= 2).length >= 2) {
    cons.push('rules out All Pungs (3 faan)');
  }
  if (discarded.type === TileType.SUIT) cons.push(`shows you're collecting ${tileLabel(discarded).split(' ')[1]}`);
  return { pros, cons };
}

function buildClaimAdvice(
  gameState: GameState,
  playerIndex: number,
  availableClaims: AvailableClaim[],
): TutorAdvice {
  const discarded = gameState.lastDiscardedTile;
  if (!discarded) {
    return { type: 'claim', message: 'Pass unless the tile completes a set you want.' };
  }
  const player = gameState.players[playerIndex];
  const position = positionFromState(gameState, playerIndex);
  const minFaan = minFaanOf(gameState);
  const judged = judgeClaims(position, discarded, availableClaims, minFaan, player.flowers);
  const { pick, choices, gain } = judged;
  const label = tileLabel(discarded);
  const pass = choices[0];
  const lesson = claimLesson(judged.rule, minFaan, position.melds.every(m => m.isConcealed));

  if (pick.kind === 'win') {
    const faan = faanIfWon(position.hand, position, player.flowers, discarded, false);
    return {
      type: 'claim',
      message: `Declare Mahjong: the ${label} completes your hand.`,
      lesson,
      details: [
        `Worth ${faan} faan${minFaan > 0 ? ` (you need ${minFaan})` : ''}. Waiting to draw it yourself adds only 1 faan, and someone else could win first.`,
      ],
    };
  }

  const describe = (c: ClaimChoice) => `${claimLabel(c, discarded)}${c.followUp ? `, then discard ${tileLabel(c.followUp.tile)}` : ''}`;
  const message = pick.kind === 'pass'
    ? `Pass: ${judged.reason}.`
    : `${claimLabel(pick, discarded)}: ${judged.reason}.${pick.followUp ? ` Then discard ${tileLabel(pick.followUp.tile)}.` : ''}`;

  const odds = oddsFor(gameState, playerIndex, position);
  const details = choices.map(c => {
    const what = c.shanten === 0 ? `${c.tiles} tiles win` : `${c.tiles} tiles help`;
    return `${c.kind === 'pass' ? 'Pass' : describe(c)}: ${steps(c.shanten)}, ${what}, **${c.nextDraw}%** next draw${c.kind === 'kong' ? ' (after the extra tile)' : ''}.`;
  });
  const weighed = judged.topClaim;
  if (weighed) {
    const { pros, cons } = prosAndCons(weighed, pass, position, discarded, gain(weighed));
    const parts = [
      pros.length ? `**For ${claimLabel(weighed, discarded)}:** ${pros.join('; ')}.` : '',
      cons.length ? `**Against:** ${cons.join('; ')}.` : '',
    ].filter(Boolean);
    if (parts.length) details.push(parts.join(' '));
  }
  details.push(countingLine(odds));
  if (minFaan > 0) {
    const plan = pick.kind === 'pass' ? position : positionAfterClaim(position, pick, discarded);
    details.push(faanSummary(faanPicture(plan, player.flowers), minFaan));
  }

  return {
    type: 'claim',
    message,
    ...(lesson ? { lesson } : {}),
    details,
    options: choices.map(c => ({
      label: describe(c),
      shanten: c.shanten,
      tiles: c.tiles,
      nextDraw: c.nextDraw,
      ...(c.tiles > 0 && c.kinds.length <= LIST_KINDS ? { helps: helpfulNames(c.kinds) } : {}),
      ...(c === pick ? { best: true } : {}),
      ...(gain(c) > 0 ? { note: `+${gain(c)} faan` } : {}),
    })),
  };
}
