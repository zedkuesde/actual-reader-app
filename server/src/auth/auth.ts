import {
  argon2,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

const sessionSeconds = 12 * 60 * 60;
const loginWindowMs = 15 * 60 * 1000;
const loginAttempts = 5;
const rateWindowMs = 60 * 1000;
const rateRequests = 120;
const rateCapacity = 4096;
const cookiePathSchema = z.string().regex(/^(?:\/|(?:\/[A-Za-z0-9_-]+)+)$/);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const secretSchema = z.string().regex(/^[0-9a-f]{64}$/i);
const hostSchema = z.string().regex(/^[A-Za-z0-9.:[\]-]+$/);
const originSchema = z.url({ protocol: /^https?$/ });
const statusErrorSchema = z.object({ statusCode: z.int().optional() });
export const userNameSchema = z
  .string()
  .max(128)
  .transform((name) => name.trim().normalize('NFKC').toLowerCase())
  .pipe(
    z
      .string()
      .min(1)
      .max(64)
      .regex(/^[^\p{Cc}]+$/u),
  );
const passwordSchema = z.string().min(1).max(256);
const loginSchema = z.strictObject({
  name: userNameSchema,
  password: passwordSchema,
});
const userSchema = z.object({
  id: z.string(),
  password_hash: z
    .string()
    .regex(/^argon2id\$v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/),
});
const attemptSchema = z.object({ attempts: z.int().positive() });

function derivePassword(password: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(password),
        nonce,
        parallelism: 1,
        tagLength: 32,
        memory: 19 * 1024,
        passes: 2,
      },
      (error, derived) => (error ? reject(error) : resolve(derived)),
    );
  });
}

export async function createUser(
  db: Database.Database,
  name: string,
  password: string,
) {
  const normalizedName = userNameSchema.parse(name);
  const validPassword = passwordSchema
    .refine((value) => [...value].length >= 12)
    .parse(password);
  const salt = randomBytes(16);
  const hash = await derivePassword(validPassword, salt);
  const encoded = `argon2id$v1$${salt.toString('base64url')}$${hash.toString('base64url')}`;
  db.prepare(
    'INSERT INTO users (id, name, password_hash, created_at) VALUES (?, ?, ?, ?)',
  ).run(randomUUID(), normalizedName, encoded, new Date().toISOString());
}

export function resolveSessionSecret(value = process.env.SESSION_SECRET) {
  if (value === undefined && process.env.NODE_ENV !== 'production')
    return randomBytes(32);
  const parsed = secretSchema.safeParse(value);
  if (!parsed.success)
    throw new Error('SESSION_SECRET must contain 64 hexadecimal characters');
  return Buffer.from(parsed.data, 'hex');
}

function validLoginOrigin(
  request: FastifyRequest,
  protocol: AuthOptions['loginProtocol'],
) {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  const host = hostSchema.safeParse(request.headers.host);
  const parsed = originSchema.safeParse(origin);
  if (!host.success || !parsed.success) return false;
  return parsed.data === URL.parse(`${protocol}//${host.data}`)?.origin;
}

function contentSecurityPolicy(indexFile?: string) {
  const html = indexFile ? readFileSync(indexFile, 'utf8') : '';
  const styles = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)]
    .map(
      ([, css]) =>
        ` 'sha256-${createHash('sha256').update(css).digest('base64')}'`,
    )
    .join('');
  return [
    "default-src 'none'",
    "script-src 'self'",
    `style-src 'self'${styles}`,
    "style-src-attr 'unsafe-inline'",
    "connect-src 'self'",
    "img-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}

function publicRoute(request: FastifyRequest) {
  const read = request.method === 'GET' || request.method === 'HEAD';
  const route = request.routeOptions.url;
  const path = request.url.split('?', 1)[0];
  return (
    (read && route === '/healthz') ||
    (request.method === 'POST' && route === '/api/auth/login') ||
    (read &&
      route === '/*' &&
      (path === '/' || path === '/index.html' || path.startsWith('/assets/')))
  );
}

function rateLimiter() {
  const windows = new Map<string, { count: number; expiresAt: number }>();
  let nextSweep = 0;
  return (ip: string, now: number) => {
    if (now >= nextSweep) {
      for (const [key, window] of windows)
        if (window.expiresAt <= now) windows.delete(key);
      nextSweep = now + rateWindowMs;
    }
    const window = windows.get(ip);
    if (window && window.expiresAt > now) return ++window.count <= rateRequests;
    if (!window && windows.size >= rateCapacity) return false;
    windows.set(ip, { count: 1, expiresAt: now + rateWindowMs });
    return true;
  };
}

const errors = {
  UNAUTHENTICATED: {
    status: 401,
    message: 'Identifiants invalides ou session expirée.',
  },
  RATE_LIMITED: {
    status: 429,
    message: 'Trop de requêtes. Réessayez plus tard.',
  },
  FORBIDDEN_CSRF: {
    status: 403,
    message: 'La sécurité de la requête n’a pas pu être vérifiée.',
  },
  VALIDATION: {
    status: 400,
    message: 'Les données de connexion sont invalides.',
  },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Le service est momentanément indisponible.',
  },
} as const;

function sendError(reply: FastifyReply, code: keyof typeof errors) {
  const { status, message } = errors[code];
  return reply.code(status).send({ error: { code, message } });
}

function sendLocked(reply: FastifyReply) {
  return reply.code(429).send({
    error: {
      code: 'RATE_LIMITED',
      message: 'Connexion temporairement verrouillée. Réessayez plus tard.',
    },
  });
}

interface AuthOptions {
  now: () => Date;
  loginProtocol: 'http:' | 'https:';
  webRoot?: string;
}

