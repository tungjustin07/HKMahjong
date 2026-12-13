/**
 * Answers a typed question about the move in front of the player ("why not 5
 * Character?", "what are my odds?", "should I pung?") from the same counts the
 * hints use: tiles from winning, tiles that help, and copies in sight. Every
 * number comes from the position; when a question can't be answered from it,
 * the reply says what can be asked instead.
 */
import type { GameState } from '@/models/GameState';
import { TileSuit, type Tile } from '@/models/Tile';
import { awayText, claimLabel, helpfulList, joinOr, tileRole } from './coachText';
import { planHand, type Piece } from './handPlan';
import {
  acceptanceFromCounts,
  analyzeDiscards,
  countsOf,
  drawChance,
  honorFaan,
  kindOf,
  positionFromState,
  prototypeOf,
  seenTiles,
  shantenOf,
  tileLabel,
  unseenCount,
  winningKinds,
  type AcceptedKind,
  type ClaimChoice,
  type ClaimChoiceKind,
  type DiscardOption,
  type Position,
  type SeenTiles,
} from './efficiency';
import { judgeClaims, minFaanOf, type ClaimJudgement } from './tutor';
import type { AvailableClaim } from './types';

export interface AskContext {
  state: GameState;
  playerIndex: number;
  /** Legal claims on the tile just thrown, while the claim window is open. */
  claims?: AvailableClaim[];
  /** The tile the hint suggests throwing, if any. */
  suggestedTileId?: string;
}

