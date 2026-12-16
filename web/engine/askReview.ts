/**
 * Answers a typed question about a finished hand ("why was move 24 a
 * mistake?", "what if I threw 3 Bamboo at move 12?", "how did Mei win?") from
 * the review and the table as it stood before each of the player's moves.
 * Questions about one move replay that position through the live coach, so
 * every count is the one the player faced at the time.
 */
import { tilesIn } from './askCoach';
import { awayText, tileRole } from './coachText';
import { analyzeDiscards, kindOf, positionFromState, prototypeOf, tileLabel } from './efficiency';
import { compareThrows, copiesInSight, recountThrows, safeThrowAt, type PlayReview, type RecordedDecision, type ReviewedMove } from './playReview';
import type { WinSummary } from './winSummary';
import type { GameState } from '@/models/GameState';

export interface ReviewAskContext {
  review: PlayReview;
  finalState: GameState;
  playerIndex: number;
  win: WinSummary | null;
}

const VERDICT_WORD = { best: 'best', good: 'good', ok: 'OK', mistake: 'a mistake' } as const;

const HELP = 'Ask about a move by its number, or about the hand. Try: **Why was move 5 a mistake?**, '
  + '**What if I threw 3 Dot at move 5?**, **How did the winner win?**, **What was my worst move?** or **When did I throw 6 Bamboo?**';

function header(m: ReviewedMove): string {
  const verdict = m.tags.includes('won') ? 'the winning move' : m.dealtIn ? `${VERDICT_WORD[m.verdict]}, and it lost the hand` : VERDICT_WORD[m.verdict];
  return `**Move ${m.number}: ${m.played}** (${verdict}), with ${m.wallLeft} tiles left in the wall.`;
}

const nameOf = (kind: number) => tileLabel(prototypeOf(kind));
const copies = (n: number, name: string) => (n === 4 ? `all 4 copies of ${name}` : `${n} of the 4 copies of ${name}`);
const betterKind = (m: ReviewedMove) => (m.better?.startsWith('Discard ') ? tilesIn(m.better)[0] : undefined);

/** Why a move was judged as it was, in words: the review's story, or one told from the position. Never odds. */
function why(m: ReviewedMove, d: RecordedDecision | undefined, winNote?: string): string[] {
  if (m.tags.includes('won')) return [winNote ?? m.why];
  if (m.story) return [m.story];
  if (d?.action.type === 'DISCARD') {
    const thrown = kindOf(d.action.tile);
    const alt = betterKind(m);
    const compared = alt !== undefined ? compareThrows(d, thrown, alt) : null;
    if (compared) return [compared.story];
    const position = positionFromState(d.state, d.playerIndex);
    return [`${tileRole(d.action.tile, position.hand, position).long} Throwing it kept you ${awayText(m.shanten)}, and no other throw got you closer or left more draws that help.`];
  }
  return [m.why];
}

/** The review's own account of a move: what was better and why. */
function account(m: ReviewedMove, d: RecordedDecision | undefined, winNote?: string): string[] {
  return [header(m), ...(m.better && !m.tags.includes('won') ? [`Better: ${m.better}.`] : []), ...why(m, d, winNote)];
}

/** Asking to check the numbers: "recount", "how many were left", "what about the discards". */
const RECOUNT = /\b(odds|counts?|recount|left|recalc\w*|verify|check|exposed|table|seen|visible|discard(ed|s)?|chances?|math|numbers?|showing|dead)\b/;

/** The other throw a recount weighs the thrown tile against: the better one, or the runner-up. */
function rivalOf(d: RecordedDecision, thrown: number, alt: number | undefined): number | undefined {
  if (alt !== undefined) return alt;
  const position = positionFromState(d.state, d.playerIndex);
  return analyzeDiscards(position).map(o => kindOf(o.tile)).find(k => k !== thrown);
}

/** Disagreeing with the verdict: "I think 6 Bamboo was fine", "that wasn't a mistake". */
const PUSHBACK = /\b(fine|good|right|ok|okay|correct|disagree|wrong|not (a )?(mistake|bad)|wasn't|was not|isn't|i think|i'd|i would|should(n't)? have|better)\b/;

/**
 * A question or push-back about one move. Naming another tile weighs it against
 * the one thrown; defending the throw gets the verdict argued or conceded.
 */
