import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  describeQuerySpec,
  promptCompileRequestSchema,
  promptCompileResponseSchema,
} from '../../../shared/src/prompt-compile.ts';
import { querySpecSchema } from '../../../shared/src/query-spec.ts';
import type { ActualService } from '../actual/actual-service.ts';
import type { LlmClient, LlmClientFactory } from './client.ts';
import {
  collectPromptContext,
  LlmOutputProblem,
  PromptInputProblem,
  restoreMentionIds,
} from './prompt-context.ts';
import type { PromptContext } from './prompt-context.ts';
import { compilePromptSystem } from './prompts.ts';

const llmOutput = z.union([
  querySpecSchema,
  z.strictObject({ error: z.literal('UNSUPPORTED') }),
]);

const errors = {
  VALIDATION: {
    status: 400,
    message: 'Le prompt ou une mention est invalide.',
  },
  UNKNOWN_TAG: { status: 422, message: 'Un tag sélectionné est inconnu.' },
  LLM_INVALID_OUTPUT: {
    status: 502,
    message: 'Le modèle n’a pas produit de spécification valide.',
  },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Actual est indisponible. Réessayez plus tard.',
  },
} as const;

function sendError(
  reply: FastifyReply,
  code: keyof typeof errors,
  message: string = errors[code].message,
) {
  return reply.code(errors[code].status).send({ error: { code, message } });
}

async function compile(llm: LlmClient, context: PromptContext) {
  const { text, mentions } = context;
  let validationError: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await llm.completeJson({
      system: compilePromptSystem,
      schemaName: 'QuerySpec',
      user: JSON.stringify({ text, mentions, validationError }),
    });
    const parsed = llmOutput.safeParse(raw);
    if (!parsed.success) {
      const issue = querySpecSchema.safeParse(raw).error?.issues[0];
      const field = issue?.path.length ? issue.path.join('.') : 'objet';
      validationError = `Le champ ${field} ne respecte pas le schéma QuerySpec.`;
      continue;
    }
    if ('error' in parsed.data) return { unsupported: true } as const;
    try {
      const spec = restoreMentionIds(parsed.data, context);
      return {
        result: promptCompileResponseSchema.parse({
          spec,
          description: describeQuerySpec(spec),
        }),
      } as const;
    } catch (error) {
      validationError =
        error instanceof LlmOutputProblem
          ? error.message
          : 'Les filtres et la période doivent respecter les mentions autorisées.';
    }
  }
  return { invalid: true } as const;
}

export function registerPromptRoutes(
  app: FastifyInstance,
  actual: ActualService,
  createLlm: LlmClientFactory,
) {
  app.post('/api/prompt/compile', async (request, reply) => {
    const input = promptCompileRequestSchema.safeParse(request.body);
    if (!input.success) return sendError(reply, 'VALIDATION');

    let context: PromptContext;
    try {
      context = await collectPromptContext(input.data.promptDoc, actual);
    } catch (error) {
      if (error instanceof PromptInputProblem)
        return sendError(reply, error.code, error.message);
      return sendError(reply, 'ACTUAL_UNAVAILABLE');
    }

    try {
      const compilation = await compile(createLlm(), context);
      if (compilation.result) return compilation.result;
      if (compilation.unsupported)
        return sendError(
          reply,
          'VALIDATION',
          'Ce prompt ne peut pas être traduit en carte.',
        );
      return sendError(reply, 'LLM_INVALID_OUTPUT');
    } catch {
      return sendError(reply, 'LLM_INVALID_OUTPUT');
    }
  });
}