/* ── Reading tiles out of a question ─────────────────────────────────── */

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const SUIT_WORDS: Record<string, string[]> = {
  [TileSuit.BAMBOO]: ['bamboos', 'bamboo', 'bams', 'bam', 'sticks', 'stick', 'sou', 'b', 's'],
  [TileSuit.CHARACTER]: ['characters', 'character', 'chars', 'char', 'cracks', 'crack', 'craks', 'crak', 'man', 'wan', 'c', 'm', 'w'],
  [TileSuit.DOT]: ['circles', 'circle', 'coins', 'coin', 'dots', 'dot', 'pins', 'pin', 'tong', 'tung', 'd', 'p'],
};
const HONOR_WORDS: Record<string, string[]> = {
  east: ['east', '東', '东'],
  south: ['south', '南'],
  west: ['west', '西'],
  north: ['north', '北'],
  red: ['red', 'chun', '中'],
  green: ['green', 'fa', '發', '发'],
  white: ['white', 'blank', 'bai', '白'],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alternation = (words: string[]) => [...words].sort((a, b) => b.length - a.length).map(escape).join('|');

const SUIT_OF = new Map<string, string>();
for (const [suit, words] of Object.entries(SUIT_WORDS)) words.forEach(w => SUIT_OF.set(w, suit));
const HONOR_OF = new Map<string, string>();
for (const [name, words] of Object.entries(HONOR_WORDS)) words.forEach(w => HONOR_OF.set(w, name));

const NUM = `([1-9]|${NUMBER_WORDS.join('|')})`;
// "8b", "8 bamboo", "eight bam"; single letters only straight after a number.
const NUM_SUIT = new RegExp(`(^|[^a-z0-9])${NUM}\\s*(${alternation([...SUIT_OF.keys()])})(?![a-z])`, 'g');
// "bamboo 8": whole suit words only.
const SUIT_NUM = new RegExp(`(^|[^a-z])(${alternation([...SUIT_OF.keys()].filter(w => w.length > 2))})\\s*${NUM}(?![0-9a-z])`, 'g');
const HONOR_LATIN = new RegExp(`(^|[^a-z])(${alternation([...HONOR_OF.keys()].filter(w => /^[a-z]/.test(w)))})(?![a-z])`, 'g');
const HONOR_CJK = new RegExp(`[${[...HONOR_OF.keys()].filter(w => !/^[a-z]/.test(w)).join('')}]`, 'g');

const KIND_BY_NAME = new Map<string, number>();
for (let k = 0; k < 34; k++) {
  const t = prototypeOf(k);
  const name = t.number !== undefined ? `${t.suit}_${t.number}` : (t.wind ?? t.dragon ?? '');
  KIND_BY_NAME.set(name, k);
}

// A number with no suit after it ("why not 7?"), not a count ("2 tiles", "50%").
const BARE_NUMBER = new RegExp(`(^|[^a-z0-9])${NUM}(?!\\s*(tiles?|%|faan|fan|draws?|more|left|copies|times|of|in a)\\b)(?![0-9a-z%])`, 'g');

/** Suited kinds in the hand with a number the question names on its own. */
function bareNumberKinds(question: string, hand: Tile[]): number[] {
  const kinds: number[] = [];
  for (const m of question.toLowerCase().matchAll(BARE_NUMBER)) {
    const n = toNumber(m[2]);
    for (const t of hand) {
      const k = kindOf(t);
      if (t.number === n && k < 27 && !kinds.includes(k)) kinds.push(k);
    }
  }
  return kinds;
}

const toNumber = (s: string) => (/^\d$/.test(s) ? Number(s) : NUMBER_WORDS.indexOf(s) + 1);

/** Tile kinds a question names, in the order it names them. */
export function tilesIn(question: string): number[] {
  const text = question.toLowerCase();
  const found: { at: number; kind: number }[] = [];
  const push = (at: number, name: string) => {
    const kind = KIND_BY_NAME.get(name);
    if (kind !== undefined) found.push({ at, kind });
  };
  for (const m of text.matchAll(NUM_SUIT)) push(m.index! + m[1].length, `${SUIT_OF.get(m[3])}_${toNumber(m[2])}`);
  for (const m of text.matchAll(SUIT_NUM)) push(m.index! + m[1].length, `${SUIT_OF.get(m[2])}_${toNumber(m[3])}`);
  for (const m of text.matchAll(HONOR_LATIN)) push(m.index! + m[1].length, HONOR_OF.get(m[2])!);
  for (const m of text.matchAll(HONOR_CJK)) push(m.index!, HONOR_OF.get(m[0])!);
  const kinds: number[] = [];
  for (const { kind } of found.sort((a, b) => a.at - b.at)) if (!kinds.includes(kind)) kinds.push(kind);
  return kinds;
}

/* ── The position, counted ───────────────────────────────────────────── */

interface Table {
  state: GameState;
  playerIndex: number;
  position: Position;
  seen: SeenTiles;
  unseen: number;
  drawsLeft: number;
}

function tableFor(ctx: AskContext): Table {
  const position = positionFromState(ctx.state, ctx.playerIndex);
  return {
    state: ctx.state,
    playerIndex: ctx.playerIndex,
    position,
    seen: seenTiles(ctx.state, ctx.playerIndex),
    unseen: unseenCount(position),
    drawsLeft: Math.max(Math.floor(ctx.state.wall.length / 4), 1),
  };
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function basisLine(t: Table): string {
  return `Counted from the **${t.unseen} tiles you can't see**: 136 − ${sum(t.seen.inHand)} in your hand − `
    + `${sum(t.seen.discarded)} discarded − ${sum(t.seen.inSets)} in open sets. They're in the wall (${t.state.wall.length} left) or other hands.`;
}

function chanceLine(helpful: number, t: Table): string {
  return `Chance: **${drawChance(helpful, t.unseen)}%** next draw, ${drawChance(helpful, t.unseen, 3)}% within 3 draws, `
    + `${drawChance(helpful, t.unseen, t.drawsLeft)}% before the wall runs out (about ${plural(t.drawsLeft, 'draw')} left for you).`;
}

function tilesThatHelp(kinds: AcceptedKind[], tiles: number, winning: boolean): string {
  const what = winning ? 'win' : 'help';
  if (tiles === 0) return `**No tiles ${what}**: every copy that would is already in sight.`;
  const list = kinds.length <= 6 ? `: ${helpfulList(kinds)}` : ` (${kinds.length} different tiles)`;
  return `**${tiles} tiles ${what}**${list}.`;
}

/** Where the four copies of one kind are, as far as you can tell. */
function copiesLine(kind: number, t: Table): string {
  const label = tileLabel(prototypeOf(kind));
  const parts = [
    t.seen.inHand[kind] && `${t.seen.inHand[kind]} in your hand`,
    t.seen.discarded[kind] && `${t.seen.discarded[kind]} discarded`,
    t.seen.inSets[kind] && `${t.seen.inSets[kind]} in open sets`,
  ].filter(Boolean);
  const inSight = Math.min(4, t.position.visible[kind]);
  const out = 4 - inSight;
  return `**${label}**: ${inSight} of 4 in sight${parts.length ? ` (${parts.join(', ')})` : ''}, so **${out}** `
    + `${out === 1 ? 'is' : 'are'} still out there, in the wall or another hand.`;
}

/* ── Discards ────────────────────────────────────────────────────────── */

function optionLine(o: DiscardOption): string {
  const ready = o.shanten === 0;
  return `**Throw ${tileLabel(o.tile)}**: ${awayText(o.shanten)}, ${o.tiles} tiles ${ready ? 'win' : 'help'} (**${o.nextDraw}%** next draw).`;
}

function roleLine(o: DiscardOption, t: Table): string {
  return `${tileLabel(o.tile)}: ${tileRole(o.tile, t.position.hand, t.position).short}.`;
}

/** Which of two throws the numbers favour, and by how much. */
function verdict(a: DiscardOption, b: DiscardOption): string {
  if (a.shanten !== b.shanten) {
    const [win, lose] = a.shanten < b.shanten ? [a, b] : [b, a];
    return `**Throwing ${tileLabel(win.tile)} is better.** Throwing ${tileLabel(lose.tile)} leaves you ${awayText(lose.shanten)} instead of ${awayText(win.shanten)}.`;
  }
  if (a.tiles !== b.tiles) {
    const [win, lose] = a.tiles > b.tiles ? [a, b] : [b, a];
    return `**Throwing ${tileLabel(win.tile)} is better.** Same distance, but it keeps ${plural(win.tiles - lose.tiles, 'more tile')} that help `
      + `(${win.nextDraw}% vs ${lose.nextDraw}% next draw).`;
  }
  if (a.faanValue !== b.faanValue) {
    const [keep, toss] = a.faanValue > b.faanValue ? [a, b] : [b, a];
    return `**Same speed.** A pung of ${tileLabel(keep.tile)} scores ${keep.faanValue} faan and ${tileLabel(toss.tile)} scores nothing, so throw ${tileLabel(toss.tile)}.`;
  }
  return `**A tie on the numbers**: same distance, same ${a.tiles} tiles. Either is fine. On a tie the hint throws honors first, `
    + 'then 1s and 9s, then 2s and 8s: they join runs in fewer ways.';
}

function compareThrows(first: DiscardOption, second: DiscardOption, t: Table): string[] {
  return [optionLine(first), optionLine(second), verdict(first, second), `${roleLine(first, t)} ${roleLine(second, t)}`];
}

function discardAnswer(q: string, asked: number[], t: Table, suggestedTileId?: string): string[] {
  let kinds = asked;
  const options = analyzeDiscards(t.position);
  const byKind = (k: number) => options.find(o => kindOf(o.tile) === k);
  const suggested = t.position.hand.find(h => h.id === suggestedTileId);
  const hint = (suggested && byKind(kindOf(suggested))) ?? options[0];
  const hintKind = kindOf(hint.tile);
  const runnerUp = options.find(o => kindOf(o.tile) !== hintKind);
  let lead: string[] = [];
  if (kinds.length === 0) {
    const bare = bareNumberKinds(q, t.position.hand);
    if (bare.length > 1) {
      // "7" could be either: answer for the better throw and say so.
      const ranked = bare.map(k => byKind(k)!).sort((a, b) => options.indexOf(a) - options.indexOf(b));
      const names = ranked.map(o => tileLabel(o.tile));
      lead = [`You hold ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}. Answering for **${tileLabel(ranked[0].tile)}**, the better throw of those.`];
      kinds = [kindOf(ranked[0].tile)];
    } else if (bare.length === 1) {
      kinds = bare;
    } else {
      const n = [...q.matchAll(BARE_NUMBER)][0]?.[2];
      if (n) lead = [`You don't hold a ${toNumber(n)} of any suit, so there's no ${toNumber(n)} to throw.`];
    }
  }
  return [...lead, ...discardCompare(q, kinds, t, options, hint, runnerUp, byKind)];
}

function discardCompare(
  q: string, kinds: number[], t: Table, options: DiscardOption[], hint: DiscardOption,
  runnerUp: DiscardOption | undefined, byKind: (k: number) => DiscardOption | undefined,
): string[] {
  const hintKind = kindOf(hint.tile);
  const held = kinds.filter(k => byKind(k));
  const missing = kinds.filter(k => !byKind(k));

  if (held.length >= 2) {
    const [a, b] = [byKind(held[0])!, byKind(held[1])!];
    const lead = [a, b].some(o => kindOf(o.tile) === hintKind) ? [] : [`The hint throws **${tileLabel(hint.tile)}**.`];
    return [...lead, ...compareThrows(a, b, t)];
  }
  if (held.length === 1) {
    const asked = byKind(held[0])!;
    const keep = /\bkeep|\bhold/.test(q);
    if (kindOf(asked.tile) === hintKind) {
      if (!runnerUp) return [optionLine(hint), `${roleLine(hint, t)}`];
      const lead = keep
        ? `To keep ${tileLabel(hint.tile)}, your best other throw is ${tileLabel(runnerUp.tile)}:`
        : `The hint throws **${tileLabel(hint.tile)}**. Next best is ${tileLabel(runnerUp.tile)}:`;
      return [lead, ...compareThrows(hint, runnerUp, t)];
    }
    if (keep) {
      return [`The hint already keeps ${tileLabel(asked.tile)}: it throws **${tileLabel(hint.tile)}**.`, roleLine(asked, t)];
    }
    return [`The hint throws **${tileLabel(hint.tile)}**. You asked about **${tileLabel(asked.tile)}**:`, ...compareThrows(hint, asked, t)];
  }
  if (missing.length > 0) {
    const k = missing[0];
    const helps = hint.kinds.some(x => kindOf(x.tile) === k);
    return [
      `You don't hold ${tileLabel(prototypeOf(k))}, so you can't throw it.`,
      copiesLine(k, t),
      helps ? `It's one of the tiles that would help after throwing ${tileLabel(hint.tile)}.`
        : `It isn't one of the tiles that would help after throwing ${tileLabel(hint.tile)}.`,
    ];
  }
  // No tile named: explain the hint against the next best throw.
  if (!runnerUp) return [optionLine(hint), roleLine(hint, t)];
  return [`The hint throws **${tileLabel(hint.tile)}**. Next best is ${tileLabel(runnerUp.tile)}:`, ...compareThrows(hint, runnerUp, t)];
}

function discardOdds(t: Table, suggestedTileId?: string): string[] {
  const options = analyzeDiscards(t.position);
  const suggested = t.position.hand.find(h => h.id === suggestedTileId);
  const hint = (suggested && options.find(o => kindOf(o.tile) === kindOf(suggested))) ?? options[0];
  return [
    `After throwing **${tileLabel(hint.tile)}** you're ${awayText(hint.shanten)}.`,
    tilesThatHelp(hint.kinds, hint.tiles, hint.shanten === 0),
    chanceLine(hint.tiles, t),
    basisLine(t),
  ];
}

/* ── Routes to a win ─────────────────────────────────────────────────── */

const PLAN_WORDS = /\bwalk\b|\bplan\b|\broute\b|\bpath\b|step by step|next few|how (do|would|can|could|should) i win|how to win|what do i need/;

function pieceName(p: Piece): string {
  const first = prototypeOf(p.kinds[0]);
  if (first.number === undefined) return `${p.kinds.length === 3 ? 'pung' : 'pair'} of ${tileLabel(first)}`;
  const suit = tileLabel(first).replace(/^\d+ /, '');
  const nums = p.kinds.map(k => prototypeOf(k).number);
  return p.kind === 'gap' ? `${nums[0]} and ${nums[1]} ${suit}` : `${nums.join('-')} ${suit}`;
}

function needsText(p: Piece): string {
  const left = p.needs.reduce((s, n) => s + n.left, 0);
  const what = joinOr(p.needs.map(n => tileLabel(n.tile)));
  return `${pieceName(p)} needs **${p.kind === 'pair' ? `a third ${what}` : what}** (${left} left)`;
}

/** The finished groups, the pieces still to fill and the spares, for 13 tiles. */
function planLines(hand: Tile[], t: Table, after?: Tile): string[] {
  const melds = t.position.melds.length;
  const plan = planHand(hand, melds, t.position.visible);
  const lines = [`**Route${after ? ` after throwing ${tileLabel(after)}` : ''}**: ${awayText(plan.shanten)}.`];
  if (plan.shanten < 0) return lines;
  const done = plan.sets.map(pieceName);
  if (melds) done.push(`${melds} open set${melds === 1 ? '' : 's'}`);
  lines.push(done.length ? `Done: ${done.join(', ')}.` : 'No finished sets yet.');
  lines.push(plan.eyes
    ? `Eyes (your pair): ${pieceName(plan.eyes).replace(/^pair of /, '')}. Keep it.`
    : 'No pair yet: a spare tile that pairs up can be your eyes.');
  plan.partials.forEach((p, i) => lines.push(`${i + 1}. ${capitalizeFirst(needsText(p))}.`));
  const missing = 4 - melds - plan.sets.length - plan.partials.length;
  if (missing > 0) {
    lines.push(`You also need ${missing} more piece${missing === 1 ? '' : 's'}: keep a spare that pairs or runs with what you draw.`);
  }
  if (plan.extras.length) lines.push(`Backup if one of those dies: ${plan.extras.map(pieceName).join(', ')}.`);
  if (plan.spare.length) {
    const order = (k: number) => {
      const tile = prototypeOf(k);
      if (tile.number === undefined) return honorFaan(tile, t.position) ? 2 : 0;
      return tile.number === 1 || tile.number === 9 ? 1 : tile.number === 2 || tile.number === 8 ? 3 : 4;
    };
    const spare = [...plan.spare].sort((a, b) => order(a) - order(b));
    lines.push(`Spare, throw in this order: ${spare.map(k => tileLabel(prototypeOf(k))).join(', ')}. `
      + 'Honors that score nothing go first, then 1s and 9s: they join the fewest runs.');
  }
  lines.push(plan.shanten === 0
    ? 'You are ready: any tile in that list wins.'
    : `Each draw that fills a piece takes you a tile closer; order doesn't matter. Throw a spare each turn until there are none.`);
  if (plan.engineShanten < plan.shanten) {
    lines.push(`Seven pairs would be shorter: ${awayText(plan.engineShanten)} that way.`);
  }
  return lines;
}

const capitalizeFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function planAnswer(q: string, asked: number[], t: Table, discardTurn: boolean, suggestedTileId?: string): string[] {
  const hand = t.position.hand;
  if (!discardTurn) return planLines(hand, t);
  const kinds = asked.length ? asked : bareNumberKinds(q, hand);
  const options = analyzeDiscards(t.position);
  const suggested = hand.find(h => h.id === suggestedTileId);
  const pick = options.find(o => kinds.includes(kindOf(o.tile)))
    ?? (suggested && options.find(o => kindOf(o.tile) === kindOf(suggested))) ?? options[0];
  const thrown = hand.find(h => kindOf(h) === kindOf(pick.tile))!;
  return planLines(hand.filter(h => h !== thrown), t, pick.tile);
}

/** Holding 13 tiles, between turns. */
function standingOdds(t: Table): string[] {
  const { hand, melds, visible } = t.position;
  const shanten = shantenOf(hand, melds);
  if (shanten < 0) return ['Your hand is complete.'];
  if (shanten === 0) {
    const waits = winningKinds(hand, melds.length, visible);
    const live = sum(waits.map(w => w.left));
    return [`You're ready: 1 tile from winning.`, tilesThatHelp(waits, live, true), chanceLine(live, t), basisLine(t)];
  }
  const acc = acceptanceFromCounts(countsOf(hand), melds.length, visible);
  return [`You're ${awayText(shanten)}.`, tilesThatHelp(acc.kinds, acc.tiles, false), chanceLine(acc.tiles, t), basisLine(t)];
}

/* ── Claims ──────────────────────────────────────────────────────────── */

const CLAIM_WORDS: [RegExp, ClaimChoiceKind][] = [
  [/\b(chow|chi|run)\b/, 'chow'],
  [/\b(pung|pong)\b/, 'pung'],
  [/\b(kong|kang)\b/, 'kong'],
  [/\b(pass|skip|leave it)\b/, 'pass'],
  [/\b(mahjong|win|hu)\b/, 'win'],
];

function claimLine(c: ClaimChoice, discarded: Tile): string {
  const label = `${claimLabel(c, discarded)}${c.followUp ? `, then throw ${tileLabel(c.followUp.tile)}` : ''}`;
  if (c.kind === 'win') return `**${label}**: you win.`;
  return `**${label}**: ${awayText(c.shanten)}, ${c.tiles} tiles ${c.shanten === 0 ? 'win' : 'help'} (**${c.nextDraw}%** next draw).`;
}

function claimAnswer(q: string, t: Table, claims: AvailableClaim[]): string[] {
  const discarded = t.state.lastDiscardedTile!;
  const player = t.state.players[t.playerIndex];
  const judged: ClaimJudgement = judgeClaims(t.position, discarded, claims, minFaanOf(t.state), player.flowers ?? []);
  const { pick, choices } = judged;
  const askedKind = CLAIM_WORDS.find(([re]) => re.test(q))?.[1];
  const lead = `The hint says **${claimLabel(pick, discarded)}**: ${judged.reason}.`;

  if (!askedKind || askedKind === pick.kind) {
    const others = choices.filter(c => c !== pick).slice(0, 2);
    return [lead, claimLine(pick, discarded), ...others.map(c => claimLine(c, discarded)), basisLine(t)];
  }
  const matching = choices.filter(c => c.kind === askedKind);
  if (matching.length === 0) {
    const held = countsOf(t.position.hand)[kindOf(discarded)];
    const why = askedKind === 'chow'
      ? 'you can only chow the tile the player on your left throws, using two of your tiles that make a run with it'
      : askedKind === 'win'
        ? "this tile doesn't complete your hand"
        : `you'd need ${askedKind === 'kong' ? 'three' : 'two'} ${tileLabel(discarded)} in your hand and you hold ${held}`;
    return [`You can't ${askedKind} this ${tileLabel(discarded)}: ${why}.`, lead];
  }
  // Several chows can be on offer: take the one the question names, else the strongest.
  const asked = matching.find(c => q.includes(claimLabel(c, discarded).toLowerCase()))
    ?? [...matching].sort((a, b) => a.shanten - b.shanten || b.tiles - a.tiles)[0];
  return [lead, claimLine(pick, discarded), claimLine(asked, discarded), basisLine(t)];
}

/* ── Terms ───────────────────────────────────────────────────────────── */

function terms(t: Table): [RegExp, string][] {
  const minFaan = minFaanOf(t.state);
  return [
    [/tiles? from winning|\bready\b|tenpai|shanten|\bsteps?\b/,
      '**Tiles from winning** is the fewest good tiles you still need. Each good draw or claim takes you one closer. '
      + 'At **1 tile from winning** you are **ready**: the right tile wins the hand.'],
    [/tiles? (that )?help|helpful|next draw|can'?t see|unseen/,
      "**Tiles that help** are copies you can't see that would take you a tile closer to winning. "
      + "**Next draw %** = tiles that help ÷ tiles you can't see. Tiles you can't see are 136 minus your hand, every discard "
      + 'and every open set: each is as likely as any other to be your next draw.'],
    [/\bchow\b|\bchi\b/,
      'A **chow** is a run of three in one suit, like 3-4-5 Dot. You can only chow the tile thrown by the player on your left.'],
    [/\bpung\b|\bpong\b/, 'A **pung** is three of a kind. You can pung a tile thrown by anyone.'],
    [/\bkong\b|\bkang\b/, 'A **kong** is four of a kind. It counts as one set, and you draw an extra tile to replace the fourth.'],
    [/\bpairs?\b|\beyes?\b/, 'A winning hand is **four sets plus one pair** (the eyes). A set is a chow, pung or kong.'],
    [/seat wind|round wind|prevailing|\bwinds?\b/,
      'Your **seat wind** is the wind of your chair; East deals. The **round wind** is the same for everyone. '
      + 'A pung of either scores 1 faan, so a pung of a wind that is both scores 2.'],
    [/\bdealer\b/, 'The **dealer** sits East, starts with 14 tiles and plays first.'],
    [/\bfaan\b|\bfan\b|\bscor/,
      `**Faan** are scoring points. Examples: a pung of a dragon, your seat wind or the round wind is 1 each; `
      + `Self-Drawn is 1; Concealed Hand (nothing claimed) is 1; All Pungs is 3. This table needs ${minFaan} faan to win.`],
    [/concealed|closed hand|open hand/,
      'A **concealed hand** has no claimed sets. Winning with one scores 1 faan (Concealed Hand). Any chow, pung or kong opens your hand.'],
    [/self[- ]?draw/, '**Self-drawn** means you drew the winning tile yourself. It scores 1 faan.'],
    [/efficien/,
      '**Efficiency** compares the tiles that help after your move with the best move, halved for each tile it put you further from winning.'],
    [/\bhonou?rs?\b|terminals?|lone tiles?|isolated/,
      '**Honors** (winds and dragons) never make runs, only pairs and pungs. **Terminals** (1s and 9s) join a run one way. '
      + 'A **lone tile** has no pair or neighbour in your hand.'],
  ];
}

/* ── Questions ───────────────────────────────────────────────────────── */

const HELP = 'I answer from the numbers on the table. Try: **Why not 5 Character?**, **8 Bamboo vs 3 Dot**, **Walk me through a win**, '
  + '**What are my odds?**, **How many 6 Dot are left?**, **Should I pung?** or **What does ready mean?**';

/** The reply, as lines; `**text**` marks what to bold. */
export function answerQuestion(question: string, ctx: AskContext): string[] {
  const q = question.toLowerCase().replace(/[’']/g, "'").trim();
  if (!q) return [HELP];
  const t = tableFor(ctx);
  const kinds = tilesIn(q);
  const me = ctx.state.players[ctx.playerIndex];
  const discardTurn = ctx.state.currentPlayerIndex === ctx.playerIndex && ctx.state.turnPhase === 'discard';
  const claimWindow = ctx.state.turnPhase === 'claim' && !!ctx.claims?.length && !!ctx.state.lastDiscardedTile;

  if (/\bmy (seat )?wind\b|\bwhich wind\b|\bwhere do i sit\b|\bwhat seat\b/.test(q)) {
    const wind = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
    return [`You sit **${wind(me.seatWind)}**${me.isDealer ? ' (dealer, plays first)' : ''}. The round wind is **${wind(ctx.state.prevailingWind)}**.`];
  }
  if (PLAN_WORDS.test(q) && !claimWindow) {
    const compare = discardTurn && /\bwhy\b|\bnot\b|\bvs\b|better/.test(q) ? discardAnswer(q, kinds, t, ctx.suggestedTileId) : [];
    return [...compare, ...planAnswer(q, kinds, t, discardTurn, ctx.suggestedTileId)];
  }
  const term = terms(t).find(([re]) => re.test(q));
  const definitional = /\b(what|meaning|means?|define|explain)\b/.test(q) && !/\b(odds|chances?)\b/.test(q);
  if (term && definitional && (kinds.length === 0 || /\bmeans?\b|meaning|define/.test(q))) return [term[1]];

  if (/\bhow many\b|\bremaining\b|\bcopies\b|\b(are|is) (still )?left\b|\bleft\??$/.test(q) && kinds.length > 0) {
    return kinds.slice(0, 2).map(k => copiesLine(k, t));
  }
  if (claimWindow) return claimAnswer(q, t, ctx.claims!);
  if (/\b(odds|chances?|probab\w*|percent|likely|outs|waiting|wait on|win on)\b|%/.test(q)) {
    return discardTurn ? discardOdds(t, ctx.suggestedTileId) : standingOdds(t);
  }
  if (/\b(safe|safer|danger\w*|deal in|risky?)\b/.test(q)) {
    const kind = kinds[0] ?? kindOf(me.hand.find(h => h.id === ctx.suggestedTileId) ?? me.hand[0]);
    const open = ctx.state.players.filter((_, i) => i !== ctx.playerIndex)
      .map(p => `${p.name} ${p.melds.filter(m => !m.isConcealed).length}`).join(' · ');
    return [
      copiesLine(kind, t),
      'Fewer unseen copies means fewer ways someone can be waiting on it. It is never a guarantee.',
      `Open sets: ${open}.`,
    ];
  }
  if (discardTurn) return discardAnswer(q, kinds, t, ctx.suggestedTileId);
  if (kinds.length > 0) return kinds.slice(0, 2).map(k => copiesLine(k, t));
  if (term) return [term[1]];
  return ["There's no move to compare right now: ask on your turn or when you can claim a tile.", HELP];
}

/** Questions worth one tap at this moment: the pick, its closest rivals, the odds. */
export function suggestedQuestions(ctx: AskContext): string[] {
  const t = tableFor(ctx);
  const discardTurn = ctx.state.currentPlayerIndex === ctx.playerIndex && ctx.state.turnPhase === 'discard';
  const discarded = ctx.state.lastDiscardedTile;
  if (ctx.state.turnPhase === 'claim' && ctx.claims?.length && discarded) {
    const me = ctx.state.players[ctx.playerIndex];
    const { pick, choices } = judgeClaims(t.position, discarded, ctx.claims, minFaanOf(ctx.state), me.flowers ?? []);
    const name = (c: ClaimChoice) => (c.kind === 'pass' ? 'pass' : claimLabel(c, discarded));
    return [`Why ${name(pick)}?`, ...choices.filter(c => c !== pick && c.kind !== 'win').slice(0, 2).map(c => `Why not ${name(c)}?`)];
  }
  if (discardTurn) {
    const options = analyzeDiscards(t.position);
    const suggested = t.position.hand.find(h => h.id === ctx.suggestedTileId);
    const hint = (suggested && options.find(o => kindOf(o.tile) === kindOf(suggested))) ?? options[0];
    if (!hint) return [];
    const rivals = options.filter(o => kindOf(o.tile) !== kindOf(hint.tile)).slice(0, 2);
    return [`Why ${tileLabel(hint.tile)}?`, ...rivals.map(o => `Why not ${tileLabel(o.tile)}?`), 'What are my odds?', 'How do I win from here?'];
  }
  return ['What are my odds?', 'How do I win from here?', 'What does ready mean?'];
}
