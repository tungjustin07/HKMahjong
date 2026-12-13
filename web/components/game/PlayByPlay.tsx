'use client';

import { useState } from 'react';
import type { PlayReview, ReviewedMove, Verdict } from '@/engine/playReview';
import { QuestionBox } from './AskBox';
import { GameResultsSectionLabel } from './GameResultsChrome';
import Emphasis from './Emphasis';

/** Questions and push-back on single moves, when the review can answer them. */
export interface MoveAsk {
  chips: (m: ReviewedMove) => string[];
  answer: (m: ReviewedMove, question: string) => string[];
}

function AskToggle({ m, open, onToggle }: { m: ReviewedMove; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`Ask about move ${m.number}`}
      onClick={onToggle}
      className="ml-auto min-h-8 rounded-full border border-info/60 px-3 text-xs font-semibold text-info"
    >
      {open ? 'Close' : 'Ask'}
    </button>
  );
}

function AskPanel({ m, ask }: { m: ReviewedMove; ask: MoveAsk }) {
  return (
    <QuestionBox
      label={`Ask about move ${m.number}`}
      placeholder="Ask or push back"
      chips={ask.chips(m)}
      answer={q => ask.answer(m, q)}
      className="mt-2 space-y-2 border-t border-border/60 pt-2"
    />
  );
}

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
export default function PlayByPlay({ review, outcome, expanded = false, winNote, ask }: {
  review: PlayReview; outcome?: string; expanded?: boolean; winNote?: string; ask?: MoveAsk;
}) {
  // One move's questions open at a time, below that move's own explanation.
  const [openMove, setOpenMove] = useState<number | null>(null);
  if (review.moves.length === 0) return null;
  const toggle = (n: number) => setOpenMove(o => (o === n ? null : n));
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
                {ask && <AskToggle m={m} open={openMove === m.number} onToggle={() => toggle(m.number)} />}
              </div>
              <p className="mt-1 leading-snug text-muted-foreground"><Emphasis text={winNote ?? m.why} /></p>
              {ask && openMove === m.number && <AskPanel m={m} ask={ask} />}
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
                {ask && <AskToggle m={m} open={openMove === m.number} onToggle={() => toggle(m.number)} />}
              </div>
              {/* Best and good moves need no explanation: the move line is enough. */}
              {m.story && (
                <>
                  {m.better && <p className="mt-1">Better: {m.better}</p>}
                  <p className="mt-1 leading-snug text-muted-foreground"><Emphasis text={m.story} /></p>
                </>
              )}
              {ask && openMove === m.number && <AskPanel m={m} ask={ask} />}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
