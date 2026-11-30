import { z } from 'zod';

export const GAME_SLUGS = ['bnd', 'digimon', 'ff8-tt'] as const;
export type GameSlug = (typeof GAME_SLUGS)[number];

export const MAX_SAVE_STATE_BYTES = 256 * 1024;

export function isValidGameSlug(value: string): value is GameSlug {
  return (GAME_SLUGS as readonly string[]).includes(value);
}

const bndCardIdSchema = z.number().int().min(1).max(105);

export const bndSaveStateSchema = z
  .object({
    points: z.number().int().min(0).max(999_999_999),
    cumulativePoints: z.number().int().min(0).max(999_999_999),
    rank: z.enum(['C', 'B', 'A', 'S']),
    ownedCounts: z.record(
      z.string().regex(/^\d+$/),
      z.number().int().min(0).max(999)
    ),
    everCollected: z.array(bndCardIdSchema).max(105),
    lostCards: z.array(bndCardIdSchema).max(105),
    sandboxUnlockAll: z.boolean(),
    decks: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          name: z.string().min(1).max(64),
          cards: z.array(bndCardIdSchema).length(6),
        })
      )
      .min(1)
      .max(10),
    activeDeckId: z.string().min(1).max(64),
    npcWins: z.record(z.string().min(1).max(80), z.number().int().min(0).max(999_999)),
    npcClaimedCards: z.record(
      z.string().min(1).max(80),
      z.array(bndCardIdSchema).max(105)
    ),
  })
  .superRefine((val, ctx) => {
    for (const rawKey of Object.keys(val.ownedCounts)) {
      const id = Number(rawKey);
      if (!Number.isInteger(id) || id < 1 || id > 105) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid BnD card ID in ownedCounts: ${rawKey}`,
        });
      }
    }
  });

export const digimonSaveStateSchema = z.object({
  decks: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(64),
        cards: z.array(z.number().int().min(1).max(301)).max(30),
        baseDeckId: z.string().max(80).optional(),
        updatedAt: z.number().nonnegative(),
      })
    )
    .max(50),
  activeDeckId: z.string().min(1).max(64),
  stats: z.object({
    totalWins: z.number().int().min(0),
    totalLosses: z.number().int().min(0),
    totalDraws: z.number().int().min(0),
    byOpponent: z.record(
      z.string(),
      z.object({
        opponentId: z.string(),
        wins: z.number().int().min(0),
        losses: z.number().int().min(0),
        draws: z.number().int().min(0),
        currentStreak: z.number().int().min(0),
        bestStreak: z.number().int().min(0),
        lastPlayedAt: z.number().nonnegative().optional(),
      })
    ),
  }),
  partnerConfigs: z.record(z.string(), z.unknown()).optional(),
});

export const ff8TtSaveStateSchema = z.object({
  version: z.number().int().min(1).optional(),
  collection: z.record(z.string(), z.number().int().min(0).max(999)),
  everCollectedIds: z.array(z.string().min(1).max(80)).max(110),
  decks: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(64),
        cards: z.array(z.string().min(1).max(80)).length(5),
      })
    )
    .min(1)
    .max(10),
  activeDeckId: z.string().min(1).max(64),
  defeatedNpcIds: z.array(z.string().min(1).max(80)).max(200),
  ccGroupStage: z.number().int().min(0).max(20),
  queenQuestStep: z.number().int().min(0).max(20),
}).passthrough();

export const putSaveBodySchema = z.object({
  schemaVersion: z.number().int().min(1).max(100).default(1),
  expectedRevision: z.number().int().min(0).nullable().optional(),
  force: z.boolean().optional(),
  state: z.record(z.string(), z.unknown()),
});

export function validateSaveState(
  gameSlug: GameSlug,
  rawState: Record<string, unknown>
):
  | { ok: true; state: Record<string, unknown>; summary: Record<string, unknown> }
  | { ok: false; message: string } {
  let serializedSize = 0;
  try {
    serializedSize = Buffer.byteLength(JSON.stringify(rawState), 'utf8');
  } catch {
    return { ok: false, message: 'Save payload is not serializable JSON.' };
  }

  if (serializedSize > MAX_SAVE_STATE_BYTES) {
    return {
      ok: false,
      message: `Save payload exceeds maximum size (${MAX_SAVE_STATE_BYTES} bytes).`,
    };
  }

  if (gameSlug === 'bnd') {
    const parsed = bndSaveStateSchema.safeParse(rawState);
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message || 'Invalid BnD save payload.',
      };
    }
    return {
      ok: true,
      state: parsed.data as unknown as Record<string, unknown>,
      summary: computeSaveSummary('bnd', parsed.data),
    };
  }

  if (gameSlug === 'digimon') {
    const parsed = digimonSaveStateSchema.safeParse(rawState);
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message || 'Invalid Digimon save payload.',
      };
    }
    return {
      ok: true,
      state: parsed.data as unknown as Record<string, unknown>,
      summary: computeSaveSummary('digimon', parsed.data),
    };
  }

  const parsed = ff8TtSaveStateSchema.safeParse(rawState);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message || 'Invalid Triple Triad save payload.',
    };
  }
  return {
    ok: true,
    state: parsed.data as unknown as Record<string, unknown>,
    summary: computeSaveSummary('ff8-tt', parsed.data),
  };
}

export function computeSaveSummary(
  gameSlug: GameSlug,
  state: Record<string, unknown>
): Record<string, unknown> {
  if (gameSlug === 'bnd') {
    const everCollected = Array.isArray(state.everCollected) ? state.everCollected : [];
    const npcWins = (state.npcWins && typeof state.npcWins === 'object'
      ? state.npcWins
      : {}) as Record<string, unknown>;
    const totalWins = Object.values(npcWins).reduce<number>(
      (acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) ? v : 0),
      0
    );
    return {
      rank: typeof state.rank === 'string' ? state.rank : 'C',
      points: typeof state.points === 'number' ? state.points : 0,
      cumulativePoints: typeof state.cumulativePoints === 'number' ? state.cumulativePoints : 0,
      cardsCollected: everCollected.length,
      totalCards: 105,
      totalWins,
      sandboxUnlockAll: Boolean(state.sandboxUnlockAll),
    };
  }

  if (gameSlug === 'digimon') {
    const decks = Array.isArray(state.decks) ? state.decks : [];
    const stats = (state.stats && typeof state.stats === 'object'
      ? state.stats
      : {}) as Record<string, unknown>;
    const byOpponent = (stats.byOpponent && typeof stats.byOpponent === 'object'
      ? stats.byOpponent
      : {}) as Record<string, { wins?: number }>;
    const opponentsDefeated = Object.values(byOpponent).filter(
      (rec) => typeof rec?.wins === 'number' && rec.wins > 0
    ).length;

    return {
      deckCount: decks.length,
      totalWins: typeof stats.totalWins === 'number' ? stats.totalWins : 0,
      opponentsDefeated,
      totalOpponents: 138,
    };
  }

  const everCollectedIds = Array.isArray(state.everCollectedIds) ? state.everCollectedIds : [];
  const defeatedNpcIds = Array.isArray(state.defeatedNpcIds) ? state.defeatedNpcIds : [];
  return {
    cardsCollected: everCollectedIds.length,
    totalCards: 110,
    defeatedNpcs: defeatedNpcIds.length,
    ccGroupStage: typeof state.ccGroupStage === 'number' ? state.ccGroupStage : 0,
    queenQuestStep: typeof state.queenQuestStep === 'number' ? state.queenQuestStep : 0,
  };
}
