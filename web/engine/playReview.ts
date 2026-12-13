/**
 * Post-hand play-by-play: each decision the player made, scored against the
 * tutor's own analysis of the table at that moment.
 *
 * The turn history logs discards but not draws, so a hand can't be replayed
 * from it. The controller records the state before each human move instead
 * (lib/decisionLog.ts), and this module reads those snapshots.
 */

import { GameState } from '@/models/GameState';
import { Tile, TileType } from '@/models/Tile';
import { AvailableClaim, GameAction } from './types';
import { canDeclareSelfDrawnWin } from './turnManager';
import { isOpponentDangerous } from './ai/aiUtils';
import { ClaimChoice, DiscardOption, Position, analyzeDiscards, kindOf, positionFromState, tileLabel } from './efficiency';
import { awayText, capitalize, claimLabel, compareTiles, tileRole } from './coachText';
import { judgeClaims, minFaanOf, safeReason, safeThrow } from './tutor';

export interface RecordedDecision {
  /** The table just before the move. */
  state: GameState;
  playerIndex: number;
  action: GameAction;
  /** Claims open to the player, for a move made in a claim window. */
  claims: AvailableClaim[];
}

export type Verdict = 'best' | 'good' | 'ok' | 'mistake';

export interface ReviewedMove {
  number: number;
  /** Tiles left in the wall when the move was made. */
  wallLeft: number;
  /** "Discarded 6 Bamboo", "Passed on 2 Character", "Pung Red Dragon" */
  played: string;
  /** The tutor's pick, when it differs from what was played. */
  better?: string;
  /** 0-100: helpful tiles kept against the best move, halved for each tile further from winning. */
  efficiency: number;
  verdict: Verdict;
  /** Tiles away from ready after the move. */
  shanten: number;
  why: string;
  /**
   * For OK moves and mistakes: what happened in plain words, without odds.
   * Best and good moves have none; the play-by-play shows just the move.
   */
  story?: string;
  /** This discard was the tile an opponent won on. */
  dealtIn?: boolean;
  /** Tags the takeaways are built from. */
  tags: string[];
}

export interface PlayReview {
  moves: ReviewedMove[];
  averageEfficiency: number;
  tally: Record<Verdict, number>;
  highlights: string[];
  lowlights: string[];
  takeaways: string[];
  /** The table before each move, in step with `moves`, so questions about a move can replay it. */
  positions: RecordedDecision[];
}

export function efficiencyScore(
  chosen: { shanten: number; tiles: number },
  best: { shanten: number; tiles: number },
): number {
  const ratio = best.tiles > 0 ? Math.min(chosen.tiles / best.tiles, 1) : 1;
  const steps = Math.max(chosen.shanten - best.shanten, 0);
  return Math.round(100 * ratio * 0.5 ** steps);
}

function verdictFor(efficiency: number): Verdict {
  if (efficiency >= 100) return 'best';
  if (efficiency >= 85) return 'good';
  if (efficiency >= 60) return 'ok';
  return 'mistake';
}

type MoveCore = Omit<ReviewedMove, 'number' | 'wallLeft'>;

