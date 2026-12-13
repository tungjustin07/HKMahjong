'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { answerQuestion, suggestedQuestions, type AskContext } from '@/engine/askCoach';
import Emphasis from './Emphasis';

interface Exchange {
  id: number;
  question: string;
  answer: string[];
}

/**
 * Questions about the move in front of you, typed or dictated with the phone
 * keyboard's mic. The answers are worked out from the position, newest first.
 */
export default function AskBox(ctx: AskContext) {
  return (
    <QuestionBox
      label="Ask about this move"
      placeholder="Ask why, e.g. why not 5 Dot?"
      chips={suggestedQuestions(ctx)}
      answer={q => answerQuestion(q, ctx)}
    />
  );
}

/** A question box with one-tap suggestions; `answer` turns a question into lines. */
export function QuestionBox({ label, placeholder, chips, answer, className = 'mt-3 space-y-2 border-t border-border/60 pt-2' }: {
  label: string;
  placeholder: string;
  chips: string[];
  answer: (question: string) => string[];
  className?: string;
}) {
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState<Exchange[]>([]);
  const nextId = useRef(0);
  const newest = useRef<HTMLDivElement>(null);
  // The panel scrolls on its own; bring each new answer into view.
  useEffect(() => { newest.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, [log]);

  const ask = (text: string) => {
    const q = text.trim();
    if (!q) return;
    const entry = { id: nextId.current++, question: q, answer: answer(q) };
    setLog(prev => [entry, ...prev].slice(0, 4));
    setQuestion('');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(question);
  };

  return (
    <section aria-label={label} className={className}>
      <div className="flex flex-wrap gap-1.5">
        {chips.map(chip => (
          <button
            key={chip}
            type="button"
            onClick={() => ask(chip)}
            className="min-h-9 rounded-full border border-border bg-background px-3 text-xs font-semibold sm:text-sm"
          >
            {chip}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2">
        {/* 16px text: iPhones zoom the page into smaller inputs on focus. */}
        <input
          value={question}
          onChange={e => setQuestion(e.target.value)}
          aria-label="Your question"
          placeholder={placeholder}
          enterKeyHint="send"
          autoComplete="off"
          className="min-h-10 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-base"
        />
        <button type="submit" className="min-h-10 rounded-md bg-info px-4 text-sm font-semibold text-white">Ask</button>
      </form>
      {log.map((x, i) => (
        <div key={x.id} ref={i === 0 ? newest : undefined} role={i === 0 ? 'status' : undefined} className="space-y-1 rounded-md bg-background/70 p-2">
          <p className="font-semibold">{x.question}</p>
          {x.answer.map(line => <p key={line}><Emphasis text={line} /></p>)}
        </div>
      ))}
    </section>
  );
}
