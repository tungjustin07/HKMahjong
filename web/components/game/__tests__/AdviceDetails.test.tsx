import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import AdviceDetails from '../AdviceDetails';

it('shows the lesson highlighted, bolds marked spans, and lists the tiles that help', () => {
  render(
    <AdviceDetails
      advice={{
        type: 'discard',
        message: 'Discard 8 Bamboo: it has no pair or run partner.',
        lesson: 'Throw lone tiles first.',
        details: ['After it: **2 tiles from winning**. Chance: **18%** next draw.'],
        options: [
          { label: 'Discard 8 Bamboo', shanten: 1, tiles: 16, nextDraw: 18, best: true, helps: '3 Bamboo, 6 Bamboo, 3 Dot, 6 Dot' },
          { label: 'Discard 4 Dot', shanten: 2, tiles: 50, nextDraw: 57, note: 'breaks up your 4-5 Dot' },
        ],
      }}
    />,
  );

  expect(screen.getByTestId('advice-lesson')).toHaveTextContent('Throw lone tiles first.');
  expect(screen.getByText('2 tiles from winning').tagName).toBe('STRONG');
  expect(screen.getByText('18%', { selector: 'strong' })).toBeInTheDocument();
  expect(screen.getByText('3 Bamboo, 6 Bamboo, 3 Dot, 6 Dot')).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Tiles from winning' })).toBeInTheDocument();
});

it('renders nothing without a lesson, details or options', () => {
  const { container } = render(<AdviceDetails advice={{ type: 'general', message: 'You have a winning hand!' }} />);
  expect(container).toBeEmptyDOMElement();
});