function reviewDiscard(d: RecordedDecision, tile: Tile, finalState: GameState): MoveCore {
  const position = positionFromState(d.state, d.playerIndex);
  const options = analyzeDiscards(position);
  const best = options[0];
  const chosen = options.find(o => kindOf(o.tile) === kindOf(tile)) ?? best;
  const label = tileLabel(tile);
  const played = `Discarded ${label}`;
  const role = tileRole(tile, position.hand, position);
  const tags: string[] = [];

  if (canDeclareSelfDrawnWin(d.state, d.playerIndex)) {
    return {
      played, better: 'Declare Mahjong', efficiency: 0, verdict: 'mistake', shanten: chosen.shanten, tags: ['missed-win'],
      why: 'Your hand was already complete: you could have declared Mahjong instead of discarding.',
      story: 'Your hand was already complete when you drew. Declaring Mahjong would have ended the hand as a win. **Always check for a win before you throw.**',
    };
  }

  let efficiency = efficiencyScore(chosen, best);
  let verdict = verdictFor(efficiency);
  let why: string;
  const sameKind = kindOf(chosen.tile) === kindOf(best.tile);

  if (chosen.shanten > best.shanten) {
    why = `Put you a tile further from winning: ${role.short}. Discarding ${tileLabel(best.tile)} kept you ${awayText(best.shanten)}.`;
  } else if (chosen.tiles < best.tiles) {
    why = `Left ${chosen.tiles} helpful tiles where ${tileLabel(best.tile)} left ${best.tiles} (${chosen.nextDraw}% vs ${best.nextDraw}% per draw).${role.breaks ? ` ${capitalize(role.short)}.` : ''}`;
  } else if (chosen.faanValue > best.faanValue && !sameKind) {
    efficiency = Math.min(efficiency, 95);
    verdict = 'good';
    why = `Same speed as ${tileLabel(best.tile)}, but a pung of ${label} scores ${chosen.faanValue} faan. On a tie, throw the tile that scores nothing.`;
    tags.push('threw-faan');
  } else {
    why = `Best choice: ${role.short}, and it kept ${chosen.tiles} ${chosen.shanten === 0 ? 'winning' : 'helpful'} tiles (${chosen.nextDraw}% per draw).`;
  }

  // Someone looked close: the safest same-speed throw is the right one, as the live hint says.
  const safe = safeThrow(d.state, d.playerIndex, options, position);
  const followedSafe = !!safe && kindOf(safe.tile) === kindOf(tile);
  if (followedSafe) {
    efficiency = 100;
    verdict = 'best';
    why = `Safe throw. ${safeReason(d.state, d.playerIndex, safe, best, position)}`;
    tags.push('safe-throw');
  } else if (safe && verdict === 'best') {
    efficiency = Math.min(efficiency, 95);
    verdict = 'good';
    why = `Fast, but ${safeReason(d.state, d.playerIndex, safe, best, position).replace(/ It keeps you.*$/, '')} ${tileLabel(safe.tile)} was the safer throw at the same speed.`;
  }
  const target = safe ?? best;

  if (role.breaks && role.short.includes('pair') && verdict !== 'best') tags.push('broke-pair');
  if (verdict !== 'best' && best.tile.type === TileType.HONOR && best.faanValue === 0 && tile.type === TileType.SUIT) {
    tags.push('kept-guest-honor');
  }
  if (chosen.shanten === 0) tags.push('ready');

  let story = verdict === 'ok' || verdict === 'mistake' ? discardStory(tile, chosen, best, position) : undefined;

  let dealtIn = false;
  let better = verdict === 'best' ? undefined : `Discard ${tileLabel(target.tile)}`;
  if (finalState.winnerId && !finalState.isSelfDrawn && finalState.winningTile?.id === tile.id) {
    dealtIn = true;
    tags.push('dealt-in');
    const winnerIndex = finalState.players.findIndex(p => p.id === finalState.winnerId);
    const winner = finalState.players[winnerIndex];
    const who = winner?.name ?? 'an opponent';
    const warned = winnerIndex >= 0 && isOpponentDangerous(d.state, winnerIndex);
    // Safer means more copies in sight than the tile thrown; the fastest tile is no answer when it is the one that lost.
    const seen = (o: DiscardOption) => position.visible[kindOf(o.tile)];
    const thrownSeen = position.visible[kindOf(tile)];
    const sameSpeed = safestSameSpeed(options, best, position.visible);
    const safer = sameSpeed && seen(sameSpeed) > thrownSeen ? sameSpeed : undefined;
    const slowerSafe = safer ? undefined : options
      .filter(o => seen(o) >= 3 && seen(o) > thrownSeen)
      .sort((a, b) => a.shanten - b.shanten || b.tiles - a.tiles)[0];
    const alt = safer ?? slowerSafe;
    // Following the safe pick and still dealing in is bad luck, not a mistake.
    verdict = alt && !followedSafe ? 'mistake' : 'ok';
    better = alt ? `Discard ${tileLabel(alt.tile)}` : undefined;
    why += ` ${capitalize(who)} won on this tile.`;
    if (warned) why += ` They had ${winner.melds.length} exposed sets, a sign they were close.`;
    if (alt) why += ` ${tileLabel(alt.tile)} (${seen(alt)} of 4 copies visible) was a safer throw${safer ? ' at the same speed' : ''}.`;
    // Tell the story against the tile named as better, so the two never point at different tiles.
    const saferWasFaster = safer && (safer.shanten < chosen.shanten || (safer.shanten === chosen.shanten && safer.tiles > chosen.tiles));
    const lead = saferWasFaster
      ? discardStory(tile, chosen, safer, position)
      : safer
        ? `${label} was a fast throw for your own hand.`
        : story ?? `${label} was the most efficient throw for your own hand.`;
    story = `${lead} Then ${who} won off it.`
      + (warned ? ` They had ${winner.melds.length} sets out on the table, a sign they were close.` : '')
      + (safer
        ? ` ${tileLabel(safer.tile)} kept you just as close to winning, and with ${seen(safer) === 4 ? 'all 4 of its copies' : `${seen(safer)} of its 4 copies`} already in sight, few players could still be waiting on it.`
        : slowerSafe
          ? ` ${tileLabel(slowerSafe.tile)} would have cost you some speed (${awayText(slowerSafe.shanten)}), but with ${seen(slowerSafe)} of its 4 copies in sight it was close to safe.`
          : ` Nothing in your hand was clearly safer: ${thrownSeen} of the 4 copies of ${label} were in sight, as many as any other tile you held. That one was bad luck.`)
      + ' **When someone looks close, throw tiles that are already showing.**';
  }
  if (!dealtIn && story && safe && !followedSafe) {
    story += ` And with someone close, ${tileLabel(safe.tile)} was the throw: ${safeReason(d.state, d.playerIndex, safe, best, position)}`;
  }

  return {
    played,
    ...(better ? { better } : {}),
    efficiency, verdict, shanten: chosen.shanten, why, tags,
    ...(story ? { story } : {}),
    ...(dealtIn ? { dealtIn } : {}),
  };
}

