import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sql } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from './db/index.js';
import {
  getAuth,
  getAuthBaseUrl,
  getEnabledProviders,
  resolveSessionFromHeaders,
  type AuthInstance,
  type AuthUserSummary,
  type EnabledProviders,
} from './lib/auth.js';
import { isAllowedOrigin, isAllowedRedirectUrl } from './lib/origins.js';
import {
  DrizzleSaveRepository,
  type SaveRepository,
} from './lib/saveRepository.js';
import {
  isValidGameSlug,
  putSaveBodySchema,
  validateSaveState,
} from './lib/saveSchemas.js';

export interface AppDependencies {
  checkDatabase?: () => Promise<'connected' | 'unconfigured' | 'error'>;
  getEnabledProviders?: () => EnabledProviders;
  getAuth?: () => AuthInstance | null;
  resolveSession?: (
    headers: Headers
  ) => Promise<{ user: AuthUserSummary; token?: string } | null>;
  getSaveRepository?: () => SaveRepository | null;
}

async function defaultCheckDatabase(): Promise<'connected' | 'unconfigured' | 'error'> {
  if (!isDatabaseConfigured()) return 'unconfigured';
  const db = getDb();
  if (!db) return 'unconfigured';
  try {
    await db.execute(sql`SELECT 1`);
    return 'connected';
  } catch {
    return 'error';
  }
}

