import { expect, test, vi } from 'vitest';
import { OpenAiLlm } from './client.ts';

const credentials = {
  LLM_BASE_URL: 'https://provider.example/v1/',
  LLM_API_KEY: ['fake', 'j8', 'key'].join('-'),
  LLM_MODEL: 'synthetic-model',
};
const input = {
  system: 'Règle fictive',
  user: 'Donnée fictive',
  schemaName: 'QuerySpec',
};

test('the adapter uses the J0 json_object format and never includes tools', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({
      choices: [{ message: { content: '{"error":"UNSUPPORTED"}' } }],
    }),
  );
  const client = new OpenAiLlm(credentials, fetcher);
  expect(await client.completeJson(input)).toEqual({ error: 'UNSUPPORTED' });
  const [url, options] = fetcher.mock.calls[0];
  expect(String(url)).toBe('https://provider.example/v1/chat/completions');
  expect(options).toMatchObject({
    method: 'POST',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${credentials.LLM_API_KEY}`,
      'content-type': 'application/json',
    },
  });
  expect(JSON.parse(String(options?.body))).toEqual({
    model: 'synthetic-model',
    messages: [
      { role: 'system', content: input.system },
      { role: 'user', content: input.user },
    ],
    response_format: { type: 'json_object' },
  });
});

test('invalid model JSON can be retried, while incompatible URLs and transport failures throw', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: '{' } }] }),
    )
    .mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
  const client = new OpenAiLlm(
    {
      ...credentials,
      LLM_BASE_URL: 'https://provider.example/v1/chat/completions',
    },
    fetcher,
  );
  expect(await client.completeJson(input)).toBeUndefined();
  await expect(client.completeJson(input)).rejects.toThrow(
    'LLM request failed',
  );
  expect(
    () =>
      new OpenAiLlm(
        { ...credentials, LLM_BASE_URL: 'https://provider.example/?bad=1' },
        fetcher,
      ),
  ).toThrow('Invalid LLM base URL');
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
    'https://provider.example/v1/chat/completions',
    'https://provider.example/v1/chat/completions',
  ]);
});
