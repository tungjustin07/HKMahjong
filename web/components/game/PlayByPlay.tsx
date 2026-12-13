'use client';

import type { PlayReview, Verdict } from '@/engine/playReview';
import { GameResultsSectionLabel } from './GameResultsChrome';
import Emphasis from './Emphasis';

const VERDICT: Record<Verdict, { label: string; cls: string }> = {
  best: { label: 'Best', cls: 'bg-success text-success-foreground' },
  good: { label: 'Good', cls: 'bg-info text-white' },
  ok: { label: 'OK', cls: 'bg-highlight text-white' },
  mistake: { label: 'Mistake', cls: 'bg-accent text-accent-foreground' },
};

function away(shanten: number) {
  if (shanten === 0) return '1 tile from winning';
  return `${shanten + 1} tiles from winning`;
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="font-sans text-xs font-semibold md:text-sm">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 font-sans text-xs leading-snug md:text-sm">
        {items.map(item => <li key={item}><Emphasis text={item} /></li>)}
      </ul>
    </div>
  );
}

/**
 * Every decision of the hand, scored against the tutor's read of the table at
 * that moment. `outcome` ("You won", "Hana won") heads the summary; `expanded`
 * opens the move list; `winNote` says what the winning tile finished.
 */
export default function PlayByPlay({ review, outcome, expanded = false, winNote }: {
  review: PlayReview; outcome?: string; expanded?: boolean; winNote?: string;
}) {
  if (review.moves.length === 0) return null;
  const { tally } = review;
  return (
    <div className="mb-4 space-y-3 text-left" data-testid="play-by-play">
      <GameResultsSectionLabel>Play-by-play</GameResultsSectionLabel>
      <p className="font-sans text-xs md:text-sm">
        {outcome && <span className="font-semibold">{outcome}. </span>}
        <span className="font-semibold">Efficiency {review.averageEfficiency}%</span> over {review.moves.length} moves:{' '}
        {tally.best} best, {tally.good} good, {tally.ok} OK, {tally.mistake} mistake{tally.mistake === 1 ? '' : 's'}.
        <span className="block text-muted-foreground">Efficiency = helpful tiles a move kept vs the best move, halved for each tile it put you further from winning.</span>
      </p>
      {review.takeaways.length > 0 && <List title="Lessons from this hand" items={review.takeaways} />}
      {review.highlights.length > 0 && <List title="Good plays" items={review.highlights} />}
      {review.lowlights.length > 0 && <List title="Costly plays" items={review.lowlights} />}
      <details open={expanded}>
        <summary className="cursor-pointer font-sans text-xs font-semibold md:text-sm">Every move, scored</summary>
        <ol className="mt-2 space-y-2">
          {review.moves.map(m => m.tags.includes('won') ? (
            // Efficiency means nothing for the winning move: say what the tile finished instead.
            <li key={m.number} className="rounded-md border border-success/40 p-2 font-sans text-xs md:text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{m.number}. {m.played}</span>
                <span className={`rounded px-1.5 py-px text-[10px] uppercase tracking-wide ${VERDICT.best.cls}`}>Mahjong</span>
                <span className="text-muted-foreground">{m.wallLeft} in wall</span>
              </div>
              <p className="mt-1 leading-snug text-muted-foreground"><Emphasis text={winNote ?? m.why} /></p>
            </li>
          ) : (
            <li key={m.number} className="rounded-md border border-border/30 p-2 font-sans text-xs md:text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{m.number}. {m.played}</span>
                <span className={`rounded px-1.5 py-px text-[10px] uppercase tracking-wide ${VERDICT[m.verdict].cls}`}>
                  {VERDICT[m.verdict].label}
                </span>
                {/* A throw that lost the hand isn't judged on speed: the % would read as praise. */}
                {m.dealtIn ? <span className="font-semibold text-accent">Dealt in</span> : <span className="tabular-nums">{m.efficiency}%</span>}
                <span className="text-muted-foreground">{m.wallLeft} in wall · {away(m.shanten)}</span>
              </div>
              {/* Best and good moves need no explanation: the move line is enough. */}
              {m.story && (
                <>
                  {m.better && <p className="mt-1">Better: {m.better}</p>}
                  <p className="mt-1 leading-snug text-muted-foreground"><Emphasis text={m.story} /></p>
                </>
              )}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
