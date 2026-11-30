/**
 * Unified Account & Cloud Save Sync client for Mini Game Arcade Hub.
 * Shares Bearer session token (`mini_game_auth_token_v1`) across all games
 * hosted on the same origin (`christoctavianus-0000.github.io` or localhost).
 */
(function (root) {
  'use strict';

  var TOKEN_KEY = 'mini_game_auth_token_v1';
  var USER_KEY = 'mini_game_auth_user_v1';
  var API_OVERRIDE_KEY = 'mini_game_api_url_override';

  function isLocalOrigin(loc) {
    if (!loc) return false;
    var protocol = String(loc.protocol || '').toLowerCase();
    var hostname = String(loc.hostname || '').toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  }

  function normalizeBaseUrl(raw) {
    var trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    try {
      var parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch (e) {
      return '';
    }
  }

  function resolveApiBaseUrl(options) {
    var opts = options || {};
    var overrideUrl = normalizeBaseUrl(opts.overrideUrl);
    if (overrideUrl) return overrideUrl;

    var metaUrl = normalizeBaseUrl(opts.metaUrl);
    if (metaUrl) return metaUrl;

    if (isLocalOrigin(opts.location)) {
      return 'http://127.0.0.1:3001';
    }
    return '';
  }

  function extractOAuthCode(search) {
    if (!search || typeof URLSearchParams === 'undefined') return null;
    try {
      var params = new URLSearchParams(search);
      var code = params.get('arcade_code');
      return code ? code.trim() : null;
    } catch (e) {
      return null;
    }
  }

  function formatGameSummary(gameSlug, summary) {
    if (!summary || typeof summary !== 'object') return 'Cloud Synced';
    if (gameSlug === 'bnd') {
      var rank = summary.rank || 'C';
      var cards = typeof summary.cardsCollected === 'number' ? summary.cardsCollected : 0;
      var pts = typeof summary.points === 'number' ? summary.points : 0;
      return 'Rank ' + rank + ' • ' + cards + '/105 Cards • ' + pts + ' Pt';
    }
    if (gameSlug === 'digimon') {
      var wins = typeof summary.totalWins === 'number' ? summary.totalWins : 0;
      var defeated = typeof summary.opponentsDefeated === 'number' ? summary.opponentsDefeated : 0;
      return defeated + '/138 Defeated • ' + wins + ' Wins';
    }
    if (gameSlug === 'ff8-tt') {
      var ttCards = typeof summary.cardsCollected === 'number' ? summary.cardsCollected : 0;
      var npcs = typeof summary.defeatedNpcs === 'number' ? summary.defeatedNpcs : 0;
      return ttCards + '/110 Cards • ' + npcs + ' NPCs';
    }
    return 'Cloud Synced';
  }

  function readStorage(key) {
    try {
      return root.localStorage ? root.localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      if (!root.localStorage) return;
      if (value === null || value === undefined || value === '') {
        root.localStorage.removeItem(key);
      } else {
        root.localStorage.setItem(key, String(value));
      }
    } catch (e) {
      // Ignore storage quota / privacy mode errors
    }
  }

  function readCachedUser() {
    var raw = readStorage(USER_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed.email === 'string' ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function initArcadeAuth() {
    var doc = root.document;
    if (!doc || typeof doc.querySelector !== 'function') return;

    var accountBtn = doc.querySelector('.arcade-account-btn');
    var modalBackdrop = doc.querySelector('.arcade-auth-backdrop');
    if (!accountBtn || !modalBackdrop) return;

    var closeBtn = modalBackdrop.querySelector('[data-auth-close]');
    var formEl = modalBackdrop.querySelector('[data-auth-form]');
    var modeTabs = modalBackdrop.querySelectorAll('[data-auth-mode]');
    var nameField = modalBackdrop.querySelector('[data-auth-name-field]');
    var nameInput = modalBackdrop.querySelector('[data-auth-name]');
    var emailInput = modalBackdrop.querySelector('[data-auth-email]');
    var passInput = modalBackdrop.querySelector('[data-auth-password]');
    var submitBtn = modalBackdrop.querySelector('[data-auth-submit]');
    var errorEl = modalBackdrop.querySelector('[data-auth-error]');
    var signedOutView = modalBackdrop.querySelector('[data-auth-signed-out]');
    var signedInView = modalBackdrop.querySelector('[data-auth-signed-in]');
    var profileNameEl = modalBackdrop.querySelector('[data-auth-profile-name]');
    var profileEmailEl = modalBackdrop.querySelector('[data-auth-profile-email]');
    var savesSummaryEl = modalBackdrop.querySelector('[data-auth-saves-list]');
    var signOutBtn = modalBackdrop.querySelector('[data-auth-signout]');
    var refreshBtn = modalBackdrop.querySelector('[data-auth-refresh]');
    var oauthRow = modalBackdrop.querySelector('[data-auth-oauth-row]');
    var githubBtn = modalBackdrop.querySelector('[data-auth-provider="github"]');
    var googleBtn = modalBackdrop.querySelector('[data-auth-provider="google"]');
    var apiUrlInput = modalBackdrop.querySelector('[data-auth-api-url]');
    var apiUrlSaveBtn = modalBackdrop.querySelector('[data-auth-api-save]');
    var apiStatusEl = modalBackdrop.querySelector('[data-auth-api-status]');

    var authMode = 'signin';
    var currentUser = readCachedUser();
    var currentToken = readStorage(TOKEN_KEY);

    function getApiBaseUrl() {
      var meta = doc.querySelector('meta[name="mini-game-api-url"]');
      return resolveApiBaseUrl({
        location: root.location,
        metaUrl: meta ? meta.getAttribute('content') : '',
        overrideUrl: readStorage(API_OVERRIDE_KEY),
      });
    }

    function setError(msg) {
      if (!errorEl) return;
      if (!msg) {
        errorEl.textContent = '';
        errorEl.hidden = true;
      } else {
        errorEl.textContent = msg;
        errorEl.hidden = false;
      }
    }

    function setAuthMode(nextMode) {
      authMode = nextMode === 'signup' ? 'signup' : 'signin';
      for (var i = 0; i < modeTabs.length; i++) {
        var tab = modeTabs[i];
        var active = tab.getAttribute('data-auth-mode') === authMode;
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.classList.toggle('is-active', active);
      }
      if (nameField) nameField.hidden = authMode !== 'signup';
      if (submitBtn) submitBtn.textContent = authMode === 'signup' ? 'Create Arcade Account' : 'Sign In';
      setError('');
    }

    function updateHeaderAndCards(saves) {
      var labelEl = accountBtn.querySelector('.arcade-account-label');
      var dotEl = accountBtn.querySelector('.arcade-account-dot');
      if (currentUser && currentToken) {
        if (labelEl) labelEl.textContent = currentUser.name || currentUser.email;
        if (dotEl) dotEl.setAttribute('data-state', 'online');
        accountBtn.setAttribute('aria-label', 'Arcade Account (' + (currentUser.name || currentUser.email) + ')');
      } else {
        if (labelEl) labelEl.textContent = 'Sign In';
        if (dotEl) dotEl.setAttribute('data-state', 'offline');
        accountBtn.setAttribute('aria-label', 'Sign in for Cloud Saves');
      }

      var pills = doc.querySelectorAll('.collection-sync-pill[data-game-slug]');
      var bySlug = {};
      if (Array.isArray(saves)) {
        for (var i = 0; i < saves.length; i++) {
          if (saves[i] && saves[i].gameSlug) {
            bySlug[saves[i].gameSlug] = saves[i];
          }
        }
      }

      for (var j = 0; j < pills.length; j++) {
        var pill = pills[j];
        var slug = pill.getAttribute('data-game-slug');
        if (!currentUser || !currentToken) {
          pill.hidden = true;
          pill.textContent = '';
          continue;
        }
        var save = bySlug[slug];
        pill.hidden = false;
        if (save) {
          pill.textContent = 'Cloud: ' + formatGameSummary(slug, save.summary);
          pill.setAttribute('data-synced', 'true');
        } else {
          pill.textContent = 'Cloud Ready • No Save Yet';
          pill.setAttribute('data-synced', 'false');
        }
      }

      if (signedOutView && signedInView) {
        var loggedIn = Boolean(currentUser && currentToken);
        signedOutView.hidden = loggedIn;
        signedInView.hidden = !loggedIn;
      }
      if (currentUser && profileNameEl && profileEmailEl) {
        profileNameEl.textContent = currentUser.name || 'Arcade Player';
        profileEmailEl.textContent = currentUser.email || '';
      }
      if (savesSummaryEl && Array.isArray(saves)) {
        if (saves.length === 0) {
          savesSummaryEl.textContent = 'No cloud saves uploaded yet. Launch any game while signed in to sync.';
        } else {
          savesSummaryEl.innerHTML = '';
          var names = { bnd: "Bravely Default II — B'n'D", digimon: 'Digimon Card Battle', 'ff8-tt': 'FF8 — Triple Triad' };
          for (var k = 0; k < saves.length; k++) {
            var item = doc.createElement('div');
            item.className = 'auth-save-row';
            var title = doc.createElement('strong');
            title.textContent = names[saves[k].gameSlug] || saves[k].gameSlug;
            var meta = doc.createElement('span');
            meta.textContent = formatGameSummary(saves[k].gameSlug, saves[k].summary) + ' (rev ' + saves[k].revision + ')';
            item.appendChild(title);
            item.appendChild(meta);
            savesSummaryEl.appendChild(item);
          }
        }
      }
    }

    function openModal() {
      if (apiUrlInput) apiUrlInput.value = getApiBaseUrl();
      setError('');
      modalBackdrop.hidden = false;
      refreshProvidersAndSession();
    }

    function closeModal() {
      modalBackdrop.hidden = true;
    }

    function fetchWithAuth(url, options) {
      var opts = options || {};
      var headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      if (currentToken) {
        headers.Authorization = 'Bearer ' + currentToken;
      }
      return root.fetch(url, Object.assign({}, opts, { headers: headers }));
    }

    function refreshProvidersAndSession() {
      var baseUrl = getApiBaseUrl();
      if (!baseUrl) {
        if (apiStatusEl) apiStatusEl.textContent = 'API URL not configured yet (playing offline locally).';
        if (oauthRow) oauthRow.hidden = true;
        updateHeaderAndCards([]);
        return Promise.resolve();
      }

      if (apiStatusEl) apiStatusEl.textContent = 'Connected API: ' + baseUrl;

      var providersPromise = root
        .fetch(baseUrl + '/api/auth/providers')
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (p) {
          if (!oauthRow || !p) return;
          if (githubBtn) githubBtn.hidden = !p.github;
          if (googleBtn) googleBtn.hidden = !p.google;
          oauthRow.hidden = !(p.github || p.google);
        })
        .catch(function () {
          if (oauthRow) oauthRow.hidden = true;
        });

      var sessionPromise = currentToken
        ? fetchWithAuth(baseUrl + '/api/saves', { method: 'GET' })
            .then(function (res) {
              if (res.status === 401) {
                currentToken = null;
                currentUser = null;
                writeStorage(TOKEN_KEY, null);
                writeStorage(USER_KEY, null);
                updateHeaderAndCards([]);
                return;
              }
              if (!res.ok) return;
              return res.json().then(function (data) {
                if (data && data.user) {
                  currentUser = data.user;
                  writeStorage(USER_KEY, JSON.stringify(currentUser));
                }
                updateHeaderAndCards((data && data.saves) || []);
              });
            })
            .catch(function () {
              if (apiStatusEl) apiStatusEl.textContent = 'Cloud server offline — local saves still active.';
              updateHeaderAndCards([]);
            })
        : Promise.resolve(updateHeaderAndCards([]));

      return Promise.all([providersPromise, sessionPromise]);
    }

    function handleOAuthCallbackIfPresent() {
      var code = extractOAuthCode(root.location && root.location.search);
      var baseUrl = getApiBaseUrl();
      if (!code || !baseUrl || typeof root.fetch !== 'function') {
        return refreshProvidersAndSession();
      }

      if (root.history && typeof root.history.replaceState === 'function') {
        var cleanUrl = new URL(root.location.href);
        cleanUrl.searchParams.delete('arcade_code');
        cleanUrl.searchParams.delete('arcade_auth_error');
        root.history.replaceState({}, '', cleanUrl.toString());
      }

      return root
        .fetch(baseUrl + '/api/oauth/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: code }),
        })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          if (data && data.token && data.user) {
            currentToken = data.token;
            currentUser = data.user;
            writeStorage(TOKEN_KEY, currentToken);
            writeStorage(USER_KEY, JSON.stringify(currentUser));
          }
          return refreshProvidersAndSession();
        })
        .catch(function () {
          return refreshProvidersAndSession();
        });
    }

    accountBtn.addEventListener('click', openModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    modalBackdrop.addEventListener('click', function (e) {
      if (e.target === modalBackdrop) closeModal();
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modalBackdrop.hidden) closeModal();
    });

    for (var i = 0; i < modeTabs.length; i++) {
      modeTabs[i].addEventListener('click', function () {
        setAuthMode(this.getAttribute('data-auth-mode'));
      });
    }

    if (formEl) {
      formEl.addEventListener('submit', function (e) {
        e.preventDefault();
        var baseUrl = getApiBaseUrl();
        if (!baseUrl) {
          setError('Configure a Cloud Server URL below first.');
          return;
        }
        var email = emailInput ? emailInput.value.trim() : '';
        var password = passInput ? passInput.value : '';
        var name = nameInput ? nameInput.value.trim() : '';
        if (!email || !password) {
          setError('Email and password are required.');
          return;
        }

        if (submitBtn) submitBtn.disabled = true;
        setError('');

        var endpoint = authMode === 'signup' ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email';
        var body = authMode === 'signup'
          ? { name: name || email.split('@')[0], email: email, password: password }
          : { email: email, password: password };

        root
          .fetch(baseUrl + endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
          .then(function (res) {
            var headerToken = res.headers.get('set-auth-token');
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok) {
                throw new Error((data && (data.message || data.error)) || 'Authentication failed.');
              }
              var token = headerToken || (data && data.token);
              if (!token || !data || !data.user) {
                throw new Error('Server did not return a bearer session token.');
              }
              currentToken = token;
              currentUser = data.user;
              writeStorage(TOKEN_KEY, currentToken);
              writeStorage(USER_KEY, JSON.stringify(currentUser));
              return refreshProvidersAndSession();
            });
          })
          .catch(function (err) {
            setError(err && err.message ? err.message : 'Unable to reach cloud server.');
          })
          .finally(function () {
            if (submitBtn) submitBtn.disabled = false;
          });
      });
    }

    function launchOAuth(provider) {
      var baseUrl = getApiBaseUrl();
      if (!baseUrl) {
        setError('Configure a Cloud Server URL first.');
        return;
      }
      var redirect = root.location.href.split('#')[0];
      root.location.href =
        baseUrl +
        '/api/oauth/start?provider=' +
        encodeURIComponent(provider) +
        '&redirect=' +
        encodeURIComponent(redirect);
    }

    if (githubBtn) githubBtn.addEventListener('click', function () { launchOAuth('github'); });
    if (googleBtn) googleBtn.addEventListener('click', function () { launchOAuth('google'); });

    if (signOutBtn) {
      signOutBtn.addEventListener('click', function () {
        var baseUrl = getApiBaseUrl();
        var tokenToRevoke = currentToken;
        currentToken = null;
        currentUser = null;
        writeStorage(TOKEN_KEY, null);
        writeStorage(USER_KEY, null);
        updateHeaderAndCards([]);
        if (baseUrl && tokenToRevoke && typeof root.fetch === 'function') {
          root.fetch(baseUrl + '/api/auth/sign-out', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + tokenToRevoke },
          }).catch(function () {});
        }
      });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        refreshProvidersAndSession();
      });
    }

    if (apiUrlSaveBtn && apiUrlInput) {
      apiUrlSaveBtn.addEventListener('click', function () {
        var cleaned = normalizeBaseUrl(apiUrlInput.value);
        writeStorage(API_OVERRIDE_KEY, cleaned || null);
        apiUrlInput.value = getApiBaseUrl();
        refreshProvidersAndSession();
      });
    }

    setAuthMode('signin');
    updateHeaderAndCards([]);
    handleOAuthCallbackIfPresent();
  }

  root.__miniGameAuth = {
    TOKEN_KEY: TOKEN_KEY,
    USER_KEY: USER_KEY,
    API_OVERRIDE_KEY: API_OVERRIDE_KEY,
    isLocalOrigin: isLocalOrigin,
    normalizeBaseUrl: normalizeBaseUrl,
    resolveApiBaseUrl: resolveApiBaseUrl,
    extractOAuthCode: extractOAuthCode,
    formatGameSummary: formatGameSummary,
  };

  if (root.document && typeof root.document.addEventListener === 'function') {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', initArcadeAuth);
    } else {
      initArcadeAuth();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
