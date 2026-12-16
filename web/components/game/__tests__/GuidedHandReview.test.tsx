import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GamePhase, GameState, Player } from '@/models/GameState';
import { DragonTile, Tile, WindTile } from '@/models/Tile';
import { recordMove } from '@/lib/decisionLog';
import { bam, char, dot, dragonTile, makePlayer } from '@/engine/__tests__/testHelpers';
import GuidedHandReview, { AUTO_NEXT_SECONDS } from '../GuidedHandReview';

function makeState(id: string, players: Player[], overrides: Partial<GameState> = {}): GameState {
  return {
    id, players, variant: 'hong-kong', phase: GamePhase.PLAYING, turnPhase: 'discard', currentPlayerIndex: 0,
    wall: [], deadWall: [], discardPile: [], playerDiscards: {}, pendingClaims: [], claimablePlayers: [],
    passedPlayers: [], prevailingWind: WindTile.EAST, finalScores: {}, createdAt: new Date(),
    turnHistory: [], turnTimeLimit: 20, minFaan: 0, ...overrides,
  };
}

const rivals = () => [
  makePlayer({ id: 'p1', name: 'Mei', hand: [] }),
  makePlayer({ id: 'p2', name: 'Hana', hand: [] }),
  makePlayer({ id: 'p3', name: 'Yuki', hand: [] }),
];

