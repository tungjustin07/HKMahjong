'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { GameState } from '@/models/GameState';
import { reviewPlay } from '@/engine/playReview';
import { summarizeWin } from '@/engine/winSummary';
import { answerMoveQuestion, answerReviewQuestion, moveQuestions, reviewQuestions } from '@/engine/askReview';
import { movesFor } from '@/lib/decisionLog';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { GameResultsOverlay, GameResultsSectionLabel, GameResultsSheet } from './GameResultsChrome';
import { QuestionBox } from './AskBox';
import PlayByPlay from './PlayByPlay';
import WinningHand from './WinningHand';

interface GuidedHandReviewProps {
  gameState: GameState;
  humanPlayerId: string;
  onContinue: () => void;
  /** How this hand moved the guided level, e.g. "Level up: now Level 5 (…)". */
  levelNote?: string;
}

/** Seconds before the next hand starts on its own. */
export const AUTO_NEXT_SECONDS = 10;

/** The guided table's end of hand: the play-by-play and the way on, nothing else. */
export default function GuidedHandReview({ gameState, humanPlayerId, onContinue, levelNote }: GuidedHandReviewProps) {
  const index = gameState.players.findIndex(p => p.id === humanPlayerId);
  const review = useMemo(
    () => (index >= 0 ? reviewPlay(movesFor(gameState.id), gameState, index) : null),
    [gameState, index],
  );
  const win = useMemo(() => summarizeWin(gameState, humanPlayerId), [gameState, humanPlayerId]);
  const askCtx = useMemo(
    () => (review && review.moves.length > 0 ? { review, finalState: gameState, playerIndex: index, win } : null),
    [review, gameState, index, win],
  );
  const winner = gameState.players.find(p => p.id === gameState.winnerId);
  const outcome = !winner ? 'Draw: the wall ran out' : winner.id === humanPlayerId ? 'You won' : `${winner.name} won`;

  const sheetRef = useRef<HTMLDivElement>(null);
  useFocusTrap(sheetRef, true);

  // The next hand deals itself, same bots and timer. Touching the review
  // (to scroll or read) holds it, so it never jumps away mid-read.
  const [secondsLeft, setSecondsLeft] = useState<number | null>(AUTO_NEXT_SECONDS);
  const onContinueRef = useRef(onContinue);
  useEffect(() => { onContinueRef.current = onContinue; });
  useEffect(() => {
    if (secondsLeft === null) return;
    const id = setTimeout(() => {
      if (secondsLeft <= 1) onContinueRef.current();
      else setSecondsLeft(secondsLeft - 1);
    }, 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);
  const hold = () => setSecondsLeft(null);

  return (
    <GameResultsOverlay>
      <GameResultsSheet
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="Play-by-play"
        className="animate-slide-up"
        onPointerDown={hold}
        onWheel={hold}
        onKeyDown={hold}
      >
        {win && <WinningHand summary={win} />}
        {review && review.moves.length > 0 ? (
          <PlayByPlay
            review={review}
            outcome={outcome}
            expanded
            winNote={win?.lines[1]}
            ask={askCtx ? { chips: m => moveQuestions(m, askCtx), answer: (m, q) => answerMoveQuestion(m.number, q, askCtx) } : undefined}
          />
        ) : (
          <p className="mb-4 font-sans text-sm">{outcome}. No moves of yours were recorded this hand.</p>
        )}
        {askCtx && (
          <div className="mb-4 text-left font-sans text-xs md:text-sm">
            <GameResultsSectionLabel>Ask about this hand</GameResultsSectionLabel>
            <QuestionBox
              label="Ask about this hand"
              placeholder="e.g. why was move 5 a mistake?"
              chips={reviewQuestions(askCtx)}
              answer={q => answerReviewQuestion(q, askCtx)}
              className="space-y-2"
            />
          </div>
        )}
        {levelNote && <p className="mb-1 text-center font-sans text-sm font-semibold text-highlight">{levelNote}</p>}
        <p role="status" className="mb-2 text-center font-sans text-xs text-muted-foreground">
          {secondsLeft === null ? 'Auto next hand paused.' : `Next hand in ${secondsLeft}s. Tap anywhere to stay.`}
        </p>
        <div className="flex flex-wrap justify-center gap-2 safe-area-pb">
          <Link href="/play" className="ds-btn min-h-11">Play menu</Link>
          <button
            type="button"
            className="ds-btn-success min-h-[44px] px-8 font-display text-xs md:text-sm"
            onClick={onContinue}
          >
            Another guided hand
          </button>
        </div>
      </GameResultsSheet>
    </GameResultsOverlay>
  );
}
