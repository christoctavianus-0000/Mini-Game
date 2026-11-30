import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createArcadeServer } from '../serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('required files and SVG emblems exist and are valid', () => {
  const requiredFiles = [
    'index.html',
    'themeToggle.js',
    'launcher.js',
    'arcadeAuth.js',
    'serve.mjs',
    'package.json',
    'README.md',
    'assets/icons/arcade-seal.svg',
    'assets/icons/digivice.svg',
    'assets/icons/bnd-crest.svg',
    'assets/icons/triple-triad.svg',
  ];

  for (const relPath of requiredFiles) {
    const absPath = path.join(ROOT_DIR, relPath);
    assert.equal(fs.existsSync(absPath), true, `Missing required file: ${relPath}`);
    if (relPath.endsWith('.svg')) {
      const svg = fs.readFileSync(absPath, 'utf8');
      assert.match(svg, /<svg\b[^>]*>/i, `Invalid SVG root in ${relPath}`);
      assert.match(svg, /<\/svg>/i, `Missing closing </svg> in ${relPath}`);
    }
  }
});

test('index.html contains required structure, cards, assets, and responsive/a11y CSS', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

  // Head scripts & pre-paint theme check
  const headMatch = html.match(/<head>([\s\S]*?)<\/head>/i);
  assert.ok(headMatch, 'Missing <head> section');
  const head = headMatch[1];
  assert.match(head, /mini_game_theme/, 'Missing pre-paint mini_game_theme snippet');
  assert.match(head, /<script\s+src="themeToggle\.js"><\/script>/, 'Missing themeToggle.js in <head>');
  assert.match(head, /<script\s+src="launcher\.js"\s+defer><\/script>/, 'Missing deferred launcher.js in <head>');
  assert.match(head, /<script\s+src="arcadeAuth\.js"\s+defer><\/script>/, 'Missing deferred arcadeAuth.js in <head>');

  // Controls & CSS quality invariants
  assert.match(html, /class="theme-toggle-btn"/, 'Missing .theme-toggle-btn');
  assert.match(html, /class="source-switcher"/, 'Missing .source-switcher');
  assert.match(html, /class="collection upcoming"/, 'Missing upcoming placeholder card');
  assert.match(html, /prefers-reduced-motion:\s*reduce/, 'Missing prefers-reduced-motion media query');
  assert.match(html, /pointer:\s*coarse/, 'Missing pointer: coarse media query');
  assert.match(html, /:focus-visible/, 'Missing :focus-visible styles');
  assert.match(html, /env\(safe-area-inset-/, 'Missing safe-area-inset padding');
  assert.equal(/transition:\s*all\b/i.test(html), false, 'Should not use transition: all');

  // Extract all playable game cards
  const cardMatches = [...html.matchAll(/<a\s+class="collection\s+([^"]+)"([\s\S]*?)<\/a>/g)];
  assert.equal(cardMatches.length, 3, 'Expected exactly 3 playable game cards');

  for (const [, cardClass, body] of cardMatches) {
    const hrefMatch = body.match(/href="([^"]+)"/);
    const liveMatch = body.match(/data-live-href="([^"]+)"/);
    const localMatch = body.match(/data-local-href="([^"]+)"/);
    const imgMatch = body.match(/<img\s+src="([^"]+)"/);

    assert.ok(hrefMatch && liveMatch && localMatch && imgMatch, `Card ${cardClass} missing required attributes`);
    assert.match(hrefMatch[1], /^https:\/\/christoctavianus-0000\.github\.io\//);
    assert.equal(hrefMatch[1], liveMatch[1], `Card ${cardClass} static href should match data-live-href`);

    const decodedLocal = decodeURIComponent(localMatch[1]);
    assert.match(decodedLocal, /\/dist\/index\.html$/, `Card ${cardClass} data-local-href must end with /dist/index.html`);

    const gameDir = path.join(ROOT_DIR, decodedLocal.split('/')[0]);
    const localFilePath = path.join(ROOT_DIR, decodedLocal);
    if (fs.existsSync(gameDir)) {
      assert.equal(fs.existsSync(localFilePath), true, `Missing local build for ${cardClass}: ${localFilePath}`);
    }

    const iconFilePath = path.join(ROOT_DIR, imgMatch[1]);
    assert.equal(fs.existsSync(iconFilePath), true, `Missing icon for ${cardClass}: ${iconFilePath}`);
  }
});