it('shows only the play-by-play, opened, with the outcome and a way on', () => {
  const hand: Tile[] = [
    dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
    bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN),
  ];
  const before = makeState('review-ui', [makePlayer({ id: 'me', name: 'You', hand }), ...rivals()]);
  recordMove(before, 'me', { type: 'DISCARD', tile: hand[8] }); // 6 Bamboo: fewer tiles than 1 Bamboo
  const final = { ...before, phase: GamePhase.FINISHED, winnerId: 'p2' };
  const onContinue = vi.fn();

  render(<GuidedHandReview gameState={final} humanPlayerId="me" onContinue={onContinue} />);

  expect(screen.getByTestId('play-by-play')).toHaveTextContent('Hana won.');
  expect(screen.getByText('1. Discarded 6 Bamboo')).toBeVisible();
  expect(screen.getByText('Better: Discard 1 Bamboo')).toBeInTheDocument();
  expect(screen.queryByText(/Scoring/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Another guided hand' }));
  expect(onContinue).toHaveBeenCalledOnce();
});

it('says so when no moves were recorded', () => {
  const final = makeState('review-empty', [makePlayer({ id: 'me', name: 'You', hand: [] }), ...rivals()]);
  render(<GuidedHandReview gameState={final} humanPlayerId="me" onContinue={() => {}} />);
  expect(screen.getByText(/Draw: the wall ran out\. No moves of yours were recorded/)).toBeInTheDocument();
});

it('deals the next hand on its own after the countdown', () => {
  vi.useFakeTimers();
  try {
    const final = makeState('review-auto', [makePlayer({ id: 'me', name: 'You', hand: [] }), ...rivals()]);
    const onContinue = vi.fn();
    render(<GuidedHandReview gameState={final} humanPlayerId="me" onContinue={onContinue} />);
    expect(screen.getByText(`Next hand in ${AUTO_NEXT_SECONDS}s. Tap anywhere to stay.`)).toBeInTheDocument();
    for (let i = 1; i < AUTO_NEXT_SECONDS; i++) act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText('Next hand in 1s. Tap anywhere to stay.')).toBeInTheDocument();
    expect(onContinue).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onContinue).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('holds the countdown once the review is touched', () => {
  vi.useFakeTimers();
  try {
    const final = makeState('review-hold', [makePlayer({ id: 'me', name: 'You', hand: [] }), ...rivals()]);
    const onContinue = vi.fn();
    render(<GuidedHandReview gameState={final} humanPlayerId="me" onContinue={onContinue} />);
    fireEvent.pointerDown(screen.getByRole('dialog', { name: 'Play-by-play' }));
    for (let i = 0; i < AUTO_NEXT_SECONDS * 2; i++) act(() => { vi.advanceTimersByTime(1000); });
    expect(onContinue).not.toHaveBeenCalled();
    expect(screen.getByText('Auto next hand paused.')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it('shows how the hand moved the level', () => {
  const final = makeState('review-level', [makePlayer({ id: 'me', name: 'You', hand: [] }), ...rivals()]);
  render(<GuidedHandReview gameState={final} humanPlayerId="me" onContinue={() => {}} levelNote="Level up: now Level 5 (2 Medium, 1 Hard)." />);
  expect(screen.getByText('Level up: now Level 5 (2 Medium, 1 Hard).')).toBeInTheDocument();
});

it('explains only the weaker moves', () => {
  const hand: Tile[] = [
    dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
    bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN),
  ];
  const before = makeState('review-quiet', [makePlayer({ id: 'me', name: 'You', hand }), ...rivals()]);
  recordMove(before, 'me', { type: 'DISCARD', tile: hand[4] }); // 1 Bamboo: the best throw
  render(<GuidedHandReview gameState={{ ...before, phase: GamePhase.FINISHED }} humanPlayerId="me" onContinue={() => {}} />);
  expect(screen.getByText('1. Discarded 1 Bamboo')).toBeVisible();
  expect(screen.queryByText(/Best choice/)).not.toBeInTheDocument();
  expect(screen.queryByText(/^Better:/)).not.toBeInTheDocument();
});

it('shows the winning hand split into sets, with the winning tile', () => {
  const win = dot(6, 2);
  const hand: Tile[] = [dot(4), dot(5), win, bam(1), bam(2), bam(3), char(7), char(7, 2), char(7, 3),
    bam(9), bam(9, 2), bam(9, 3), dragonTile(DragonTile.RED), dragonTile(DragonTile.RED, 2)];
  const final = makeState('review-win', [makePlayer({ id: 'me', name: 'You', hand }), ...rivals()],
    { phase: GamePhase.FINISHED, winnerId: 'me', winningTile: win, isSelfDrawn: false, lastDiscardedBy: 'p2' });
  render(<GuidedHandReview gameState={final} humanPlayerId="me" onContinue={() => {}} />);
  const section = screen.getByRole('region', { name: 'Winning hand' });
  expect(section).toHaveTextContent('Your winning hand');
  expect(section).toHaveTextContent('Run · winning tile');
  expect(section).toHaveTextContent("You won on Hana's discard of 6 Dot, finishing the 4-5-6 Dot run.");
});

it('answers a typed question about a move of the hand', () => {
  const hand: Tile[] = [
    dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
    bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN),
  ];
  const before = makeState('review-ask', [makePlayer({ id: 'me', name: 'You', hand }), ...rivals()]);
  recordMove(before, 'me', { type: 'DISCARD', tile: hand[8] }); // 6 Bamboo
  const onContinue = vi.fn();
  render(<GuidedHandReview gameState={{ ...before, phase: GamePhase.FINISHED, winnerId: 'p2' }} humanPlayerId="me" onContinue={onContinue} />);

  const box = screen.getByRole('region', { name: 'Ask about this hand' });
  const input = screen.getByRole('textbox', { name: 'Your question' });
  fireEvent.keyDown(input, { key: 'w' }); // typing holds the next hand
  fireEvent.change(input, { target: { value: 'why move 1?' } });
  fireEvent.submit(input.closest('form')!);
  expect(box).toHaveTextContent('Move 1: Discarded 6 Bamboo (OK)');
  expect(box).toHaveTextContent('Better: Discard 1 Bamboo.');
  expect(screen.getByText('Auto next hand paused.')).toBeInTheDocument();
});

it('lets the player question or push back on any single move', () => {
  const hand: Tile[] = [
    dot(4), dot(4, 2), dot(7), dot(9), bam(1), bam(4), bam(4, 2), bam(4, 3),
    bam(6), bam(7), bam(9), char(6), char(6, 2), dragonTile(DragonTile.GREEN),
  ];
  const before = makeState('review-move-ask', [makePlayer({ id: 'me', name: 'You', hand }), ...rivals()]);
  recordMove(before, 'me', { type: 'DISCARD', tile: hand[8] }); // 6 Bamboo, where 1 Bamboo was better
  render(<GuidedHandReview gameState={{ ...before, phase: GamePhase.FINISHED, winnerId: 'p2' }} humanPlayerId="me" onContinue={() => {}} />);

  const toggle = screen.getByRole('button', { name: 'Ask about move 1' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  const box = screen.getByRole('region', { name: 'Ask about move 1' });
  fireEvent.click(screen.getByRole('button', { name: 'I think 6 Bamboo was fine' }));
  expect(box).toHaveTextContent('The review stands: 1 Bamboo was the better throw.');
  expect(box).toHaveTextContent('Recount from the table at that moment.');
});
