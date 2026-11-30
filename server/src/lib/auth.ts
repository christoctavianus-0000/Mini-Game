import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins';
import { getDb, type DbInstance } from '../db/index.js';
import * as schema from '../db/schema.js';
import { getAllowedOrigins } from './origins.js';

export interface AuthUserSummary {
  id: string;
  name: string;
  email: string;
}

export interface EnabledProviders {
  emailPassword: true;
  github: boolean;
  google: boolean;
}

export function getEnabledProviders(): EnabledProviders {
  return {
    emailPassword: true,
    github: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  };
}

function buildSocialProviders() {
  const providers: Record<string, { clientId: string; clientSecret: string }> = {};

  if (process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) {
    providers.github = {
      clientId: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
    };
  }

  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    };
  }

  return providers;
}

export function getAuthBaseUrl(requestUrl?: string): string {
  if (process.env.BETTER_AUTH_URL?.trim()) {
    return process.env.BETTER_AUTH_URL.trim().replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL?.trim()) {
    return `https://${process.env.VERCEL_URL.trim()}`;
  }
  if (requestUrl) {
    try {
      return new URL(requestUrl).origin;
    } catch {
      // Fallback below
    }
  }
  return `http://127.0.0.1:${process.env.PORT || '3001'}`;
}

function createAuth(db: DbInstance) {
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
    },
    socialProviders: buildSocialProviders(),
    plugins: [bearer()],
    trustedOrigins: getAllowedOrigins(),
    secret: process.env.BETTER_AUTH_SECRET || 'dev-only-secret-change-in-production-min-32',
    baseURL: getAuthBaseUrl(),
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as {
  __miniGameAuth?: AuthInstance;
};

export function getAuth(): AuthInstance | null {
  const db = getDb();
  if (!db) return null;

  if (!globalForAuth.__miniGameAuth) {
    globalForAuth.__miniGameAuth = createAuth(db);
  }
  return globalForAuth.__miniGameAuth;
}

export async function resolveSessionFromHeaders(
  headers: Headers,
  authInstance: AuthInstance | null = getAuth()
): Promise<{ user: AuthUserSummary; token?: string } | null> {
  if (!authInstance) return null;
  try {
    const result = await authInstance.api.getSession({ headers });
    if (!result?.user) return null;
    const sessionToken =
      typeof result.session?.token === 'string' ? result.session.token : undefined;
    return {
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
      },
      token: sessionToken,
    };
  } catch {
    return null;
  }
}
