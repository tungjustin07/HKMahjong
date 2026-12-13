import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { PlayReview, ReviewedMove } from '@/engine/playReview';
import PlayByPlay from '../PlayByPlay';

const won: ReviewedMove = {
  number: 12, wallLeft: 42, played: 'Won on 8 Bamboo', efficiency: 100, verdict: 'best',
  shanten: -1, tags: ['won'], why: 'You took the winning tile.',
};
const review: PlayReview = {
  moves: [won], averageEfficiency: 90, tally: { best: 1, good: 0, ok: 0, mistake: 0 },
  highlights: [], lowlights: [], takeaways: [],
};

it('shows the winning move as Mahjong with what the tile finished, not a score', () => {
  render(<PlayByPlay review={review} expanded winNote="You won on Hana's discard of 8 Bamboo, finishing the **7-8-9 Bamboo run**." />);
  const row = screen.getByText('12. Won on 8 Bamboo').closest('li')!;
  expect(row).toHaveTextContent('Mahjong');
  expect(row).toHaveTextContent("finishing the 7-8-9 Bamboo run");
  expect(row).not.toHaveTextContent('100%');
  expect(row).not.toHaveTextContent('Best');
});

it('falls back to the move note without a win summary', () => {
  render(<PlayByPlay review={review} expanded />);
  expect(screen.getByText('You took the winning tile.')).toBeInTheDocument();
});
