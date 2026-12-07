'use strict';
/**
 * i18n.js — Bilingual (Bahasa Malaysia / English) runtime for the PTIS app.
 */
(function (root) {
  var LANG_KEY = 'ptis.lang.v1';

  function readSavedLang() {
    try {
      var v = localStorage.getItem(LANG_KEY);
      return (v === 'en' || v === 'ms') ? v : '';
    } catch (e) {
      return '';
    }
  }

  function saveLang(lang) {
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
  }

  var I18N = {
    lang: readSavedLang() || 'ms',
    dict: { ms: {}, en: {} },
    _loaded: false,

    detectFromHash: function () {
      var h = (typeof location !== 'undefined' && location.hash) || '';
      var m = h.match(/^#\/(ms|en)(?:\/|$)/i);
      if (m) return m[1].toLowerCase();
      return readSavedLang() || this.lang || 'ms';
    },

    load: function () {
      if (this._loaded) return Promise.resolve(this);
      var self = this;
      return fetch('assets/js/i18n.json?v=2.5.12')
        .then(function (r) {
          if (!r.ok) throw new Error('Failed to load i18n.json: ' + r.status);
          return r.json();
        })
        .then(function (data) {
          self.dict = { ms: data.ms || {}, en: data.en || {} };
          self._loaded = true;
          return self;
        })
        .catch(function (err) {
          console.warn('[i18n] load failed, using empty dictionary:', err);
          self._loaded = true;
          return self;
        });
    },

    t: function (key, fallback) {
      if (!key) return fallback || '';
      var d = this.dict;
      var val = (d[this.lang] && d[this.lang][key]) || (d['ms'] && d['ms'][key]);
      if (val !== undefined && val !== null && val !== '') return val;
      var other = this.lang === 'ms' ? 'en' : 'ms';
      if (d[other] && d[other][key] !== undefined && d[other][key] !== null && d[other][key] !== '') return d[other][key];
      return fallback !== undefined ? fallback : key;
    },

    tx: function (value, fallback) {
      if (value === undefined || value === null) return fallback || '';
      var s = String(value);
      if (s.indexOf('.') >= 0 || s.indexOf('[') >= 0 || /^[a-z][a-z0-9._]*$/i.test(s)) {
        return this.t(s, fallback || s);
      }
      return s;
    },

    setLang: function (lang) {
      if (lang === 'ms' || lang === 'en') {
        this.lang = lang;
        saveLang(lang);
        if (typeof document !== 'undefined' && document.documentElement) {
          document.documentElement.lang = lang;
        }
      }
    },

    href: function (path) {
      var cleaned = String(path || '').replace(/^#\/?/, '').replace(/^(ms|en)(?:\/|$)/i, '').replace(/^\/+/, '');
      var prefix = this.lang === 'en' ? '#/en/' : '#/';
      return prefix + cleaned;
    },

    switchLang: function (lang, currentPath) {
      this.setLang(lang);
      var path = currentPath || this.currentPath();
      var cleaned = path.replace(/^\/(ms|en)(?:\/|$)/i, '/').replace(/^\/+/, '');
      var prefix = (lang === 'en' ? '/en/' : '/ms/');
      if (typeof location !== 'undefined') {
        location.hash = prefix + cleaned;
      }
    },

    currentPath: function () {
      var h = (typeof location !== 'undefined' && location.hash) || '';
      var p = h.replace(/^#\/?/, '');
      p = p.replace(/^(ms|en)(?:\/|$)/i, '');
      return '/' + p.replace(/^\/+/, '');
    }
  };

  if (root) root.I18N = I18N;
  if (typeof window !== 'undefined' && !window.I18N) window.I18N = I18N;
  if (typeof self !== 'undefined' && !self.I18N) self.I18N = I18N;
}(typeof module !== 'undefined' ? module.exports : null));
