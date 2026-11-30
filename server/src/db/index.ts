import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './schema.js';

export type DbInstance = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __miniGameSql?: ReturnType<typeof postgres>;
  __miniGameDb?: DbInstance;
};

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function getDb(): DbInstance | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;

  if (!globalForDb.__miniGameDb) {
    const client = postgres(url, {
      max: 5,
      prepare: false, // Safe for Neon / PgBouncer transaction poolers
    });
    globalForDb.__miniGameSql = client;
    globalForDb.__miniGameDb = drizzle(client, { schema });
  }

  return globalForDb.__miniGameDb;
}

export async function closeDb(): Promise<void> {
  if (globalForDb.__miniGameSql) {
    await globalForDb.__miniGameSql.end({ timeout: 3 });
    globalForDb.__miniGameSql = undefined;
    globalForDb.__miniGameDb = undefined;
  }
}
