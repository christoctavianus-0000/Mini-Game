import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { InMemorySaveRepository } from '../lib/saveRepository.js';
import { isAllowedRedirectUrl } from '../lib/origins.js';

function makeValidBndState(overrides: Record<string, unknown> = {}) {
  return {
    points: 25,
    cumulativePoints: 0,
    rank: 'C',
    ownedCounts: { '1': 1, '16': 1, '23': 1, '24': 1, '52': 1, '62': 1, '103': 1 },
    everCollected: [1, 16, 23, 24, 52, 62, 103],
    lostCards: [],
    sandboxUnlockAll: false,
    decks: [
      { id: 'deck_1', name: 'Savalon Starter', cards: [1, 16, 23, 24, 52, 62] },
    ],
    activeDeckId: 'deck_1',
    npcWins: {},
    npcClaimedCards: {},
    ...overrides,
  };
}

function createTestHarness() {
  const repo = new InMemorySaveRepository();
  const app = createApp({
    checkDatabase: async () => 'connected',
    getEnabledProviders: () => ({ emailPassword: true, github: true, google: false }),
    getSaveRepository: () => repo,
    resolveSession: async (headers) => {
      const auth = headers.get('authorization');
      if (auth === 'Bearer valid-user-1') {
        return {
          user: { id: 'user-1', name: 'Seth', email: 'seth@excillant.test' },
          token: 'valid-user-1',
        };
      }
      if (auth === 'Bearer valid-user-2') {
        return {
          user: { id: 'user-2', name: 'Gloria', email: 'gloria@excillant.test' },
          token: 'valid-user-2',
        };
      }
      return null;
    },
  });
  return { app, repo };
}

