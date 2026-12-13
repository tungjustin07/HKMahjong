import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initializeMatch } from '@/engine/matchManager';
import { saveGame } from '@/lib/matchStorage';
import GuidedBoard from '../GuidedBoard';
import useGameController from '../useGameController';

vi.mock('@/engine/rng', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/rng')>()),
  randomSeed: () => 'guided-practice',
}));
vi.mock('@/lib/soundManager', () => ({ default: { play: vi.fn() } }));

function TimedPractice() {
  const controller = useGameController(
    'medium', 'single', true, false, 0, 'off', 'guided', 'fixed', 'default',
    undefined, undefined, false, 'tutor', 'normal', undefined, false, 10, 5,
  );
  if (!controller.game) return null;
  return <GuidedBoard game={controller.game} controller={controller} onDiscard={controller.discardSelected} level={5} turnSeconds={10} />;
}

function Practice() {
  const controller = useGameController('easy', 'single', true, false, 0, 'off', 'guided', 'fixed');
  if (!controller.game) return null;
  return <GuidedBoard game={controller.game} controller={controller} onDiscard={controller.discardSelected} />;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

it('deals untimed practice, offers one hint and allows a manual discard without touching the solo save', () => {
  const saved = initializeMatch({
    mode: 'full', difficulty: 'hard', playerNames: ['You', 'A', 'B', 'C'],
    humanPlayerId: 'human-player', seed: 'resume-me',
  });
  saveGame(saved, saved.currentHand);
  const original = localStorage.getItem('mahjong_match_in_progress');

  render(<Practice />);
  act(() => { vi.advanceTimersByTime(350); });
  const tiles = screen.getAllByTestId('human-hand-tile');
  expect(tiles).toHaveLength(14);
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '← Play menu' })).toBeVisible();
  expect(screen.getAllByRole('region', { name: /sets and discards/ })).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Ask Copilot' }));
  expect(screen.getAllByRole('button', { name: /suggested discard/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: /suggested discard/ }));
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(screen.getAllByTestId('human-hand-tile')).toHaveLength(14);
  fireEvent.click(screen.getByTestId('discard-tile-button'));
  expect(screen.getAllByTestId('human-hand-tile')).toHaveLength(13);
  expect(localStorage.getItem('mahjong_match_in_progress')).toBe(original);
});

it('accepts an immediate tile selection and discard after the automatic draw', () => {
  render(<Practice />);
  act(() => { vi.advanceTimersByTime(300); });
  const tiles = screen.getAllByTestId('human-hand-tile');
  expect(tiles).toHaveLength(14);
  fireEvent.click(tiles[0].querySelector('button')!);
  fireEvent.click(screen.getByTestId('discard-tile-button'));
  expect(screen.getAllByTestId('human-hand-tile')).toHaveLength(13);
});

it('keeps the rack sorted, drawn tile included, and names each rival seat wind', () => {
  render(<Practice />);
  act(() => { vi.advanceTimersByTime(300); });
  const names = () => screen.getAllByTestId('human-hand-tile').map(t => t.querySelector('button')!.getAttribute('aria-label') ?? '');
  const suitOf = (label: string) => ['Dot', 'Bamboo', 'Character', 'Wind', 'Dragon'].findIndex(s => label.includes(s));
  const suits = names().map(suitOf);
  expect(suits).toEqual([...suits].sort((a, b) => a - b));
  expect(screen.queryByRole('button', { name: 'Sort tiles' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Seat winds' })).not.toBeInTheDocument();
  const headers = screen.getAllByRole('region', { name: /sets and discards/ }).map(r => r.querySelector('p')?.textContent);
  expect(headers).toEqual([expect.stringContaining('西 West'), expect.stringContaining('北 North'), expect.stringContaining('南 South')]);
  expect(screen.getByText(/You: 東 East/)).toBeVisible();

  // Bots play on; when your turn comes back the new tile is already in order.
  fireEvent.click(screen.getAllByTestId('human-hand-tile')[0].querySelector('button')!);
  fireEvent.click(screen.getByTestId('discard-tile-button'));
  for (let i = 0; i < 200 && screen.getAllByTestId('human-hand-tile').length !== 14; i++) act(() => { vi.advanceTimersByTime(100); });
  const after = names().map(suitOf);
  expect(after).toHaveLength(14);
  expect(after).toEqual([...after].sort((a, b) => a - b));
  expect(screen.queryByText(/ discarded /)).not.toBeInTheDocument();
});

it('with a 10s timer, counts down your turn and throws a tile when it runs out', () => {
  render(<TimedPractice />);
  act(() => { vi.advanceTimersByTime(300); });
  expect(screen.getAllByTestId('human-hand-tile')).toHaveLength(14);
  expect(screen.getByRole('progressbar', { name: 'Time to discard' })).toHaveAttribute('aria-valuemax', '10');
  expect(screen.getByText(/10s turns/)).toBeVisible();
  expect(screen.getByTitle('2 Medium, 1 Hard')).toHaveTextContent('Level 5');
  act(() => { vi.advanceTimersByTime(10_100); });
  expect(screen.getAllByTestId('human-hand-tile')).toHaveLength(13);
});