export function createApp(deps: AppDependencies = {}) {
  const app = new Hono();

  const checkDatabase = deps.checkDatabase ?? defaultCheckDatabase;
  const resolveProviders = deps.getEnabledProviders ?? getEnabledProviders;
  const resolveAuth = deps.getAuth ?? getAuth;
  const resolveSession =
    deps.resolveSession ?? ((headers: Headers) => resolveSessionFromHeaders(headers, resolveAuth()));
  const resolveRepo =
    deps.getSaveRepository ??
    (() => {
      const db = getDb();
      return db ? new DrizzleSaveRepository(db) : null;
    });

  app.use(
    '/api/*',
    cors({
      origin: (origin) => (isAllowedOrigin(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      exposeHeaders: ['set-auth-token'],
      credentials: true,
      maxAge: 86400,
    })
  );

  app.get('/', (c) => {
    return c.json({
      ok: true,
      service: 'mini-game-server',
      health: '/api/health',
    });
  });

  app.get('/api/health', async (c) => {
    const database = await checkDatabase();
    return c.json({
      ok: true,
      service: 'mini-game-server',
      database,
    });
  });

  app.get('/api/auth/providers', (c) => {
    return c.json(resolveProviders());
  });

  // OAuth -> single-use handoff code -> Bearer token flow for cross-origin static web apps
  app.get('/api/oauth/start', async (c) => {
    const provider = c.req.query('provider');
    const redirect = c.req.query('redirect');

    if (provider !== 'github' && provider !== 'google') {
      return c.json({ error: 'INVALID_PROVIDER' }, 400);
    }

    const enabled = resolveProviders();
    if (!enabled[provider]) {
      return c.json({ error: 'PROVIDER_NOT_CONFIGURED' }, 400);
    }

    if (!isAllowedRedirectUrl(redirect)) {
      return c.json({ error: 'INVALID_REDIRECT_ORIGIN' }, 400);
    }

    const auth = resolveAuth();
    if (!auth) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    const baseUrl = getAuthBaseUrl(c.req.url);
    const completeUrl = `${baseUrl}/api/oauth/complete?redirect=${encodeURIComponent(redirect!)}`;

    const upstreamReq = new Request(`${baseUrl}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: baseUrl,
      },
      body: JSON.stringify({
        provider,
        callbackURL: completeUrl,
        errorCallbackURL: redirect,
      }),
    });

    const upstreamRes = await auth.handler(upstreamReq);
    const outHeaders = new Headers();
    const setCookies =
      typeof upstreamRes.headers.getSetCookie === 'function'
        ? upstreamRes.headers.getSetCookie()
        : [];
    for (const cookie of setCookies) {
      outHeaders.append('set-cookie', cookie);
    }

    if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
      const location = upstreamRes.headers.get('location');
      if (location) {
        outHeaders.set('location', location);
        return new Response(null, { status: 302, headers: outHeaders });
      }
    }

    let payload: { url?: string } | null = null;
    try {
      payload = (await upstreamRes.json()) as { url?: string };
    } catch {
      payload = null;
    }

    if (!payload?.url) {
      return c.json({ error: 'OAUTH_START_FAILED' }, 502);
    }

    outHeaders.set('location', payload.url);
    return new Response(null, { status: 302, headers: outHeaders });
  });

  app.get('/api/oauth/complete', async (c) => {
    const redirect = c.req.query('redirect');
    if (!isAllowedRedirectUrl(redirect)) {
      return c.json({ error: 'INVALID_REDIRECT_ORIGIN' }, 400);
    }

    const repo = resolveRepo();
    if (!repo) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    const session = await resolveSession(c.req.raw.headers);
    if (!session?.token) {
      const target = new URL(redirect!);
      target.searchParams.set('arcade_auth_error', 'oauth_session_missing');
      return c.redirect(target.toString(), 302);
    }

    const code = await repo.createHandoffCode(session.token, 120);
    const target = new URL(redirect!);
    target.searchParams.set('arcade_code', code);
    return c.redirect(target.toString(), 302);
  });

  app.post('/api/oauth/exchange', async (c) => {
    const repo = resolveRepo();
    if (!repo) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    let body: { code?: unknown } = {};
    try {
      body = (await c.req.json()) as { code?: unknown };
    } catch {
      return c.json({ error: 'INVALID_JSON' }, 400);
    }

    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      return c.json({ error: 'MISSING_CODE' }, 400);
    }

    const token = await repo.consumeHandoffCode(code);
    if (!token) {
      return c.json({ error: 'INVALID_OR_EXPIRED_CODE' }, 400);
    }

    const headers = new Headers();
    headers.set('authorization', `Bearer ${token}`);
    const session = await resolveSession(headers);
    if (!session) {
      return c.json({ error: 'SESSION_INVALID' }, 401);
    }

    return c.json({
      token,
      user: session.user,
    });
  });

  app.all('/api/auth/*', async (c) => {
    const auth = resolveAuth();
    if (!auth) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }
    return auth.handler(c.req.raw);
  });

  app.get('/api/saves', async (c) => {
    const session = await resolveSession(c.req.raw.headers);
    if (!session) {
      return c.json({ error: 'UNAUTHORIZED' }, 401);
    }

    const repo = resolveRepo();
    if (!repo) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    const rows = await repo.listByUser(session.user.id);
    return c.json({
      user: session.user,
      saves: rows.map((row) => ({
        gameSlug: row.gameSlug,
        schemaVersion: row.schemaVersion,
        revision: row.revision,
        summary: row.summary,
        updatedAt: row.updatedAt,
      })),
    });
  });

  app.get('/api/saves/:gameSlug', async (c) => {
    const gameSlug = c.req.param('gameSlug');
    if (!isValidGameSlug(gameSlug)) {
      return c.json({ error: 'UNKNOWN_GAME_SLUG' }, 404);
    }

    const session = await resolveSession(c.req.raw.headers);
    if (!session) {
      return c.json({ error: 'UNAUTHORIZED' }, 401);
    }

    const repo = resolveRepo();
    if (!repo) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    const save = await repo.getByUserAndGame(session.user.id, gameSlug);
    if (!save) {
      return c.json({ exists: false, gameSlug });
    }

    return c.json({
      exists: true,
      gameSlug: save.gameSlug,
      schemaVersion: save.schemaVersion,
      revision: save.revision,
      state: save.state,
      summary: save.summary,
      updatedAt: save.updatedAt,
    });
  });

  app.put('/api/saves/:gameSlug', async (c) => {
    const gameSlug = c.req.param('gameSlug');
    if (!isValidGameSlug(gameSlug)) {
      return c.json({ error: 'UNKNOWN_GAME_SLUG' }, 404);
    }

    const session = await resolveSession(c.req.raw.headers);
    if (!session) {
      return c.json({ error: 'UNAUTHORIZED' }, 401);
    }

    const repo = resolveRepo();
    if (!repo) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'INVALID_JSON' }, 400);
    }

    const bodyResult = putSaveBodySchema.safeParse(rawBody);
    if (!bodyResult.success) {
      return c.json(
        {
          error: 'INVALID_REQUEST_BODY',
          message: bodyResult.error.issues[0]?.message || 'Malformed save envelope.',
        },
        400
      );
    }

    const validated = validateSaveState(gameSlug, bodyResult.data.state);
    if (!validated.ok) {
      return c.json({ error: 'INVALID_SAVE_STATE', message: validated.message }, 400);
    }

    const result = await repo.upsertWithOptimisticLock({
      userId: session.user.id,
      gameSlug,
      schemaVersion: bodyResult.data.schemaVersion,
      expectedRevision: bodyResult.data.expectedRevision,
      force: bodyResult.data.force,
      state: validated.state,
      summary: validated.summary,
    });

    if (!result.ok) {
      return c.json(
        {
          error: 'REVISION_CONFLICT',
          serverSave: {
            gameSlug: result.conflict.gameSlug,
            schemaVersion: result.conflict.schemaVersion,
            revision: result.conflict.revision,
            state: result.conflict.state,
            summary: result.conflict.summary,
            updatedAt: result.conflict.updatedAt,
          },
        },
        409
      );
    }

    return c.json({
      gameSlug: result.save.gameSlug,
      schemaVersion: result.save.schemaVersion,
      revision: result.save.revision,
      summary: result.save.summary,
      updatedAt: result.save.updatedAt,
    });
  });

  app.delete('/api/saves/:gameSlug', async (c) => {
    const gameSlug = c.req.param('gameSlug');
    if (!isValidGameSlug(gameSlug)) {
      return c.json({ error: 'UNKNOWN_GAME_SLUG' }, 404);
    }

    const session = await resolveSession(c.req.raw.headers);
    if (!session) {
      return c.json({ error: 'UNAUTHORIZED' }, 401);
    }

    const repo = resolveRepo();
    if (!repo) {
      return c.json({ error: 'DATABASE_UNCONFIGURED' }, 503);
    }

    const deleted = await repo.deleteByUserAndGame(session.user.id, gameSlug);
    return c.json({ ok: true, gameSlug, deleted });
  });

  return app;
}

const app = createApp();
export default app;