const names = (kinds: { tile: Tile }[], joiner = 'or') => {
  const labels = [...kinds].sort((a, b) => compareTiles(a.tile, b.tile)).map(k => tileLabel(k.tile));
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} ${joiner} ${labels[labels.length - 1]}` : labels[0];
};

/** The draws a throw stopped from helping. Early in a hand the list runs long: name a few and count the rest. */
export function lostDraws(lost: { tile: Tile }[]): string {
  return lost.length <= 4 ? `drawing ${names(lost)}` : `${lost.length} different draws, such as ${names(lost.slice(0, 3), 'and')},`;
}

/** What the throw did to the hand, told as what you were holding and what it cost, not as odds. */
function discardStory(tile: Tile, chosen: DiscardOption, best: DiscardOption, position: Position): string {
  const label = tileLabel(tile);
  const bestLabel = tileLabel(best.tile);
  const thrown = tileRole(tile, position.hand, position);
  const better = tileRole(best.tile, position.hand, position);
  const parts = [thrown.long, `${bestLabel} was the tile to let go: ${better.short}.`];

  if (chosen.shanten > best.shanten) {
    parts.push(`Throwing ${bestLabel} would have left you ${awayText(best.shanten)}. Throwing ${label} left you ${awayText(chosen.shanten)}, so you needed an extra good draw just to get back to where you were.`);
  } else {
    const kept = new Set(chosen.kinds.map(k => kindOf(k.tile)));
    const lost = best.kinds.filter(k => !kept.has(kindOf(k.tile)));
    const draws = lostDraws(lost);
    parts.push(lost.length
      ? `Both throws left you ${awayText(best.shanten)}, but with ${label} still in your hand, ${draws} would have moved you forward. Once ${label} was gone, ${lost.length === 1 ? 'that draw did' : 'those draws did'} nothing for you.`
      : `Both throws left you ${awayText(best.shanten)} and wanted much the same tiles, but more copies of the ones ${label} left you waiting on were already on the table.`);
  }
  // A loose tile to throw instead is the lesson; failing that, breaking a pair or set that cost a step.
  const brokePairOrSet = thrown.breaks && /pair|set/.test(thrown.short) && chosen.shanten > best.shanten;
  parts.push(`**${better.breaks || brokePairOrSet ? thrown.lesson : better.lesson}**`);
  return parts.join(' ');
}

export interface ThrowComparison {
  /** The faster throw, or null when the two were as good as each other. */
  better: DiscardOption | null;
  /** What each throw did to the hand, told without odds. */
  story: string;
}

/**
 * Two throws from the same position, weighed in plain words: which kept the
 * hand closer to winning and which draws each one gave up. Null when either
 * tile wasn't in the hand.
 */
export function compareThrows(d: RecordedDecision, a: number, b: number): ThrowComparison | null {
  const position = positionFromState(d.state, d.playerIndex);
  const options = analyzeDiscards(position);
  const [oa, ob] = [a, b].map(k => options.find(o => kindOf(o.tile) === k));
  if (!oa || !ob) return null;
  const tie = oa.shanten === ob.shanten && oa.tiles === ob.tiles;
  if (tie && oa.faanValue !== ob.faanValue) {
    // Same speed: the review keeps the tile whose pung would score.
    const [keep, toss] = oa.faanValue > ob.faanValue ? [oa, ob] : [ob, oa];
    return {
      better: toss,
      story: `Both left you ${awayText(oa.shanten)} with the same draws helping, but a pung of ${tileLabel(keep.tile)} scores ${keep.faanValue} faan and ${tileLabel(toss.tile)} scores nothing, so ${tileLabel(toss.tile)} was the one to let go. **On a tie, throw the tile that scores nothing.**`,
    };
  }
  if (tie) {
    const ra = tileRole(oa.tile, position.hand, position);
    const rb = tileRole(ob.tile, position.hand, position);
    return {
      better: null,
      story: `Throwing either left you ${awayText(oa.shanten)}, and the same number of draws would have helped. ${tileLabel(oa.tile)}: ${ra.short}. ${tileLabel(ob.tile)}: ${rb.short}.`,
    };
  }
  const aFirst = oa.shanten < ob.shanten || (oa.shanten === ob.shanten && oa.tiles > ob.tiles);
  const [better, worse] = aFirst ? [oa, ob] : [ob, oa];
  return { better, story: discardStory(worse.tile, worse, better, position) };
}

/** The safe same-speed throw at this move, when someone looked close. */
export function safeThrowAt(d: RecordedDecision): DiscardOption | undefined {
  const position = positionFromState(d.state, d.playerIndex);
  return safeThrow(d.state, d.playerIndex, analyzeDiscards(position), position);
}

/** Copies of a tile in sight at this move, the safety measure the review uses. */
export function copiesInSight(d: RecordedDecision, kind: number): number {
  return positionFromState(d.state, d.playerIndex).visible[kind];
}

function safestSameSpeed(options: DiscardOption[], best: DiscardOption, visible: number[]): DiscardOption | undefined {
  return options
    .filter(o => o.shanten === best.shanten)
    .sort((a, b) => visible[kindOf(b.tile)] - visible[kindOf(a.tile)] || b.tiles - a.tiles)[0];
}

const sameTiles = (a: Tile[], b: Tile[]) => a.length === b.length && a.every(t => b.some(u => u.id === t.id));

function reviewClaim(d: RecordedDecision, action: GameAction): MoveCore | null {
  const discarded = d.state.lastDiscardedTile;
  if (!discarded) return null;
  const position = positionFromState(d.state, d.playerIndex);
  const flowers = d.state.players[d.playerIndex].flowers;
  const judged = judgeClaims(position, discarded, d.claims, minFaanOf(d.state), flowers);
  const pass = judged.choices[0];
  const chosen: ClaimChoice = action.type === 'CLAIM'
    ? judged.choices.find(c => c.kind === action.claimType
        && (c.kind !== 'chow' || sameTiles(c.tilesFromHand, action.tilesFromHand))) ?? pass
    : pass;
  const { pick } = judged;
  const label = tileLabel(discarded);
  const played = chosen.kind === 'pass' ? `Passed on ${label}` : claimLabel(chosen, discarded);
  const same = chosen === pick || (chosen.kind === pick.kind && chosen.kind !== 'chow');

  if (pick.kind === 'win' && chosen.kind !== 'win') {
    return {
      played, better: 'Declare Mahjong', efficiency: 0, verdict: 'mistake', shanten: pass.shanten, tags: ['missed-win'],
      why: `The ${label} completed your hand. Passing on a win is almost never right.`,
      story: `The ${label} someone threw was the last tile your hand needed. Claiming it would have won the hand on the spot. **Always take the win.**`,
    };
  }
  if (chosen.kind === 'win') {
    return { played: `Won on ${label}`, efficiency: 100, verdict: 'best', shanten: -1, tags: ['won'], why: 'You took the winning tile.' };
  }

  const tags = [same ? 'claim-right' : chosen.kind === 'pass' ? 'missed-claim' : 'bad-claim'];
  if (!same && judged.rule === 'widens') tags.push('missed-widening');
  if (same && judged.topClaim && pick.kind === 'pass') tags.push('resisted-claim');
  const efficiency = same ? 100 : Math.min(efficiencyScore(chosen, pick), 95);
  const verdict = same ? 'best' : verdictFor(efficiency);
  const pickName = pick.kind === 'pass' ? 'Passing' : claimLabel(pick, discarded);
  const concealed = position.melds.every(m => m.isConcealed);
  return {
    played,
    ...(same ? {} : { better: pick.kind === 'pass' ? 'Pass' : claimLabel(pick, discarded) }),
    ...(verdict === 'ok' || verdict === 'mistake'
      ? { story: claimStory(judged, chosen, pass, label, claimLabel(chosen, discarded), pickName, concealed, minFaanOf(d.state)) }
      : {}),
    efficiency,
    verdict,
    shanten: chosen.shanten,
    tags,
    why: same
      ? `Right call: ${judged.reason}.`
      : `${pickName} was better: ${judged.reason}. You got ${awayText(chosen.shanten)} with ${chosen.tiles} helpful tiles; ${pick.kind === 'pass' ? 'passing' : 'the claim'} gave ${awayText(pick.shanten)} with ${pick.tiles}.`,
  };
}

/** Why the claim call cost you, in words. */
function claimStory(
  judged: ReturnType<typeof judgeClaims>,
  chosen: ClaimChoice,
  pass: ClaimChoice,
  label: string,
  chosenName: string,
  pickName: string,
  concealed: boolean,
  minFaan: number,
): string {
  const { pick, rule } = judged;
  if (pick.kind === 'pass') {
    switch (rule) {
      case 'setback':
        return `To take the ${label} you had to give up tiles that were already working. Your hand went from ${awayText(pass.shanten)} to ${awayText(chosen.shanten)}. Passing kept it whole. **Only claim when it moves you forward.**`;
      case 'faan-min':
        return `This table needs ${minFaan} faan to win. After the ${chosenName}, your hand had no way left to reach that, so it could no longer win however well the draws went. **Don't open a hand that can't reach the minimum.**`;
      default:
        return `The ${chosenName} didn't get you any closer to winning${concealed ? '. It also showed everyone part of your hand and gave up the 1 faan for a concealed hand' : ''}. Passing would have kept your options open for the same progress. **Only claim when it moves you forward.**`;
    }
  }
  switch (rule) {
    case 'closer':
      return `Taking the ${label} would have finished a set with someone else's tile and moved you from ${awayText(pass.shanten)} to ${awayText(pick.shanten)}, without waiting for your own draw.${judged.gain(pick) > 0 ? ` A pung of it also scores ${judged.gain(pick)} faan.` : ''} **Claim when it gets you closer to winning.**`;
    case 'faan':
      return `A pung of ${label} scores ${judged.gain(pick)} faan, and taking it cost you nothing in speed. Passing left those points on the table. **A pung of a dragon or your own wind is free faan: take it.**`;
    case 'widens':
      return `Claiming wouldn't have moved you closer by itself, but the hand it left could use many more kinds of tiles, so far more of your next draws would have helped. **Claim when it gives you many more tiles to win with.**`;
    case 'kong':
      return `Your hand was already open, so the kong cost nothing and would have given you an extra tile to draw. **Once your hand is open, take the kong.**`;
    default:
      return `${pickName} was the better call: ${judged.reason}.`;
  }
}