test('themeToggle.js switches themes and syncs mini_game_theme and game_guide_theme', () => {
  const code = fs.readFileSync(path.join(ROOT_DIR, 'themeToggle.js'), 'utf8');
  const storageMap = new Map();
  const docListeners = {};
  const winListeners = {};
  const rootAttrs = new Map();
  const metaAttrs = new Map([['content', '#0b1017']]);

  const btnAttrs = new Map();
  const fakeButton = {
    setAttribute: (k, v) => btnAttrs.set(k, String(v)),
    getAttribute: (k) => btnAttrs.get(k) ?? null,
    closest: (sel) => (sel === '.theme-toggle-btn' ? fakeButton : null),
  };

  const sandbox = {
    document: {
      cookie: '',
      readyState: 'complete',
      documentElement: {
        setAttribute: (k, v) => rootAttrs.set(k, String(v)),
        getAttribute: (k) => rootAttrs.get(k) ?? null,
        removeAttribute: (k) => rootAttrs.delete(k),
      },
      querySelector: (sel) =>
        sel === 'meta[name="theme-color"]'
          ? { setAttribute: (k, v) => metaAttrs.set(k, String(v)), getAttribute: (k) => metaAttrs.get(k) }
          : null,
      querySelectorAll: (sel) => (sel === '.theme-toggle-btn' ? [fakeButton] : []),
      addEventListener: (ev, fn) => {
        docListeners[ev] = fn;
      },
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    window: {
      name: '',
      addEventListener: (ev, fn) => {
        winListeners[ev] = fn;
      },
    },
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.localStorage = sandbox.localStorage;

  vm.runInNewContext(code, sandbox);

  assert.equal(sandbox.window.__miniGameTheme.getTheme(), 'dark');
  assert.equal(rootAttrs.has('data-theme'), false);
  assert.equal(btnAttrs.get('data-theme-state'), 'dark');

  // Simulate button click -> light
  docListeners.click({
    target: fakeButton,
    preventDefault: () => {},
  });

  assert.equal(rootAttrs.get('data-theme'), 'light');
  assert.equal(metaAttrs.get('content'), '#eef2f7');
  assert.equal(btnAttrs.get('data-theme-state'), 'light');
  assert.equal(storageMap.get('mini_game_theme'), 'light');
  assert.equal(storageMap.get('game_guide_theme'), 'light');

  // Toggle back -> dark
  sandbox.window.__miniGameTheme.toggleTheme();
  assert.equal(rootAttrs.has('data-theme'), false);
  assert.equal(metaAttrs.get('content'), '#0b1017');
  assert.equal(storageMap.get('mini_game_theme'), 'dark');
  assert.equal(storageMap.get('game_guide_theme'), 'dark');
});

test('launcher.js resolves local vs live URLs safely and detects local origins', () => {
  const code = fs.readFileSync(path.join(ROOT_DIR, 'launcher.js'), 'utf8');
  const sandbox = { window: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  const launcher = sandbox.window.__miniGameLauncher;

  assert.equal(launcher.isLocalOrigin({ protocol: 'http:', hostname: 'localhost' }), true);
  assert.equal(launcher.isLocalOrigin({ protocol: 'http:', hostname: '127.0.0.1' }), true);
  assert.equal(launcher.isLocalOrigin({ protocol: 'https:', hostname: '[::1]' }), true);
  assert.equal(launcher.isLocalOrigin({ protocol: 'file:', hostname: '' }), false);
  assert.equal(launcher.isLocalOrigin({ protocol: 'https:', hostname: 'christoctavianus-0000.github.io' }), false);

  assert.equal(
    launcher.resolveCardHref({
      mode: 'local',
      liveHref: 'https://example.com/live',
      localHref: 'Game/dist/index.html',
      localAvailable: true,
    }),
    'Game/dist/index.html'
  );

  // Unreachable local build must fall back to live URL
  assert.equal(
    launcher.resolveCardHref({
      mode: 'local',
      liveHref: 'https://example.com/live',
      localHref: 'Game/dist/index.html',
      localAvailable: false,
    }),
    'https://example.com/live'
  );

  assert.equal(
    launcher.resolveCardHref({
      mode: 'live',
      liveHref: 'https://example.com/live',
      localHref: 'Game/dist/index.html',
      localAvailable: true,
    }),
    'https://example.com/live'
  );
});

test('serve.mjs serves hub assets, local game dist builds, and blocks path traversal', async () => {
  const server = createArcadeServer(ROOT_DIR);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const checks = [
      { path: '/', contentType: /text\/html/ },
      { path: '/themeToggle.js', contentType: /application\/javascript/ },
      { path: '/launcher.js', contentType: /application\/javascript/ },
      { path: '/arcadeAuth.js', contentType: /application\/javascript/ },
      { path: '/assets/icons/arcade-seal.svg', contentType: /image\/svg\+xml/ },
      { path: '/assets/icons/digivice.svg', contentType: /image\/svg\+xml/ },
      { path: '/assets/icons/bnd-crest.svg', contentType: /image\/svg\+xml/ },
      { path: '/assets/icons/triple-triad.svg', contentType: /image\/svg\+xml/ },
    ];

    for (const item of checks) {
      const res = await fetch(`${baseUrl}${item.path}`);
      assert.equal(res.status, 200, `Expected 200 for ${item.path}`);
      assert.match(res.headers.get('content-type') || '', item.contentType);
      await res.arrayBuffer();
    }

    const gameBuilds = [
      '/Digimon%20Card%20Battle/dist/index.html',
      '/Bravely%20Default%20II%20-%20BnD%20Card%20Game/dist/index.html',
      '/Final%20Fantasy%20VIII%20-%20Triple%20Triad/dist/index.html',
    ];

    for (const buildPath of gameBuilds) {
      const localFilePath = path.join(ROOT_DIR, decodeURIComponent(buildPath.slice(1)));
      if (!fs.existsSync(localFilePath)) continue;
      const res = await fetch(`${baseUrl}${buildPath}`, { method: 'HEAD' });
      assert.equal(res.status, 200, `Expected HEAD 200 for ${buildPath}`);
      assert.match(res.headers.get('content-type') || '', /text\/html/);
    }

    // Raw HTTP traversal check (fetch/URL normalizes '..', so test raw socket/http request)
    const http = await import('node:http');
    const traversalStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port: address.port, path: '/../package.json', method: 'GET' },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        }
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(traversalStatus, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('arcadeAuth.js resolves API URLs, extracts OAuth codes, and formats summaries safely', () => {
  const code = fs.readFileSync(path.join(ROOT_DIR, 'arcadeAuth.js'), 'utf8');
  const sandbox = { window: {}, URL, URLSearchParams };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  const auth = sandbox.window.__miniGameAuth;

  assert.equal(
    auth.resolveApiBaseUrl({
      location: { protocol: 'http:', hostname: '127.0.0.1' },
      metaUrl: '',
      overrideUrl: '',
    }),
    'http://127.0.0.1:3001'
  );

  assert.equal(
    auth.resolveApiBaseUrl({
      location: { protocol: 'https:', hostname: 'christoctavianus-0000.github.io' },
      metaUrl: 'https://mini-game-api.vercel.app/',
      overrideUrl: '',
    }),
    'https://mini-game-api.vercel.app'
  );

  assert.equal(
    auth.resolveApiBaseUrl({
      location: { protocol: 'https:', hostname: 'christoctavianus-0000.github.io' },
      metaUrl: '',
      overrideUrl: 'https://custom.example.com/',
    }),
    'https://custom.example.com'
  );

  assert.equal(auth.extractOAuthCode('?foo=1&arcade_code=abc_123'), 'abc_123');
  assert.equal(auth.extractOAuthCode('?foo=1'), null);

  assert.equal(
    auth.formatGameSummary('bnd', { rank: 'A', cardsCollected: 42, points: 180 }),
    'Rank A • 42/105 Cards • 180 Pt'
  );
  assert.equal(
    auth.formatGameSummary('digimon', { opponentsDefeated: 12, totalWins: 18 }),
    '12/138 Defeated • 18 Wins'
  );
  assert.equal(
    auth.formatGameSummary('ff8-tt', { cardsCollected: 55, defeatedNpcs: 9 }),
    '55/110 Cards • 9 NPCs'
  );
});
