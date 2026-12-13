'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { canResume as hasResumableGame } from '@/lib/matchStorage';
import { useBrowserValue } from '@/hooks/useBrowserValue';
import { DEFAULT_GUIDED_PREFS, GuidedPrefs, readGuidedPrefs, saveGuidedPrefs } from '@/lib/guidedPrefs';
import { MAX_LEVEL, levelLabel } from '@/lib/guidedLevels';

const LEVELS = Array.from({ length: MAX_LEVEL }, (_, i) => [i + 1, String(i + 1)] as const);

export default function PlayPage() {
  const router = useRouter();
  // The level and timer are remembered, so the menu opens on them next visit.
  const savedGuided = useBrowserValue(readGuidedPrefs, DEFAULT_GUIDED_PREFS);
  const [pickedGuided, setPickedGuided] = useState<GuidedPrefs | null>(null);
  const { level, timer } = pickedGuided ?? savedGuided;
  const pickGuided = (change: Partial<GuidedPrefs>) => {
    const next = { ...(pickedGuided ?? savedGuided), ...change };
    saveGuidedPrefs(next);
    setPickedGuided(next);
  };
  const guidedHref = `/play/game?table=guided&level=${level}${timer ? `&timer=${timer}` : ''}`;
  // hasSavedGame() only checks that a blob exists; canResume() also rejects
  // a match whose phase is 'finished'. Using the weaker one showed "Resume
  // saved game" after a completed match and routed to a dead game.
  const canResume = useBrowserValue(hasResumableGame, false);

  return (
    <div className="flex flex-col items-center p-3 md:p-4">
      {/* Title */}
      <div className="text-center mb-4 md:mb-8">
        {/* One title, two visual lines. Two <h1>s gave screen readers two
            competing document titles and muddied the heading outline. */}
        <h1 className="font-display ds-text-glow-strong mb-2 md:mb-4">
          <span className="block text-base md:text-xl text-accent mb-1 md:mb-2">
            SOLO HONG KONG{' '}
          </span>
          <span className="block text-xl md:text-2xl text-highlight">
            MAHJONG
          </span>
        </h1>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Play a hand against three bots with Copilot beside you.
        </p>
      </div>

      <div className="flex w-full max-w-xs flex-col">
        {canResume && (
          <button
            type="button"
            data-testid="resume-game-button"
            onClick={() => router.push('/play/game')}
            className="ds-btn mt-2 min-h-[48px] border-highlight/50 px-8 py-3 font-display text-sm font-semibold text-highlight md:text-base"
          >
            Resume saved game
          </button>
        )}
        <Link href={guidedHref} className="ds-btn-accent my-2 min-h-12 font-semibold">
          Play a guided hand
        </Link>
        <Choice label="Level" options={LEVELS} value={level} onChange={l => pickGuided({ level: l })} />
        <p className="mb-2 text-center text-xs text-muted-foreground">
          Level {level}: {levelLabel(level)}. Win a hand to go up a level, lose one to go down.
        </p>
        <Choice
          label="Timer"
          options={[[0, 'Off'], [30, '30s'], [20, '20s'], [10, '10s']] as const}
          value={timer}
          onChange={t => pickGuided({ timer: t })}
        />
      </div>

      {/* Quick reference */}
      <div className="mt-4 md:mt-8 ds-panel p-3 w-full max-w-xs">
        <h2 className="font-display text-xs text-highlight mb-2">QUICK RULES</h2>
        <ul className="list-disc pl-4 font-sans text-sm text-muted-foreground space-y-2">
          <li>Draw a tile, then discard one unless you win or declare a kong.</li>
          <li>Chow only from the player to your left. You can pung or kong from any opponent.</li>
          <li>Build four sets and a pair, or a special hand such as Seven Pairs or Thirteen Orphans.</li>
          <li>To win, your hand must also meet the minimum faan. Family requires one, Standard three and Casual zero.</li>
        </ul>
        <Link className="mt-3 inline-block text-sm text-info underline" href="/reference/rules">
          Hong Kong Mahjong rules
        </Link>
      </div>
    </div>
  );
}

/** A row of toggle buttons for one guided-hand setting. */
function Choice<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={`Guided hand ${label.toLowerCase()}`} className="mb-2 flex items-center gap-1.5 text-xs">
      <span className="w-10 shrink-0 text-muted-foreground">{label}</span>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`min-h-9 min-w-0 flex-1 rounded-md border px-1 font-semibold ${
            value === v ? 'border-accent bg-accent text-accent-foreground' : 'border-border'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