function reviewMove(d: RecordedDecision, finalState: GameState): MoveCore | null {
  const { action } = d;
  switch (action.type) {
    case 'DISCARD':
      return reviewDiscard(d, action.tile, finalState);
    case 'CLAIM':
    case 'PASS':
      return d.state.turnPhase === 'claim' && d.claims.length > 0 ? reviewClaim(d, action) : null;
    case 'DECLARE_WIN':
      return { played: 'Declared Mahjong', efficiency: 100, verdict: 'best', shanten: -1, tags: ['won'], why: 'You completed the hand.' };
    case 'DECLARE_KONG':
      return {
        played: `Declared a kong of ${tileLabel(action.tile)}`, efficiency: 100, verdict: 'best', shanten: 0, tags: [],
        why: 'Four of a kind is still one set, and the kong draws you a replacement tile.',
      };
    default:
      return null;
  }
}

const count = (moves: ReviewedMove[], tag: string) => moves.filter(m => m.tags.includes(tag)).length;

/** Each takeaway leads with its lesson in `**bold**`, then the evidence from this hand. */
function buildTakeaways(moves: ReviewedMove[], finalState: GameState, playerIndex: number): string[] {
  const out: string[] = [];
  const times = (n: number) => (n === 1 ? 'once' : `${n} times`);
  const brokePairs = count(moves, 'broke-pair');
  if (brokePairs > 0) {
    out.push(`**Throw lone tiles before pairs.** You broke a pair ${times(brokePairs)} when a lone tile cost less. A pair is your head or a pung in waiting.`);
  }
  const guest = count(moves, 'kept-guest-honor');
  if (guest > 0) {
    out.push(`**Throw lone winds that don't score first.** You threw a number tile ${times(guest)} while holding one. Winds can't make runs.`);
  }
  if (count(moves, 'threw-faan') > 0) {
    out.push('**On a tie, keep the dragon or your own wind.** A pung of it is free faan.');
  }
  const missed = count(moves, 'missed-claim') + count(moves, 'missed-widening');
  if (missed > 0) {
    out.push(`**Take claims that move you forward.** You passed ${times(missed)} when claiming would have sped you up.`);
  }
  const bad = count(moves, 'bad-claim');
  if (bad > 0) {
    out.push(`**Claim only for progress or faan.** ${bad} claim${bad > 1 ? 's' : ''} didn't move your hand forward, and each one showed your tiles.`);
  }
  if (count(moves, 'missed-win') > 0) {
    out.push('**Always take the win.** You had Mahjong and played on.');
  }
  if (count(moves, 'dealt-in') > 0) {
    out.push('**When someone looks close, throw tiles already in sight.** Your discard won the hand for them; a tile with 3 of 4 copies showing is the safest.');
  }
  const last = moves[moves.length - 1];
  const player = finalState.players[playerIndex];
  if (!finalState.winnerId || finalState.winnerId !== player.id) {
    const readyMove = moves.find(m => m.tags.includes('ready'));
    out.push(readyMove
      ? `You reached ready on move ${readyMove.number}. Were your winning tiles still live, or mostly in sight already?`
      : `You finished ${awayText(last?.shanten ?? 0)}. Find the move where the hand stalled.`);
  }
  const worst = [...moves].sort((a, b) => a.efficiency - b.efficiency)[0];
  if (worst && worst.efficiency < 85) {
    out.push(`Replay move ${worst.number} (${worst.played.toLowerCase()}): next time, check the hint's table and count the tiles that help before you throw.`);
  }
  return out.slice(0, 5);
}

