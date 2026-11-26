/**
 * Theme Toggle — persisted across storage tiers and synchronized with Game Guide.
 * Supports execution in <head> or at bottom of <body>.
 */
(function () {
  'use strict';

  if (window.__miniGameThemeToggleLoaded) return;
  window.__miniGameThemeToggleLoaded = true;

  var SHARED_KEY = 'mini_game_theme';
  var SISTER_KEY = 'game_guide_theme';
  var VALID = { dark: 1, light: 1 };

  function readCookie(key) {
    try {
      var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + key + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) {
      return null;
    }
  }

  function writeCookie(key, val) {
    try {
      document.cookie = key + '=' + encodeURIComponent(val) + ';path=/;max-age=31536000;SameSite=Lax';
    } catch (e) {}
  }

  function readWindowName() {
    try {
      var wn = window.name;
      return wn && VALID[wn] ? wn : null;
    } catch (e) {
      return null;
    }
  }

  function writeWindowName(val) {
    try {
      window.name = val;
    } catch (e) {}
  }

  function getTheme() {
    var t = null;
    try {
      t = localStorage.getItem(SHARED_KEY);
      if (t && VALID[t]) return t;
      t = localStorage.getItem(SISTER_KEY);
      if (t && VALID[t]) return t;
    } catch (e) {}

    t = readCookie(SHARED_KEY) || readCookie(SISTER_KEY);
    if (t && VALID[t]) return t;

    t = readWindowName();
    if (t && VALID[t]) return t;

    return 'dark';
  }

  function saveTheme(val) {
    try {
      localStorage.setItem(SHARED_KEY, val);
      localStorage.setItem(SISTER_KEY, val);
    } catch (e) {}
    writeCookie(SHARED_KEY, val);
    writeCookie(SISTER_KEY, val);
    writeWindowName(val);
  }

  function updateButtons(theme) {
    var isLight = theme === 'light';
    var btns = document.querySelectorAll('.theme-toggle-btn');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      btn.setAttribute('data-theme-state', isLight ? 'light' : 'dark');
      btn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
      btn.setAttribute('title', isLight ? 'Switch to dark theme' : 'Switch to light theme');
    }
  }

  function applyTheme(theme) {
    var normalized = theme === 'light' ? 'light' : 'dark';
    if (normalized === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      var meta = document.querySelector && document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', normalized === 'light' ? '#eef2f7' : '#0b1017');
      }
    } catch (e) {}
    updateButtons(normalized);
  }

  function toggleTheme() {
    var isCurrentLight = document.documentElement.getAttribute('data-theme') === 'light';
    var next = isCurrentLight ? 'dark' : 'light';
    saveTheme(next);
    applyTheme(next);
    return next;
  }

  window.__miniGameTheme = {
    getTheme: getTheme,
    applyTheme: applyTheme,
    toggleTheme: toggleTheme
  };

  // Apply immediately before body paint
  applyTheme(getTheme());

  // Delegate clicks so toggle works before DOMContentLoaded completes
  document.addEventListener('click', function (e) {
    var target = e.target;
    var btn = target && target.closest ? target.closest('.theme-toggle-btn') : null;
    if (!btn) return;
    e.preventDefault();
    toggleTheme();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      updateButtons(getTheme());
    });
  } else {
    updateButtons(getTheme());
  }

  window.addEventListener('pageshow', function () {
    applyTheme(getTheme());
  });

  window.addEventListener('storage', function (e) {
    if ((e.key === SHARED_KEY || e.key === SISTER_KEY) && e.newValue && VALID[e.newValue]) {
      applyTheme(e.newValue);
    }
  });
})();
