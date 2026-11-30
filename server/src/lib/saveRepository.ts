import crypto from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { DbInstance } from '../db/index.js';
import { gameSaves, oauthHandoffCodes } from '../db/schema.js';
import type { GameSlug } from './saveSchemas.js';

export interface StoredGameSave {
  userId: string;
  gameSlug: GameSlug;
  schemaVersion: number;
  revision: number;
  state: Record<string, unknown>;
  summary: Record<string, unknown>;
  updatedAt: string;
}

export interface UpsertSaveInput {
  userId: string;
  gameSlug: GameSlug;
  schemaVersion: number;
  expectedRevision?: number | null;
  force?: boolean;
  state: Record<string, unknown>;
  summary: Record<string, unknown>;
}

export type UpsertSaveResult =
  | { ok: true; save: StoredGameSave }
  | { ok: false; conflict: StoredGameSave };

export interface SaveRepository {
  listByUser(userId: string): Promise<StoredGameSave[]>;
  getByUserAndGame(userId: string, gameSlug: GameSlug): Promise<StoredGameSave | null>;
  upsertWithOptimisticLock(input: UpsertSaveInput): Promise<UpsertSaveResult>;
  deleteByUserAndGame(userId: string, gameSlug: GameSlug): Promise<boolean>;
  createHandoffCode(token: string, ttlSeconds?: number): Promise<string>;
  consumeHandoffCode(code: string): Promise<string | null>;
}