export function reviewPlay(decisions: RecordedDecision[], finalState: GameState, playerIndex: number): PlayReview {
  const moves: ReviewedMove[] = [];
  const positions: RecordedDecision[] = [];
  for (const d of decisions) {
    if (d.playerIndex !== playerIndex) continue;
    const core = reviewMove(d, finalState);
    if (!core) continue;
    moves.push({ number: moves.length + 1, wallLeft: d.state.wall.length, ...core });
    positions.push(d);
  }

  const tally: Record<Verdict, number> = { best: 0, good: 0, ok: 0, mistake: 0 };
  for (const m of moves) tally[m.verdict]++;
  const scored = moves.filter(m => !m.tags.includes('won'));
  const averageEfficiency = scored.length
    ? Math.round(scored.reduce((sum, m) => sum + m.efficiency, 0) / scored.length)
    : 100;

  const highlights: string[] = [];
  const discards = moves.filter(m => m.played.startsWith('Discarded'));
  const bestDiscards = discards.filter(m => m.verdict === 'best').length;
  if (discards.length) {
    highlights.push(`${bestDiscards} of your ${discards.length} discards were the most efficient choice on the table.`);
  }
  for (const m of moves) {
    if (m.tags.includes('claim-right') && !m.played.startsWith('Passed')) highlights.push(`Move ${m.number}: ${m.played}. ${m.why}`);
    if (m.tags.includes('resisted-claim')) highlights.push(`Move ${m.number}: ${m.played}. ${m.why}`);
  }
  const ready = moves.find(m => m.tags.includes('ready'));
  if (ready) highlights.push(`Move ${ready.number}: you reached ready with ${ready.wallLeft} tiles left in the wall.`);
  if (moves.some(m => m.tags.includes('won'))) highlights.push('You won the hand.');

  const lowlights = [...moves]
    .filter(m => m.verdict === 'mistake' || m.verdict === 'ok')
    // The throw that lost the hand leads, though its speed score can be 100.
    .sort((a, b) => Number(!!b.dealtIn) - Number(!!a.dealtIn) || a.efficiency - b.efficiency)
    .slice(0, 3)
    .map(m => `Move ${m.number}: ${m.played}${m.better ? ` (better: ${m.better})` : ''}. ${m.story ?? m.why}`);

  return {
    moves,
    positions,
    averageEfficiency,
    tally,
    highlights: highlights.slice(0, 4),
    lowlights,
    takeaways: buildTakeaways(moves, finalState, playerIndex),
  };
}
