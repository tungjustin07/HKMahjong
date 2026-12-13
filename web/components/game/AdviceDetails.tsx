'use client';

import type { TutorAdvice } from '@/engine/types';
import Emphasis from './Emphasis';

function away(shanten: number) {
  if (shanten < 0) return 'win';
  if (shanten === 0) return '1 (ready)';
  return String(shanten + 1);
}

/** The lesson, the odds behind the move, then the moves the tutor compared. */
export default function AdviceDetails({ advice, className = '' }: { advice: TutorAdvice; className?: string }) {
  const { lesson, details = [], options = [] } = advice;
  if (!lesson && details.length === 0 && options.length === 0) return null;

  return (
    <div className={`space-y-2 text-left ${className}`} data-testid="advice-details">
      {lesson && (
        <p className="rounded-md border-l-4 border-highlight bg-highlight/15 px-3 py-1.5 font-semibold italic" data-testid="advice-lesson">
          {lesson}
        </p>
      )}
      {details.map(line => <p key={line}><Emphasis text={line} /></p>)}
      {options.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left tabular-nums">
            <caption className="sr-only">Moves compared</caption>
            <thead>
              <tr className="border-b border-border/60 text-xs">
                <th scope="col" className="py-1 pr-3 font-semibold">Move</th>
                <th scope="col" className="py-1 pr-3 font-semibold">Tiles from winning</th>
                <th scope="col" className="py-1 pr-3 font-semibold">Tiles that help</th>
                <th scope="col" className="py-1 font-semibold">Next draw</th>
              </tr>
            </thead>
            <tbody>
              {options.map(o => (
                <tr key={o.label} className={`border-b border-border/30 align-top ${o.best ? 'font-semibold' : ''}`}>
                  <td className="py-1 pr-3">
                    {o.best && (
                      <span className="mr-1 rounded bg-success px-1 py-px text-[10px] uppercase tracking-wide text-success-foreground">
                        Best
                      </span>
                    )}
                    {o.label}
                    {o.note && <span className="block text-xs font-normal opacity-75">{o.note}</span>}
                  </td>
                  <td className="py-1 pr-3">{away(o.shanten)}</td>
                  <td className="py-1 pr-3">
                    {o.tiles}
                    {o.helps && <span className="block text-xs font-normal opacity-75">{o.helps}</span>}
                  </td>
                  <td className="py-1">{o.nextDraw}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {options.length > 0 && (
        <p className="text-xs opacity-75">
          Tiles from winning = the fewest good tiles you still need. Ready = 1 tile from winning. Next draw = tiles that help ÷ tiles you can&apos;t see.
        </p>
      )}
    </div>
  );
}