export function installAuth(
  app: FastifyInstance,
  db: Database.Database,
  secret: Buffer,
  { now, loginProtocol, webRoot }: AuthOptions,
) {
  const cookiePath = cookiePathSchema.parse(
    process.env.SESSION_COOKIE_PATH ?? '/',
  );
  const cookieName =
    cookiePath === '/' ? '__Host-actual-reader' : '__Secure-actual-reader';
  function sessionCookie(value: string, seconds: number) {
    return `${cookieName}=${value}; Path=${cookiePath}; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;
  }
  function readCookie(request: FastifyRequest) {
    const prefix = `${cookieName}=`;
    const entry = request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return tokenSchema.safeParse(entry?.slice(prefix.length)).data;
  }
  const csp = contentSecurityPolicy(
    webRoot ? join(webRoot, 'index.html') : undefined,
  );
  const limit = rateLimiter();
  const digest = (purpose: string, input: string) =>
    createHmac('sha256', secret)
      .update(purpose)
      .update('\0')
      .update(input)
      .digest('base64url');
  const dummySalt = randomBytes(16);
  const findUser = db.prepare(
    'SELECT id, password_hash FROM users WHERE name = ?',
  );
  const sessionValid = db.prepare(
    'SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?',
  );
  const insertSession = db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
  );
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpiredSessions = db.prepare(
    'DELETE FROM sessions WHERE expires_at <= ?',
  );
  const clearAttempts = db.prepare('DELETE FROM login_attempts WHERE key = ?');
  const expireAttempts = db.prepare(
    'DELETE FROM login_attempts WHERE expires_at <= ?',
  );
  const findAttempts = db.prepare(
    'SELECT attempts FROM login_attempts WHERE key = ?',
  );
  const countAttempt = db.prepare(`
    INSERT INTO login_attempts (key, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1
  `);
  const reserveAttempt = db.transaction((key: string, time: number) => {
    expireAttempts.run(time);
    const attempts =
      attemptSchema.safeParse(findAttempts.get(key)).data?.attempts ?? 0;
    if (attempts >= loginAttempts) return null;
    countAttempt.run(key, time + loginWindowMs);
    return attempts + 1;
  });
  const rotateSession = db.transaction(
    (userId: string, priorToken: string | undefined, time: number) => {
      deleteExpiredSessions.run(time);
      if (priorToken) deleteSession.run(digest('session', priorToken));
      const token = randomBytes(32).toString('base64url');
      insertSession.run(
        digest('session', token),
        userId,
        time + sessionSeconds * 1000,
      );
      return token;
    },
  );
  let pendingPasswords = 0;

  app.setErrorHandler((error, _request, reply) => {
    const status = statusErrorSchema.safeParse(error).data?.statusCode ?? 500;
    return sendError(
      reply,
      status >= 400 && status < 500 ? 'VALIDATION' : 'ACTUAL_UNAVAILABLE',
    );
  });

  app.addHook('onRequest', async (request, reply) => {
    const publiclyServed = publicRoute(request);
    reply
      .header('Content-Security-Policy', csp)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Frame-Options', 'DENY');
    if (!publiclyServed || request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store');
    }
    if (
      request.routeOptions.url !== '/healthz' &&
      !limit(request.ip, now().getTime())
    ) {
      return sendError(reply, 'RATE_LIMITED');
    }
    if (publiclyServed) return;

    const token = readCookie(request);
    if (
      !token ||
      !sessionValid.get(digest('session', token), now().getTime())
    ) {
      return sendError(reply, 'UNAUTHENTICATED');
    }
    const csrf = digest('csrf', token);
    if (request.method === 'GET' || request.method === 'HEAD') {
      reply.header('X-CSRF-Token', csrf);
    } else {
      const received = tokenSchema.safeParse(request.headers['x-csrf-token']);
      if (
        !received.success ||
        !timingSafeEqual(Buffer.from(csrf), Buffer.from(received.data))
      ) {
        return sendError(reply, 'FORBIDDEN_CSRF');
      }
    }
  });

  app.post('/api/auth/login', async (request, reply) => {
    if (!validLoginOrigin(request, loginProtocol))
      return sendError(reply, 'FORBIDDEN_CSRF');
    const credentials = loginSchema.safeParse(request.body);
    if (!credentials.success) return sendError(reply, 'VALIDATION');
    if (pendingPasswords >= 8) return sendError(reply, 'RATE_LIMITED');
    const { name, password } = credentials.data;
    const key = digest('login', JSON.stringify([request.ip, name]));
    const attempt = reserveAttempt(key, now().getTime());
    if (attempt === null) return sendLocked(reply);

    const user = userSchema.safeParse(findUser.get(name)).data;
    let passwordMatches = false;
    pendingPasswords++;
    try {
      const [, , salt, expected] = user?.password_hash.split('$') ?? [];
      const actual = await derivePassword(
        password,
        salt ? Buffer.from(salt, 'base64url') : dummySalt,
      );
      passwordMatches =
        !!expected &&
        timingSafeEqual(actual, Buffer.from(expected, 'base64url'));
    } finally {
      pendingPasswords--;
    }
    if (!user || !passwordMatches) {
      return attempt === loginAttempts
        ? sendLocked(reply)
        : sendError(reply, 'UNAUTHENTICATED');
    }
    clearAttempts.run(key);
    const token = rotateSession(user.id, readCookie(request), now().getTime());
    return reply
      .header('Set-Cookie', sessionCookie(token, sessionSeconds))
      .send({ csrfToken: digest('csrf', token) });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = readCookie(request);
    if (token) deleteSession.run(digest('session', token));
    return reply.header('Set-Cookie', sessionCookie('', 0)).code(204).send();
  });
}
