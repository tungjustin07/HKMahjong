import type { AIPersonalityParams } from '@/models/GameState';
import { DEFAULT_PERSONALITY } from '@/engine/ai/personality';

export type BotLevel = 'easy' | 'medium' | 'hard';
export type HandOutcome = 'win' | 'loss' | 'draw';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 9;

/**
 * The guided ladder. Levels 1-7 swap one bot at a time for a stronger one;
 * 8 and 9 keep three Hard bots and make them defend earlier and claim more.
 */
const LADDER: { bots: [BotLevel, BotLevel, BotLevel]; sharpen: number; label: string }[] = [
  { bots: ['easy', 'easy', 'easy'], sharpen: 1, label: '3 Easy bots' },
  { bots: ['easy', 'easy', 'medium'], sharpen: 1, label: '2 Easy, 1 Medium' },
  { bots: ['easy', 'medium', 'medium'], sharpen: 1, label: '1 Easy, 2 Medium' },
  { bots: ['medium', 'medium', 'medium'], sharpen: 1, label: '3 Medium bots' },
  { bots: ['medium', 'medium', 'hard'], sharpen: 1, label: '2 Medium, 1 Hard' },
  { bots: ['medium', 'hard', 'hard'], sharpen: 1, label: '1 Medium, 2 Hard' },
  { bots: ['hard', 'hard', 'hard'], sharpen: 1, label: '3 Hard bots' },
  { bots: ['hard', 'hard', 'hard'], sharpen: 1.5, label: '3 Hard bots, sharper' },
  { bots: ['hard', 'hard', 'hard'], sharpen: 2, label: '3 Hard bots, sharpest' },
];

/** Any input to a whole level from 1 to 9; junk becomes level 1. */
export function clampLevel(n: unknown): number {
  const v = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(v)) return MIN_LEVEL;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(v)));
}

const step = (level: number) => LADDER[clampLevel(level) - 1];

export function levelLabel(level: number): string {
  return step(level).label;
}

/** The strongest bot at this level; the match records it as its difficulty. */
export function levelTopBot(level: number): BotLevel {
  return step(level).bots[2];
}

/** Bot strength and personality boost for seats 1-3, in seat order. */
export function levelSeats(level: number): { difficulty: BotLevel; sharpen: number }[] {
  const { bots, sharpen } = step(level);
  return bots.map(difficulty => ({ difficulty, sharpen }));
}

/** A win moves up one level, a loss down one, a draw stays. */
export function nextLevel(level: number, outcome: HandOutcome): number {
  const l = clampLevel(level);
  if (outcome === 'win') return Math.min(MAX_LEVEL, l + 1);
  if (outcome === 'loss') return Math.max(MIN_LEVEL, l - 1);
  return l;
}

/** One line for the end-of-hand review. */
export function levelNote(from: number, outcome: HandOutcome): string {
  const to = nextLevel(from, outcome);
  if (to > from) return `Level up: now Level ${to} (${levelLabel(to)}).`;
  if (to < from) return `Level down: now Level ${to} (${levelLabel(to)}).`;
  if (outcome === 'win') return `You're on the top level, ${to}.`;
  if (outcome === 'loss') return `You stay on Level ${to}, the first level.`;
  return `Draw: you stay on Level ${to}.`;
}

/** A bot personality that reads danger earlier and claims more, by `by`. */
export function sharpenPersonality(p: AIPersonalityParams | undefined, by: number): AIPersonalityParams | undefined {
  if (by === 1) return p;
  const base = p ?? DEFAULT_PERSONALITY;
  return { ...base, defenseBias: base.defenseBias * by, claimAppetite: base.claimAppetite * by };
}
