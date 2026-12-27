import { z } from 'zod';
import { ApportsPanel } from './apports-panel.tsx';

interface CoupleProps {
  formatCents: (amount: number) => string;
  request: <T>(
    path: string,
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    schema: z.ZodType<T>,
    body?: unknown,
    signal?: AbortSignal,
  ) => Promise<T>;
}

export function Couple({ formatCents, request }: CoupleProps) {
  return (
    <section className="editor">
      <h1>Couple</h1>
      <ApportsPanel request={request} formatCents={formatCents} />
    </section>
  );
}
