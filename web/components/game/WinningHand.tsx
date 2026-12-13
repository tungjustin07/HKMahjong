'use client';

import type { WinGroup, WinSummary } from '@/engine/winSummary';
import { GameResultsSectionLabel } from './GameResultsChrome';
import Emphasis from './Emphasis';
import RetroTile from './RetroTile';

const LABEL: Record<WinGroup['kind'], string> = {
  run: 'Run', pung: 'Pung', kong: 'Kong', pair: 'Pair', orphans: 'Thirteen Orphans',
};

/** The winning hand split into its sets and pair, winning tile ringed, with how it won. */
export default function WinningHand({ summary }: { summary: WinSummary }) {
  return (
    <section className="mb-4 text-left" aria-label="Winning hand" data-testid="winning-hand">
      <GameResultsSectionLabel>{summary.winner === 'You' ? 'Your winning hand' : `${summary.winner}'s winning hand`}</GameResultsSectionLabel>
      <ul className="flex flex-wrap justify-center gap-x-3 gap-y-2">
        {summary.groups.map((g, i) => (
          <li key={i} className="flex flex-col items-center">
            <div className="flex gap-px">
              {g.tiles.map(t => (
                <span
                  key={t.id}
                  className={t.id === summary.winningTileId ? 'rounded-sm ring-2 ring-highlight' : undefined}
                >
                  <RetroTile tile={t} size="sm" />
                </span>
              ))}
            </div>
            <span className="mt-0.5 font-sans text-[10px] text-muted-foreground">
              {LABEL[g.kind]}{g.shown ? ' · shown' : ''}{g.winning ? ' · winning tile' : ''}
            </span>
          </li>
        ))}
      </ul>
      <ul className="mt-2 space-y-1 font-sans text-xs leading-snug md:text-sm">
        {summary.lines.map(line => <li key={line}><Emphasis text={line} /></li>)}
      </ul>
    </section>
  );
}
