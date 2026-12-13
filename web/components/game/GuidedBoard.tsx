'use client';

import { useState } from 'react';
import Link from 'next/link';
import { canActInClaimWindow } from '@/engine/turnManager';
import type { GameState, Player } from '@/models/GameState';
import { WindTile } from '@/models/Tile';
import { compareTiles } from '@/engine/coachText';
import { levelLabel } from '@/lib/guidedLevels';
import type { GameController } from './useGameController';
import ActionBar from './ActionBar';
import AdviceDetails from './AdviceDetails';
import AskBox from './AskBox';
import ExposedMelds from './ExposedMelds';
import PlayerHand from './PlayerHand';
import RetroTile from './RetroTile';
import TurnTimer from './TurnTimer';
import styles from './GuidedBoard.module.css';

const WINDS: Record<WindTile, { zh: string; en: string }> = {
  [WindTile.EAST]: { zh: '東', en: 'East' },
  [WindTile.SOUTH]: { zh: '南', en: 'South' },
  [WindTile.WEST]: { zh: '西', en: 'West' },
  [WindTile.NORTH]: { zh: '北', en: 'North' },
};

/** A rival's corner of the table: the sets they have claimed and the tiles they threw. */
function Seat({ game, player, area }: { game: GameState; player: Player; area: string }) {
  const discards = game.playerDiscards[player.id] ?? [];
  const playing = game.players[game.currentPlayerIndex]?.id === player.id;
  const wind = WINDS[player.seatWind];
  return (
    <section
      aria-label={`${player.name}'s sets and discards`}
      className={`${styles.seat} ${area}`}
      data-active={playing || undefined}
    >
      <p className="text-sm font-semibold">
        {player.name}
        <span className="font-normal">
          {' · '}<span className="whitespace-nowrap">{wind.zh} {wind.en}</span>
          {' · '}<span className="whitespace-nowrap">{player.hand.length} hidden</span>
          {playing ? ' · playing' : ''}
        </span>
      </p>
      {player.melds.length > 0
        ? <ExposedMelds melds={player.melds} size="md" />
        : <p className="text-xs">No sets claimed yet</p>}
      {discards.length > 0 && (
        <div className="flex flex-wrap gap-px">
          {discards.map(t => (
            <RetroTile key={t.id} tile={t} size="md" isLastDiscarded={t.id === game.lastDiscardedTile?.id} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Untimed solo practice. The controller still owns every draw, claim and discard. */
export default function GuidedBoard({ game, controller, onDiscard, level = 1, turnSeconds = 0 }: {
  game: GameState;
  controller: GameController;
  onDiscard: () => boolean;
  /** Guided ladder level, 1-9. */
  level?: number;
  /** Seconds per move; 0 is untimed. */
  turnSeconds?: number;
}) {
  const [showHint, setShowHint] = useState(false);
  // Play passes to the right: the next seat sits on your right, then across, then left.
  const [you, right, across, left] = game.players;
  const actor = game.players[game.currentPlayerIndex];
  const discardTurn = actor === you && game.turnPhase === 'discard';
  // Always sorted: a drawn tile goes straight to its place.
  const rack = [...you.hand].sort((a, b) => compareTiles(a, b) || a.id.localeCompare(b.id));
  const canClaim = controller.claimOptions.length > 0 && canActInClaimWindow(game, you.id);
  const selected = you.hand.find(t => t.id === controller.selectedTileId);
  const suggestion = you.hand.find(t => t.id === controller.suggestedTileId);
  const advice = discardTurn || canClaim ? controller.tutorAdvice : null;
  const myDiscards = game.playerDiscards[you.id] ?? [];
  const headline = discardTurn ? controller.canDeclareWin ? 'You can win!' : null
    : canClaim ? null
    : game.turnPhase === 'claim' ? 'Checking for claims…'
    : actor === you ? 'Drawing a tile…' : `${actor.name}’s turn`;

  const hintButton = advice && (
    <button
      type="button"
      className="min-h-11 px-2 text-sm font-semibold underline underline-offset-4"
      aria-expanded={showHint}
      onClick={() => setShowHint(!showHint)}
    >
      {showHint ? 'Hide hint' : 'Ask Copilot'}
    </button>
  );

  const mine = WINDS[you.seatWind];
  const coachOpen = !!(showHint && advice);

  return (
    <div className={styles.paper} data-testid="game-board-root">
      <header className="flex flex-none items-center justify-between gap-2 border-b px-3 py-1 text-xs font-semibold sm:px-8 sm:text-sm">
        <Link href="/play" className="py-2">← Play menu</Link>
        <span className="text-right">
          <span className="whitespace-nowrap">You: {mine.zh} {mine.en}{you.isDealer ? ' (dealer)' : ''}</span>
          {' · '}<span className="whitespace-nowrap">Round {WINDS[game.prevailingWind].en}</span>
          {' · '}<span className="whitespace-nowrap">{game.wall.length} tiles left</span>
          {' · '}<span className="whitespace-nowrap"><span title={levelLabel(level)}>Level {level}</span> · {turnSeconds ? `${turnSeconds}s turns` : 'Untimed'}</span>
        </span>
      </header>
      <div className={styles.body} data-coach={coachOpen || undefined}>
        <div className={styles.stage}>
          <div className={styles.table}>
            <Seat game={game} player={across} area={styles.top} />
            <Seat game={game} player={left} area={styles.left} />
            <div className={`${styles.center} space-y-2`}>
              <div role="status" data-testid="game-phase-banner">
                {headline ? (
                  <>
                    <h1 className="font-display text-lg font-semibold tracking-tight sm:text-2xl">{headline}</h1>
                    <p className="mx-auto max-w-md text-xs sm:text-sm">
                      {discardTurn ? 'Choose Mahjong to declare your winning hand.'
                        : 'Aim for four groups of three and a pair. You draw automatically.'}
                    </p>
                  </>
                ) : (
                  <h1 className="sr-only">{discardTurn ? 'Your turn: discard a tile' : 'Take the discard?'}</h1>
                )}
              </div>
              <section aria-label="Your discards" className={`${styles.seat} space-y-1`}>
                <p className="text-sm font-semibold">Your discards</p>
                {myDiscards.length > 0 ? (
                  <div className="flex flex-wrap gap-px">
                    {myDiscards.map(t => (
                      <RetroTile key={t.id} tile={t} size="md" isLastDiscarded={t.id === game.lastDiscardedTile?.id} />
                    ))}
                  </div>
                ) : <p className="text-xs">None yet</p>}
              </section>
            </div>
            <Seat game={game} player={right} area={styles.right} />
          </div>
        </div>

        {coachOpen && advice && (
          <aside role="status" aria-label="Copilot" className={styles.coach}>
            <p className="font-semibold">{advice.message}</p>
            <AdviceDetails advice={advice} className="mt-2 text-sm" />
            <AskBox
              key={`${game.lastDiscardedTile?.id}:${you.hand.length}:${game.turnPhase}`}
              state={game}
              playerIndex={0}
              claims={canClaim ? controller.claimOptions : undefined}
              suggestedTileId={controller.suggestedTileId}
            />
          </aside>
        )}

        <div className={styles.dock}>
          <PlayerHand
            tiles={rack}
            onTileSelect={controller.selectTile}
            selectedTileId={selected?.id}
            suggestedTileId={showHint && discardTurn ? suggestion?.id : undefined}
            lastDrawnTileId={discardTurn ? game.lastDrawnTile?.id : undefined}
            separateDrawn={false}
            disabled={!discardTurn}
          />
          {you.melds.length > 0 && (
            <div className={`${styles.mySets} mt-1 flex justify-center`}>
              <ExposedMelds melds={you.melds} size="md" />
            </div>
          )}
          {discardTurn && turnSeconds > 0 && (
            <TurnTimer timeRemaining={controller.turnTimer} totalTime={controller.turnTimeout} />
          )}
          {(discardTurn || canClaim) && (
            <ActionBar
              canDiscard={!!selected}
              selectedTileName={selected?.nameEnglish}
              canDeclareKong={controller.canDeclareKong}
              canDeclareWin={controller.canDeclareWin}
              hasClaimOptions={canClaim}
              claimOptions={controller.claimOptions}
              discardedTile={game.lastDiscardedTile}
              onDiscard={onDiscard}
              onKong={controller.declareKong}
              onWin={controller.declareWin}
              onClaimBest={controller.claimBest}
              onSubmitChow={controller.submitChow}
              onPass={controller.pass}
              turnPhase={game.turnPhase}
              isHumanTurn={actor === you}
              canClaimNow={canClaim}
              claimTimer={controller.claimTimer}
              claimTimeout={controller.claimTimeoutMs}
              hintButton={discardTurn ? hintButton : undefined}
            />
          )}
          {/* The action bar's claim row has no slot for it, so the hint sits just below. */}
          {canClaim && hintButton && <div className="flex justify-center">{hintButton}</div>}
        </div>
      </div>
    </div>
  );
}