export function answerMoveQuestion(number: number, question: string, ctx: ReviewAskContext): string[] {
  const m = ctx.review.moves[number - 1];
  if (!m) return [`There's no move ${number}: you made ${ctx.review.moves.length} move${ctx.review.moves.length === 1 ? '' : 's'} this hand, numbered in the play-by-play.`];
  const d = ctx.review.positions[number - 1];
  const q = question.toLowerCase().replace(/[’']/g, "'").replace(/\b(?:move|turn|play|step|#)\s*(?:no\.?|number)?\s*\d{1,3}\b/g, '');
  const winNote = ctx.win?.lines[1];
  const kinds = tilesIn(q);
  if (m.tags.includes('won') || d?.action.type !== 'DISCARD') return account(m, d, winNote);

  const thrown = kindOf(d.action.tile);
  const thrownName = nameOf(thrown);
  const alt = betterKind(m);
  // "Why 6 Bamboo?" asks for the reason; "I think 6 Bamboo was fine" argues with it.
  const defending = !/^\s*why\b/.test(q) && PUSHBACK.test(q) && (!kinds.length || kinds[0] === thrown);
  const rival = rivalOf(d, thrown, alt);
  const recount = (a: number, b: number | undefined) => (b === undefined ? [] : recountThrows(d, a, b) ?? []);
  if (!defending && RECOUNT.test(q) && (!kinds.length || kinds[0] === thrown)) {
    const lines = recount(thrown, rival);
    return lines.length ? lines : account(m, d);
  }
  if (kinds[0] === thrown && !defending) return account(m, d);

  if (defending) {
    return [...defend(), ...recount(thrown, rival)];
  }
  return compare();

  function defend(): string[] {
    if (m.dealtIn) {
      return [
        alt !== undefined ? `**The review stands.** ${thrownName} was fine for your own hand, but it won the hand for someone else.` : `**Fair point.** ${thrownName} was as safe as anything you held: it was bad luck.`,
        ...why(m, d),
      ];
    }
    if (alt === undefined) return [`**Agreed: ${thrownName} was the right throw.**`, ...why(m, d)];
    const safe = safeThrowAt(d);
    if (safe && kindOf(safe.tile) === alt) {
      return [
        `**The review stands: ${nameOf(alt)} was the safer throw.**`,
        `Someone looked close, and ${copies(copiesInSight(d, alt), nameOf(alt))} were in sight against ${copiesInSight(d, thrown)} of ${thrownName}. ${nameOf(alt)} kept you just as close to winning, so the safety came free.`,
      ];
    }
    const c = compareThrows(d, thrown, alt);
    if (!c) return account(m, d);
    if (!c.better) return [`**Fair point: ${thrownName} was just as good as ${nameOf(alt)}.**`, c.story];
    const verdict = `**The review stands: ${nameOf(alt)} was the better throw.**`;
    // The move's note already tells this story on screen, and the recount follows.
    return c.story === m.story ? [verdict] : [verdict, c.story];
  }

  function compare(): string[] {
    if (!kinds.length) return account(m, d);
    const asked = kinds[0];
    const askedName = nameOf(asked);
    const c = compareThrows(d, asked, thrown);
    if (!c) return [`You didn't hold ${askedName} at move ${number}, so it wasn't a choice then. You held: ${handNames(d)}.`];
    const lines = !c.better
      ? [`**${askedName} would have been just as good.**`, c.story]
      : kindOf(c.better.tile) === asked
        ? [`**Yes: ${askedName} was the better throw.**`, c.story]
        : [`**No: ${thrownName} was the better throw here.**`, c.story];
    if (m.dealtIn || safeThrowAt(d)) {
      const [sa, st] = [copiesInSight(d, asked), copiesInSight(d, thrown)];
      lines.push(sa > st
        ? `It was also safer: ${copies(sa, askedName)} were in sight against ${st} of ${thrownName}, so fewer players could have been waiting on it.`
        : `It was no safer, though: ${copies(sa, askedName)} were in sight against ${st} of ${thrownName}.`);
    }
    return [...lines, ...recount(asked, thrown)];
  }
}

function handNames(d: RecordedDecision): string {
  const seen = new Set<number>();
  return d.state.players[d.playerIndex].hand
    .filter(t => !seen.has(kindOf(t)) && seen.add(kindOf(t)))
    .map(tileLabel).join(', ');
}

/** One-tap questions for a single move. */
export function moveQuestions(m: ReviewedMove, ctx: ReviewAskContext): string[] {
  if (m.tags.includes('won')) return ['What did that tile finish?'];
  const d = ctx.review.positions[m.number - 1];
  if (d?.action.type !== 'DISCARD') return ['Why?'];
  const thrown = tileLabel(d.action.tile);
  const alt = betterKind(m);
  return [
    m.verdict === 'best' ? `Why ${thrown}?` : `Why is this ${m.verdict === 'mistake' ? 'a mistake' : 'not the best'}?`,
    ...(alt !== undefined ? [`I think ${thrown} was fine`, `Why ${nameOf(alt)}?`] : []),
    'Recount the tiles',
  ];
}

const mentions = (m: ReviewedMove, kind: number) =>
  new RegExp(`\\b${tileLabel(prototypeOf(kind))}\\b`).test(m.played);

function moveNumberIn(q: string): number | undefined {
  const m = q.match(/\b(?:move|turn|play|step|#)\s*(?:no\.?|number)?\s*(\d{1,3})\b/) ?? q.match(/#(\d{1,3})\b/)
    ?? q.match(/\b(\d{1,3})(?:st|nd|rd|th) (?:move|turn|play)\b/);
  return m ? Number(m[1]) : undefined;
}

/** The reply, as lines; `**text**` marks what to bold. */
export function answerReviewQuestion(question: string, ctx: ReviewAskContext): string[] {
  const q = question.toLowerCase().replace(/[’']/g, "'").trim();
  if (!q) return [HELP];
  const { review, finalState, win } = ctx;
  const { moves } = review;
  const winNote = win?.lines[1];
  const winner = finalState.players.find(p => p.id === finalState.winnerId);
  const you = winner && finalState.players.indexOf(winner) === ctx.playerIndex;

  const number = moveNumberIn(q);
  if (number !== undefined) return answerMoveQuestion(number, question, ctx);

  if (/\b(how|why) did .*\b(win|won)\b|\bwinning (hand|tile)\b|\bmahjong\b|\bhow .*\bwin\b|\bwho won\b/.test(q)) {
    if (!win) return ['Nobody won: the wall ran out before anyone finished a hand.'];
    return win.lines;
  }

  if (/\b(worst|mistakes?|wrong|bad|lose|lost|losing|cost|costly)\b/.test(q)) {
    const worst = [...moves]
      .filter(m => m.verdict === 'mistake' || m.verdict === 'ok')
      .sort((a, b) => Number(!!b.dealtIn) - Number(!!a.dealtIn) || a.efficiency - b.efficiency);
    if (!worst.length) {
      return [winner && !you
        ? `None of your moves were mistakes. ${winner.name} simply finished first.`
        : 'None of your moves were mistakes this hand.'];
    }
    const top = worst[0];
    const rest = worst.slice(1, 3).map(m => `Move ${m.number}: ${m.played}${m.better ? ` (better: ${m.better})` : ''}.`);
    return [...account(top, review.positions[top.number - 1]), ...(rest.length ? [`Also worth a look: ${rest.join(' ')}`] : [])];
  }

  if (/\b(best|good|well|right)\b/.test(q) && !/\bwhy\b/.test(q)) {
    return review.highlights.length ? review.highlights : ['No standout moves this hand.'];
  }

  if (/\b(ready|tenpai|close|closest|how near)\b/.test(q)) {
    const ready = moves.find(m => m.tags.includes('ready'));
    if (ready) return [`You first reached ready (one tile from winning) at **move ${ready.number}**, with ${ready.wallLeft} tiles left in the wall.`];
    const last = [...moves].reverse().find(m => m.shanten >= 0);
    return [last
      ? `You never reached ready. Your last move left you ${last.shanten + 1} tile${last.shanten ? 's' : ''} from winning.`
      : 'You never reached ready this hand.'];
  }

  if (/\befficien|\bscore|%|percent/.test(q)) {
    return [
      `Efficiency compares how many helpful tiles each move kept against the best move at the time, halved for each step further from winning. Yours averaged **${review.averageEfficiency}%** over ${moves.length} moves.`,
      'It measures speed only. A throw that wins the hand for someone else is judged on safety instead, and shows **Dealt in**.',
    ];
  }

  const kinds = tilesIn(q);
  if (kinds.length) {
    const kind = kinds[0];
    const name = tileLabel(prototypeOf(kind));
    const hits = moves.filter(m => mentions(m, kind));
    const winTile = finalState.winningTile && kindOf(finalState.winningTile) === kind && winNote ? [winNote] : [];
    if (!hits.length) return [`You never threw, claimed or passed on ${name} this hand.`, ...winTile];
    const h = hits[0];
    if (hits.length === 1) return h.tags.includes('won') ? account(h, undefined, winNote) : [...account(h, review.positions[h.number - 1]), ...winTile];
    return [
      `${name} came up in ${hits.length} of your moves:`,
      ...hits.map(m => `Move ${m.number}: ${m.played} (${m.dealtIn ? 'dealt in' : VERDICT_WORD[m.verdict]}).`),
      `Ask about one by number, e.g. **Why move ${hits[hits.length - 1].number}?**`,
    ];
  }

  return [HELP];
}

/** One-tap questions for this hand: the move that cost the most, and how it ended. */
export function reviewQuestions(ctx: ReviewAskContext): string[] {
  const { moves } = ctx.review;
  const chips: string[] = [];
  const winner = ctx.finalState.players.find(p => p.id === ctx.finalState.winnerId);
  if (winner && ctx.win) chips.push(ctx.finalState.players.indexOf(winner) === ctx.playerIndex ? 'How did I win?' : `How did ${winner.name} win?`);
  const worst = [...moves]
    .filter(m => m.verdict === 'mistake')
    .sort((a, b) => Number(!!b.dealtIn) - Number(!!a.dealtIn) || a.efficiency - b.efficiency)[0];
  if (worst) {
    chips.push(`Why was move ${worst.number} a mistake?`);
    const tile = worst.better?.replace(/^Discard /, '');
    if (tile && worst.played.startsWith('Discarded')) chips.push(`What if I threw ${tile} at move ${worst.number}?`);
  }
  chips.push('When was I closest to winning?');
  return chips.slice(0, 4);
}
