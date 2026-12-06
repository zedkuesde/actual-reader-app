import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AskResponse } from '../../shared/src/ask.ts';
import type { CardInput } from '../../shared/src/card.ts';

interface AskPanelProps {
  onAsk: (question: string, signal: AbortSignal) => Promise<AskResponse>;
  onPin: (input: CardInput) => Promise<void>;
}

export function AskPanel({ onAsk, onPin }: AskPanelProps) {
  const [result, setResult] = useState<{
    question: string;
    response: AskResponse;
  }>();
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [pinning, setPinning] = useState(false);
  const pendingAsk = useRef<AbortController | null>(null);
  useEffect(() => () => pendingAsk.current?.abort(), []);

  function report(failure: unknown) {
    setError(
      failure instanceof Error
        ? failure.message
        : 'Une erreur est survenue. Réessayez.',
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = String(
      new FormData(event.currentTarget).get('question') ?? '',
    ).trim();
    if (!question || asking || pinning) return;
    const controller = new AbortController();
    pendingAsk.current = controller;
    setAsking(true);
    setResult(undefined);
    setError(undefined);
    try {
      const response = await onAsk(question, controller.signal);
      if (!controller.signal.aborted) setResult({ question, response });
    } catch (failure) {
      if (!controller.signal.aborted) report(failure);
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  }

  async function pin() {
    if (!result?.response.specUsed || pinning) return;
    setPinning(true);
    setError(undefined);
    try {
      await onPin({
        title: result.question.slice(0, 100),
        prompt: { text: result.question, mentions: [] },
        spec: result.response.specUsed,
      });
    } catch (failure) {
      report(failure);
    } finally {
      setPinning(false);
    }
  }

  return (
    <section className="preview" aria-labelledby="ask-title">
      <h2 id="ask-title">Question libre</h2>
      <form onSubmit={submit}>
        <label>
          Question sur le budget
          <input
            name="question"
            maxLength={1000}
            required
            disabled={asking || pinning}
          />
        </label>
        <button type="submit" disabled={asking || pinning}>
          Poser la question
        </button>
      </form>
      {asking && <p role="status">Recherche en cours…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div aria-label="Réponse" role="region">
          {result.response.answer.split('\n').map((line, index) => (
            <p key={index}>{line}</p>
          ))}
          {result.response.specUsed && (
            <>
              <details>
                <summary>JSON de la spec exécutée</summary>
                <pre>{JSON.stringify(result.response.specUsed, null, 2)}</pre>
              </details>
              <button
                type="button"
                className="primary"
                disabled={pinning}
                onClick={pin}
              >
                Épingler
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