function rowToStoredSave(row: typeof gameSaves.$inferSelect): StoredGameSave {
  return {
    userId: row.userId,
    gameSlug: row.gameSlug as GameSlug,
    schemaVersion: row.schemaVersion,
    revision: row.revision,
    state: row.stateJson,
    summary: row.summaryJson,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class DrizzleSaveRepository implements SaveRepository {
  constructor(private readonly db: DbInstance) {}

  async listByUser(userId: string): Promise<StoredGameSave[]> {
    const rows = await this.db
      .select()
      .from(gameSaves)
      .where(eq(gameSaves.userId, userId));
    return rows.map(rowToStoredSave);
  }

  async getByUserAndGame(
    userId: string,
    gameSlug: GameSlug
  ): Promise<StoredGameSave | null> {
    const rows = await this.db
      .select()
      .from(gameSaves)
      .where(and(eq(gameSaves.userId, userId), eq(gameSaves.gameSlug, gameSlug)))
      .limit(1);
    return rows[0] ? rowToStoredSave(rows[0]) : null;
  }

  async upsertWithOptimisticLock(input: UpsertSaveInput): Promise<UpsertSaveResult> {
    const existing = await this.getByUserAndGame(input.userId, input.gameSlug);
    const now = new Date();

    if (!existing) {
      if (
        !input.force &&
        input.expectedRevision !== undefined &&
        input.expectedRevision !== null &&
        input.expectedRevision > 0
      ) {
        // Client expected an existing revision that no longer exists; insert as revision 1 if forced only,
        // otherwise still allow initial save if expectedRevision is null/0.
      }
      const inserted = await this.db
        .insert(gameSaves)
        .values({
          userId: input.userId,
          gameSlug: input.gameSlug,
          schemaVersion: input.schemaVersion,
          revision: 1,
          stateJson: input.state,
          summaryJson: input.summary,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      if (inserted[0]) {
        return { ok: true, save: rowToStoredSave(inserted[0]) };
      }

      // Race condition: another tab created it concurrently
      const raced = await this.getByUserAndGame(input.userId, input.gameSlug);
      if (raced && !input.force) {
        return { ok: false, conflict: raced };
      }
      if (raced && input.force) {
        return this.forceUpdate(input, now);
      }
    }

    if (existing && !input.force) {
      if (
        input.expectedRevision === undefined ||
        input.expectedRevision === null ||
        input.expectedRevision !== existing.revision
      ) {
        return { ok: false, conflict: existing };
      }

      const updated = await this.db
        .update(gameSaves)
        .set({
          schemaVersion: input.schemaVersion,
          revision: sql`${gameSaves.revision} + 1`,
          stateJson: input.state,
          summaryJson: input.summary,
          updatedAt: now,
        })
        .where(
          and(
            eq(gameSaves.userId, input.userId),
            eq(gameSaves.gameSlug, input.gameSlug),
            eq(gameSaves.revision, input.expectedRevision)
          )
        )
        .returning();

      if (updated[0]) {
        return { ok: true, save: rowToStoredSave(updated[0]) };
      }

      const latest = await this.getByUserAndGame(input.userId, input.gameSlug);
      if (latest) {
        return { ok: false, conflict: latest };
      }
    }

    return this.forceUpdate(input, now);
  }

  private async forceUpdate(input: UpsertSaveInput, now: Date): Promise<UpsertSaveResult> {
    const updated = await this.db
      .insert(gameSaves)
      .values({
        userId: input.userId,
        gameSlug: input.gameSlug,
        schemaVersion: input.schemaVersion,
        revision: 1,
        stateJson: input.state,
        summaryJson: input.summary,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [gameSaves.userId, gameSaves.gameSlug],
        set: {
          schemaVersion: input.schemaVersion,
          revision: sql`${gameSaves.revision} + 1`,
          stateJson: input.state,
          summaryJson: input.summary,
          updatedAt: now,
        },
      })
      .returning();

    return { ok: true, save: rowToStoredSave(updated[0]) };
  }

  async deleteByUserAndGame(userId: string, gameSlug: GameSlug): Promise<boolean> {
    const deleted = await this.db
      .delete(gameSaves)
      .where(and(eq(gameSaves.userId, userId), eq(gameSaves.gameSlug, gameSlug)))
      .returning({ gameSlug: gameSaves.gameSlug });
    return deleted.length > 0;
  }

  async createHandoffCode(token: string, ttlSeconds = 120): Promise<string> {
    const code = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    await this.db.insert(oauthHandoffCodes).values({
      code,
      token,
      expiresAt,
    });
    return code;
  }

  async consumeHandoffCode(code: string): Promise<string | null> {
    const now = new Date();
    const deleted = await this.db
      .delete(oauthHandoffCodes)
      .where(
        and(eq(oauthHandoffCodes.code, code), gt(oauthHandoffCodes.expiresAt, now))
      )
      .returning({ token: oauthHandoffCodes.token });
    return deleted[0]?.token ?? null;
  }
}

export class InMemorySaveRepository implements SaveRepository {
  private readonly saves = new Map<string, StoredGameSave>();
  private readonly handoffCodes = new Map<string, { token: string; expiresAt: number }>();

  private key(userId: string, gameSlug: GameSlug): string {
    return `${userId}::${gameSlug}`;
  }

  async listByUser(userId: string): Promise<StoredGameSave[]> {
    const out: StoredGameSave[] = [];
    for (const save of this.saves.values()) {
      if (save.userId === userId) out.push(structuredClone(save));
    }
    return out;
  }

  async getByUserAndGame(
    userId: string,
    gameSlug: GameSlug
  ): Promise<StoredGameSave | null> {
    const found = this.saves.get(this.key(userId, gameSlug));
    return found ? structuredClone(found) : null;
  }

  async upsertWithOptimisticLock(input: UpsertSaveInput): Promise<UpsertSaveResult> {
    const k = this.key(input.userId, input.gameSlug);
    const existing = this.saves.get(k);
    const now = new Date().toISOString();

    if (!existing) {
      const created: StoredGameSave = {
        userId: input.userId,
        gameSlug: input.gameSlug,
        schemaVersion: input.schemaVersion,
        revision: 1,
        state: structuredClone(input.state),
        summary: structuredClone(input.summary),
        updatedAt: now,
      };
      this.saves.set(k, created);
      return { ok: true, save: structuredClone(created) };
    }

    if (
      !input.force &&
      (input.expectedRevision === undefined ||
        input.expectedRevision === null ||
        input.expectedRevision !== existing.revision)
    ) {
      return { ok: false, conflict: structuredClone(existing) };
    }

    const updated: StoredGameSave = {
      userId: input.userId,
      gameSlug: input.gameSlug,
      schemaVersion: input.schemaVersion,
      revision: existing.revision + 1,
      state: structuredClone(input.state),
      summary: structuredClone(input.summary),
      updatedAt: now,
    };
    this.saves.set(k, updated);
    return { ok: true, save: structuredClone(updated) };
  }

  async deleteByUserAndGame(userId: string, gameSlug: GameSlug): Promise<boolean> {
    return this.saves.delete(this.key(userId, gameSlug));
  }

  async createHandoffCode(token: string, ttlSeconds = 120): Promise<string> {
    const code = crypto.randomBytes(24).toString('base64url');
    this.handoffCodes.set(code, {
      token,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    return code;
  }

  async consumeHandoffCode(code: string): Promise<string | null> {
    const entry = this.handoffCodes.get(code);
    this.handoffCodes.delete(code);
    if (!entry || entry.expiresAt <= Date.now()) {
      return null;
    }
    return entry.token;
  }
}
