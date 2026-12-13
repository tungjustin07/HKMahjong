/**
 * Answers a typed question about a finished hand ("why was move 24 a
 * mistake?", "what if I threw 3 Bamboo at move 12?", "how did Mei win?") from
 * the review and the table as it stood before each of the player's moves.
 * Questions about one move replay that position through the live coach, so
 * every count is the one the player faced at the time.
 */
import { answerQuestion, tilesIn } from './askCoach';
import { kindOf, prototypeOf, tileLabel } from './efficiency';
import type { PlayReview, ReviewedMove } from './playReview';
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

/** The review's own account of a move: what was better and why. */
function account(m: ReviewedMove, winNote?: string): string[] {
  if (m.tags.includes('won')) return [header(m), winNote ?? m.why];
  return [header(m), ...(m.better ? [`Better: ${m.better}.`] : []), m.story ?? m.why];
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
  if (number !== undefined) {
    const m = moves[number - 1];
    if (!m) return [`There's no move ${number}: you made ${moves.length} move${moves.length === 1 ? '' : 's'} this hand, numbered in the play-by-play.`];
    const lines = account(m, winNote);
    // A tile named alongside the move: replay that position and compare, as the live coach would have.
    const d = review.positions[number - 1];
    const asked = tilesIn(q.replace(/\b(?:move|turn|play|step|#)\s*(?:no\.?|number)?\s*\d{1,3}\b/, ''));
    if (d && asked.length && !m.tags.includes('won')) {
      // On a discard, weigh the named tile against the one actually thrown, not against the hint's runner-up.
      const thrown = d.action.type === 'DISCARD' ? d.action.tile : undefined;
      const compare = thrown && kindOf(thrown) !== asked[0] ? `${tileLabel(prototypeOf(asked[0]))} vs ${tileLabel(thrown)}` : question;
      const replay = answerQuestion(compare, { state: d.state, playerIndex: d.playerIndex, claims: d.claims });
      lines.push('**At that moment:**', ...replay);
    }
    return lines;
  }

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
    return [...account(top), ...(rest.length ? [`Also worth a look: ${rest.join(' ')}`] : [])];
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
    if (hits.length === 1) return hits[0].tags.includes('won') ? account(hits[0], winNote) : [...account(hits[0]), ...winTile];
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
