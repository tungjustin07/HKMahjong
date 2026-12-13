import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { initializeMatch } from '@/engine/matchManager';
import { saveGame } from '@/lib/matchStorage';
import PlayClient from '../PlayClient';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const SAVE_KEY = 'mahjong_match_in_progress';

function seedSave(finished = false) {
  const match = initializeMatch({
    mode: 'full',
    difficulty: 'hard',
    playerNames: ['You', 'West AI', 'North AI', 'East AI'],
    humanPlayerId: 'human-player',
    seed: 'protect-saved-match',
  });
  if (finished) match.phase = 'finished';
  saveGame(match, match.currentHand);
  return localStorage.getItem(SAVE_KEY);
}

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

afterEach(() => localStorage.clear());

describe('saved match', () => {
  it('resumes directly without changing the save', async () => {
    const saved = seedSave();
    const user = userEvent.setup();
    render(<PlayClient />);
    await user.click(screen.getByRole('button', { name: 'Resume saved game' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(SAVE_KEY)).toBe(saved);
    expect(push).toHaveBeenCalledExactlyOnceWith('/play/game');
  });
});

describe('menu', () => {
  it('offers only the guided hand', () => {
    render(<PlayClient />);
    expect(screen.getByRole('link', { name: 'Play a guided hand' })).toBeInTheDocument();
    for (const gone of ['Start game', 'Training table', 'The Jade Parlour']) {
      expect(screen.queryByRole('button', { name: gone })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('link', { name: 'Play with friends' })).not.toBeInTheDocument();
    expect(screen.queryByText('Customize game')).not.toBeInTheDocument();
  });
});

describe('guided hand settings', () => {
  it('starts untimed at level 1, and carries the chosen level and timer into the link', async () => {
    const user = userEvent.setup();
    render(<PlayClient />);
    const link = screen.getByRole('link', { name: 'Play a guided hand' });
    expect(link).toHaveAttribute('href', '/play/game?table=guided&level=1');
    expect(screen.getByText(/Level 1: 3 Easy bots\./)).toBeInTheDocument();

    const level = screen.getByRole('group', { name: 'Guided hand level' });
    const timer = screen.getByRole('group', { name: 'Guided hand timer' });
    await user.click(within(level).getByRole('button', { name: '6' }));
    await user.click(within(timer).getByRole('button', { name: '30s' }));

    expect(within(level).getByRole('button', { name: '6' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Level 6: 1 Medium, 2 Hard\./)).toBeInTheDocument();
    expect(link).toHaveAttribute('href', '/play/game?table=guided&level=6&timer=30');
  });

  it('remembers the level and timer for the next visit', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PlayClient />);
    await user.click(within(screen.getByRole('group', { name: 'Guided hand level' })).getByRole('button', { name: '4' }));
    await user.click(within(screen.getByRole('group', { name: 'Guided hand timer' })).getByRole('button', { name: '20s' }));
    unmount();

    render(<PlayClient />);
    expect(within(screen.getByRole('group', { name: 'Guided hand level' })).getByRole('button', { name: '4' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('group', { name: 'Guided hand timer' })).getByRole('button', { name: '20s' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'Play a guided hand' }))
      .toHaveAttribute('href', '/play/game?table=guided&level=4&timer=20');
  });

  it('falls back to level 1 and untimed when the saved picks are junk', () => {
    localStorage.setItem('mahjong_guided_prefs_v1', '{"level":"x","timer":7}');
    render(<PlayClient />);
    expect(screen.getByRole('link', { name: 'Play a guided hand' })).toHaveAttribute('href', '/play/game?table=guided&level=1');
  });
});
