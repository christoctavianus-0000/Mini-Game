/**
 * Smart Local/Live Launcher for Mini Game Arcade Hub.
 * - Defaults every card's static href to its live GitHub Pages URL (works over file:// and GitHub Pages).
 * - When served over http(s)://localhost|127.0.0.1|[::1], probes local dist/index.html builds
 *   and reveals a Local | Live switcher in .section-header.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'mini_game_launch_mode';
  var LOCAL_HOSTNAMES = {
    localhost: true,
    '127.0.0.1': true,
    '::1': true,
    '[::1]': true
  };

  function isLocalOrigin(loc) {
    if (!loc) return false;
    var protocol = String(loc.protocol || '').toLowerCase();
    var hostname = String(loc.hostname || '').toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    return Boolean(LOCAL_HOSTNAMES[hostname]);
  }

  function resolveCardHref(options) {
    var mode = options && options.mode === 'live' ? 'live' : 'local';
    var liveHref = (options && options.liveHref) || '';
    var localHref = (options && options.localHref) || '';
    var localAvailable = Boolean(options && options.localAvailable);

    if (mode === 'local' && localAvailable && localHref) {
      return localHref;
    }
    return liveHref || localHref;
  }

  function applyLaunchMode(cards, mode, availabilityMap, switcherEl, statusEl) {
    var normalizedMode = mode === 'live' ? 'live' : 'local';

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var liveHref = card.getAttribute('data-live-href') || card.getAttribute('href') || '';
      var localHref = card.getAttribute('data-local-href') || '';
      var localAvailable = Boolean(availabilityMap && availabilityMap[localHref]);
      var nextHref = resolveCardHref({
        mode: normalizedMode,
        liveHref: liveHref,
        localHref: localHref,
        localAvailable: localAvailable
      });

      if (nextHref) {
        card.setAttribute('href', nextHref);
      }

      var actionEl = card.querySelector ? card.querySelector('.collection-action') : null;
      if (actionEl) {
        var baseLabel = actionEl.getAttribute('data-base-label') || actionEl.textContent || '';
        if (!actionEl.getAttribute('data-base-label')) {
          actionEl.setAttribute('data-base-label', baseLabel);
        }
        if (normalizedMode === 'local' && localAvailable) {
          actionEl.setAttribute('data-launch-source', 'local');
        } else {
          actionEl.setAttribute('data-launch-source', 'live');
        }
      }
    }

    if (switcherEl) {
      var buttons = switcherEl.querySelectorAll('[data-source-mode]');
      for (var j = 0; j < buttons.length; j++) {
        var btn = buttons[j];
        var btnMode = btn.getAttribute('data-source-mode');
        btn.setAttribute('aria-pressed', btnMode === normalizedMode ? 'true' : 'false');
      }
    }

    if (statusEl) {
      var baseStatus = statusEl.getAttribute('data-base-status') || statusEl.textContent || '';
      if (!statusEl.getAttribute('data-base-status')) {
        statusEl.setAttribute('data-base-status', baseStatus);
      }
      statusEl.textContent = normalizedMode === 'local'
        ? 'Local Builds Active • Switchable to Live'
        : 'Live GitHub Pages • Local Builds Ready';
    }

    return normalizedMode;
  }

  function readSavedMode() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'live' ? 'live' : 'local';
    } catch (e) {
      return 'local';
    }
  }

  function writeSavedMode(mode) {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (e) {}
  }

  function probeLocalBuilds(cards) {
    var checks = [];
    var availability = {};

    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        var localHref = card.getAttribute('data-local-href');
        if (!localHref) return;
        checks.push(
          fetch(localHref, { method: 'HEAD', cache: 'no-store' })
            .then(function (res) {
              availability[localHref] = Boolean(res && res.ok);
            })
            .catch(function () {
              availability[localHref] = false;
            })
        );
      })(cards[i]);
    }

    return Promise.all(checks).then(function () {
      var anyAvailable = false;
      for (var k in availability) {
        if (Object.prototype.hasOwnProperty.call(availability, k) && availability[k]) {
          anyAvailable = true;
          break;
        }
      }
      return { anyAvailable: anyAvailable, availability: availability };
    });
  }

  function initLauncher() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (!isLocalOrigin(window.location) || typeof fetch !== 'function') return;

    var cards = document.querySelectorAll('.collection[data-local-href]');
    if (!cards.length) return;

    var switcherEl = document.querySelector('.source-switcher');
    var statusEl = document.querySelector('.masthead-status-text');

    probeLocalBuilds(cards).then(function (result) {
      if (!result.anyAvailable) return;

      var mode = readSavedMode();
      applyLaunchMode(cards, mode, result.availability, switcherEl, statusEl);

      if (switcherEl) {
        switcherEl.hidden = false;
        switcherEl.addEventListener('click', function (e) {
          var target = e.target;
          var btn = target && target.closest ? target.closest('[data-source-mode]') : null;
          if (!btn) return;
          var nextMode = btn.getAttribute('data-source-mode') === 'live' ? 'live' : 'local';
          writeSavedMode(nextMode);
          applyLaunchMode(cards, nextMode, result.availability, switcherEl, statusEl);
        });
      }
    });
  }

  var api = {
    isLocalOrigin: isLocalOrigin,
    resolveCardHref: resolveCardHref,
    applyLaunchMode: applyLaunchMode
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.__miniGameLauncher = api;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initLauncher);
    } else {
      initLauncher();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
