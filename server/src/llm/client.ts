import { z } from 'zod';
import { promptDocSchema } from '../../../shared/src/card.ts';
import { specFromMentions } from '../../../shared/src/prompt.ts';
import { demoAskPlan } from './ask-plan.ts';

export interface LlmClient {
  completeJson(input: {
    system: string;
    user: string;
    schemaName: string;
  }): Promise<unknown>;
}

export type LlmInput = Parameters<LlmClient['completeJson']>[0];
export type LlmClientFactory = () => LlmClient;
type FakeResponse = (input: LlmInput) => unknown | Promise<unknown>;

const settings = z.object({
  LLM_BASE_URL: z.url({ protocol: /^https?$/ }),
  LLM_API_KEY: z.string().min(1),
  LLM_MODEL: z.string().min(1),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
});
const completionResponse = z.object({
  choices: z
    .tuple([
      z.object({ message: z.object({ content: z.string().max(50_000) }) }),
    ])
    .rest(z.unknown()),
});

export class OpenAiLlm implements LlmClient {
  private readonly config: z.infer<typeof settings>;
  private readonly endpoint: URL;
  private readonly fetcher: typeof fetch;

  constructor(env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch) {
    this.config = settings.parse(env);
    this.fetcher = fetcher;
    const endpoint = new URL(this.config.LLM_BASE_URL);
    if (
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    ) {
      throw new Error('Invalid LLM base URL');
    }
    const path = endpoint.pathname.replace(/\/+$/, '');
    endpoint.pathname = path.endsWith('/chat/completions')
      ? path
      : path + '/chat/completions';
    this.endpoint = endpoint;
  }

  async completeJson({ system, user }: LlmInput): Promise<unknown> {
    const startedAt = Date.now();
    try {
      const response = await this.fetcher(this.endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.LLM_TIMEOUT_MS),
        headers: {
          authorization: `Bearer ${this.config.LLM_API_KEY}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.LLM_MODEL,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_object' },
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('LLM request failed');
      }
      try {
        const envelope = completionResponse.parse(await response.json());
        return JSON.parse(envelope.choices[0].message.content);
      } catch (error) {
        if (error instanceof SyntaxError || error instanceof z.ZodError)
          return undefined;
        throw error;
      }
    } finally {
      console.info(
        JSON.stringify({
          event: 'llm_completion',
          durationMs: Date.now() - startedAt,
        }),
      );
    }
  }
}

export function makeDefaultLlmClient(demo: boolean): LlmClient {
  return demo ? new FakeLlm() : new OpenAiLlm(process.env);
}

function demoResponse(input: LlmInput) {
  if (input.schemaName === 'AskPlan') return demoAskPlan(input.user);
  if (input.schemaName !== 'QuerySpec') return { error: 'UNSUPPORTED' };
  const prompt = promptDocSchema.strip().parse(JSON.parse(input.user));
  return specFromMentions(prompt, 'stat');
}

export class FakeLlm implements LlmClient {
  private readonly respond: FakeResponse;

  constructor(respond: FakeResponse = demoResponse) {
    this.respond = respond;
  }

  async completeJson(input: LlmInput): Promise<unknown> {
    return this.respond(input);
  }
}