describe('Mini Game Server API', () => {
  it('returns health status and enabled auth providers', async () => {
    const { app } = createTestHarness();

    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({
      ok: true,
      service: 'mini-game-server',
      database: 'connected',
    });

    const providersRes = await app.request('/api/auth/providers');
    expect(providersRes.status).toBe(200);
    expect(await providersRes.json()).toEqual({
      emailPassword: true,
      github: true,
      google: false,
    });
  });

  it('enforces strict CORS allowlist (GitHub Pages & Capacitor Android allowed, untrusted blocked)', async () => {
    const { app } = createTestHarness();

    const ghRes = await app.request('/api/health', {
      headers: { Origin: 'https://christoctavianus-0000.github.io' },
    });
    expect(ghRes.headers.get('access-control-allow-origin')).toBe(
      'https://christoctavianus-0000.github.io'
    );
    expect(ghRes.headers.get('access-control-expose-headers')).toContain('set-auth-token');

    const capRes = await app.request('/api/health', {
      headers: { Origin: 'https://localhost' },
    });
    expect(capRes.headers.get('access-control-allow-origin')).toBe('https://localhost');

    const evilRes = await app.request('/api/health', {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(evilRes.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects unauthenticated save requests with 401', async () => {
    const { app } = createTestHarness();
    const res = await app.request('/api/saves/bnd');
    expect(res.status).toBe(401);
  });

  it('handles full BnD save lifecycle, optimistic revision locking, 409 conflicts, and force overwrite', async () => {
    const { app } = createTestHarness();
    const authHeaders = {
      Authorization: 'Bearer valid-user-1',
      'Content-Type': 'application/json',
    };

    // 1. Empty initial read
    const initialGet = await app.request('/api/saves/bnd', { headers: authHeaders });
    expect(initialGet.status).toBe(200);
    expect(await initialGet.json()).toEqual({ exists: false, gameSlug: 'bnd' });

    // 2. First upload creates revision 1 + computed summary
    const put1 = await app.request('/api/saves/bnd', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: null,
        state: makeValidBndState({ points: 60, cumulativePoints: 210, rank: 'B', npcWins: { shirley_savalon: 2 } }),
      }),
    });
    expect(put1.status).toBe(200);
    const put1Body = (await put1.json()) as {
      revision: number;
      summary: { rank: string; points: number; totalWins: number; cardsCollected: number };
    };
    expect(put1Body.revision).toBe(1);
    expect(put1Body.summary).toMatchObject({
      rank: 'B',
      points: 60,
      totalWins: 2,
      cardsCollected: 7,
    });

    // 3. Sequential update with matching expectedRevision -> revision 2
    const put2 = await app.request('/api/saves/bnd', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: 1,
        state: makeValidBndState({ points: 90, cumulativePoints: 240, rank: 'B' }),
      }),
    });
    expect(put2.status).toBe(200);
    expect(((await put2.json()) as { revision: number }).revision).toBe(2);

    // 4. Stale expectedRevision -> 409 Conflict returning latest serverSave
    const stalePut = await app.request('/api/saves/bnd', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: 1,
        state: makeValidBndState({ points: 10 }),
      }),
    });
    expect(stalePut.status).toBe(409);
    const conflictBody = (await stalePut.json()) as {
      error: string;
      serverSave: { revision: number; state: { points: number } };
    };
    expect(conflictBody.error).toBe('REVISION_CONFLICT');
    expect(conflictBody.serverSave.revision).toBe(2);
    expect(conflictBody.serverSave.state.points).toBe(90);

    // 5. Force overwrite -> revision 3
    const forcePut = await app.request('/api/saves/bnd', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: 1,
        force: true,
        state: makeValidBndState({ points: 120 }),
      }),
    });
    expect(forcePut.status).toBe(200);
    expect(((await forcePut.json()) as { revision: number }).revision).toBe(3);

    // 6. Arcade Hub summary list
    const listRes = await app.request('/api/saves', { headers: authHeaders });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { saves: Array<{ gameSlug: string; revision: number }> };
    expect(listBody.saves).toHaveLength(1);
    expect(listBody.saves[0]).toMatchObject({ gameSlug: 'bnd', revision: 3 });

    // 7. Delete save
    const delRes = await app.request('/api/saves/bnd', {
      method: 'DELETE',
      headers: authHeaders,
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true, gameSlug: 'bnd', deleted: true });
  });

  it('rejects malformed BnD save payloads with 400', async () => {
    const { app } = createTestHarness();
    const res = await app.request('/api/saves/bnd', {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer valid-user-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        schemaVersion: 1,
        state: makeValidBndState({
          decks: [{ id: 'd1', name: 'Bad', cards: [999, 1, 2, 3, 4, 5] }],
        }),
      }),
    });
    expect(res.status).toBe(400);
  });

  it('blocks untrusted OAuth redirect URLs and supports single-use handoff code exchange', async () => {
    const { app, repo } = createTestHarness();

    expect(isAllowedRedirectUrl('https://christoctavianus-0000.github.io/Mini-Game/')).toBe(true);
    expect(isAllowedRedirectUrl('https://evil.example.com/steal')).toBe(false);
    expect(isAllowedRedirectUrl('javascript:alert(1)')).toBe(false);

    const badStart = await app.request(
      '/api/oauth/start?provider=github&redirect=https://evil.example.com/'
    );
    expect(badStart.status).toBe(400);

    const code = await repo.createHandoffCode('valid-user-1', 120);
    const exchange1 = await app.request('/api/oauth/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    expect(exchange1.status).toBe(200);
    expect(await exchange1.json()).toEqual({
      token: 'valid-user-1',
      user: { id: 'user-1', name: 'Seth', email: 'seth@excillant.test' },
    });

    // Single-use: second exchange with the same code must fail
    const exchange2 = await app.request('/api/oauth/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    expect(exchange2.status).toBe(400);
  });

  it('validates Digimon and FF8 Triple Triad saves and aggregates all 3 games in GET /api/saves', async () => {
    const { app } = createTestHarness();
    const authHeaders = {
      Authorization: 'Bearer valid-user-1',
      'Content-Type': 'application/json',
    };

    const bndPut = await app.request('/api/saves/bnd', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: null,
        state: makeValidBndState({ points: 100 }),
      }),
    });
    expect(bndPut.status).toBe(200);

    const digimonPut = await app.request('/api/saves/digimon', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: null,
        state: {
          decks: [
            {
              id: 'deck_1',
              name: 'Flame Starter',
              cards: Array.from({ length: 30 }, (_, i) => i + 1),
              baseDeckId: 'starter_flame',
              updatedAt: 1700000000000,
            },
          ],
          activeDeckId: 'deck_1',
          stats: {
            totalWins: 7,
            totalLosses: 2,
            totalDraws: 1,
            byOpponent: {
              agumon_opp: {
                opponentId: 'agumon_opp',
                wins: 4,
                losses: 1,
                draws: 0,
                currentStreak: 2,
                bestStreak: 3,
                lastPlayedAt: 1700000001000,
              },
              veemon_opp: {
                opponentId: 'veemon_opp',
                wins: 3,
                losses: 1,
                draws: 1,
                currentStreak: 1,
                bestStreak: 2,
              },
            },
          },
          partnerConfigs: {
            '1': { equippedParts: [10], selectedArmorCardId: 201 },
          },
        },
      }),
    });
    expect(digimonPut.status).toBe(200);
    const digimonBody = (await digimonPut.json()) as {
      revision: number;
      summary: { deckCount: number; totalWins: number; opponentsDefeated: number; totalOpponents: number };
    };
    expect(digimonBody.revision).toBe(1);
    expect(digimonBody.summary).toEqual({
      deckCount: 1,
      totalWins: 7,
      opponentsDefeated: 2,
      totalOpponents: 138,
    });

    const ff8Put = await app.request('/api/saves/ff8-tt', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        schemaVersion: 1,
        expectedRevision: null,
        state: {
          version: 1,
          collection: { geezard: 2, funguar: 1, 'bite-bug': 1, 'red-bat': 1, blobra: 1 },
          everCollectedIds: ['geezard', 'funguar', 'bite-bug', 'red-bat', 'blobra', 'ifrit'],
          decks: [
            {
              id: 'deck_1',
              name: 'Balamb Starter',
              cards: ['geezard', 'funguar', 'bite-bug', 'red-bat', 'blobra'],
            },
          ],
          activeDeckId: 'deck_1',
          defeatedNpcIds: ['zell', 'quistis'],
          ccGroupStage: 3,
          queenQuestStep: 2,
          regions: { balamb: { id: 'balamb', specialRules: ['open'], tradeRule: 'one' } },
          stats: { wins: 5, losses: 1, draws: 0, totalFlips: 22, maxComboWave: 3, currentStreak: 2, bestStreak: 4 },
        },
      }),
    });
    expect(ff8Put.status).toBe(200);
    const ff8Body = (await ff8Put.json()) as {
      revision: number;
      summary: {
        cardsCollected: number;
        totalCards: number;
        defeatedNpcs: number;
        ccGroupStage: number;
        queenQuestStep: number;
      };
    };
    expect(ff8Body.revision).toBe(1);
    expect(ff8Body.summary).toEqual({
      cardsCollected: 6,
      totalCards: 110,
      defeatedNpcs: 2,
      ccGroupStage: 3,
      queenQuestStep: 2,
    });

    const ff8Get = await app.request('/api/saves/ff8-tt', { headers: authHeaders });
    expect(ff8Get.status).toBe(200);
    const ff8Loaded = (await ff8Get.json()) as {
      exists: boolean;
      state: { regions?: Record<string, unknown>; ccGroupStage: number };
    };
    expect(ff8Loaded.exists).toBe(true);
    expect(ff8Loaded.state.regions).toBeDefined();
    expect(ff8Loaded.state.ccGroupStage).toBe(3);

    const listRes = await app.request('/api/saves', { headers: authHeaders });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { saves: Array<{ gameSlug: string }> };
    const slugs = listBody.saves.map((s) => s.gameSlug).sort();
    expect(slugs).toEqual(['bnd', 'digimon', 'ff8-tt']);
  });
});
