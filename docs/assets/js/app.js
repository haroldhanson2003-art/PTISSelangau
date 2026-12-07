/* ==========================================================================
   PTIS · Aplikasi utama
   ========================================================================== */
(function () {
  'use strict';

  // auth.js dimuatkan sebelum fail ini. Jika cache lama menyebabkan ia tiada,
  // guna pengganti kosong supaya aplikasi tetap boleh dibuka (tidak skrin putih).
  const AUTH = (typeof window !== 'undefined' && window.Auth) ? window.Auth : {
    required: function () { return false; },
    getSession: function () { return null; },
    requireSignIn: function () { },
    signOut: function () { }
  };

  const view = document.getElementById('view');
  const sidenav = document.getElementById('sidenav');
  const bottomnav = document.getElementById('bottomnav');
  const scrim = document.getElementById('scrim');
  const menuBtn = document.getElementById('menuBtn');

  const state = {
    all: null,
    route: { name: 'home' },
    search: {},
    filter: {},
    limit: {},
    loadToken: 0
  };

  const BOTTOM_KEYS = ['pergerakan', 'kunjungBantu', 'peralatan'];
  const DEFAULT_STATUS = {
    pergerakan: 'Dirancang',
    kunjungBantu: 'Draf',
    pasukan: 'Aktif'
  };

  let allPromise = null;
  let activeDetail = null;
  let installPrompt = null;
  const searchTimers = {};

  /* ------------------------------------------------------- peranan & akses */

  function canSeePersonal() {
    return Store && Store.canSeePersonal ? Store.canSeePersonal() : false;
  }

  // Tiada akses tulis melainkan Store mengesahkannya (peranan 'ahli' atau
  // 'admin' yang disahkan pelayan). Lalai = baca sahaja.
  function canWrite() {
    return Store && Store.canWrite ? Store.canWrite() : false;
  }

  function isAdmin() {
    return Boolean(Store && Store.role && Store.role() === 'admin');
  }

  function visibleFields(mod) {
    return mod.fields.filter(function (f) { return !f.personal || canSeePersonal(); });
  }

  function visibleCols(mod) {
    return mod.listCols.filter(function (key) {
      const f = mod.fields.find(function (x) { return x.key === key; });
      return !f || !f.personal || canSeePersonal();
    });
  }

  function roleLabel() {
    const role = Store && Store.role ? Store.role() : 'viewer';
    return role === 'admin' ? tr('role.admin', 'Pentadbir')
      : role === 'viewer' ? tr('role.viewer', 'Baca sahaja')
      : tr('role.member', 'Ahli');
  }

  /* ================================================================ boot */

  // ---------------------------------------------------------------------------
  // i18n integration (JDN / MYDS bilingual parity)
  //
  // schema.js holds i18n keys (e.g. 'mod.pergerakan.title'). After i18n.json is
  // loaded we translate MODULES in place so the existing render code picks up
  // the active-language strings. Option values are kept as the canonical MS
  // text (which is what the data stores) while their display uses the active
  // language, so selected-state and data round-trips stay consistent.
  // ---------------------------------------------------------------------------
  function translateOptionValue(key) {
    // Canonical MS text — matches the values stored in the data layer.
    if (typeof I18N !== 'undefined' && I18N.dict && I18N.dict.ms) {
      return I18N.dict.ms[key] !== undefined ? I18N.dict.ms[key] : key;
    }
    return key;
  }

  // Translate chrome text (nav labels, page titles, greetings). Chrome lives
  // outside schema.js and carries its Malay wording in the HTML, so the MS text
  // doubles as the fallback: if the dictionary is slow or missing, the UI keeps
  // showing Malay instead of raw keys.
  function tr(key, fallback) {
    if (typeof I18N !== 'undefined' && I18N.t) return I18N.t(key, fallback || key);
    return fallback || key;
  }

  // Locale for Intl date formatting so month names follow the active language.
  function locale() {
    return (typeof I18N !== 'undefined' && I18N.lang === 'en') ? 'en-MY' : 'ms-MY';
  }

  // Counter label with singular/plural support. English needs "1 unit" while
  // Malay never inflects, so the singular lives in a separate "<key>.one".
  var COUNT_FALLBACKS = {
    'count.units': { one: '{n} unit', many: '{n} unit' },
    'count.records': { one: '{n} rekod', many: '{n} rekod' },
    'count.schools': { one: '{n} sekolah', many: '{n} sekolah' }
  };
  function countLabel(key, n) {
    var one = Number(n) === 1;
    var fb = (COUNT_FALLBACKS[key] || { one: '{n}', many: '{n}' })[one ? 'one' : 'many'];
    return tr(one ? key + '.one' : key, fb).replace('{n}', String(n));
  }

  // Paparkan label pilihan dalam bahasa aktif sambil mengekalkan nilai kanun
  // (MS) untuk carian STATUS_TONE dan simpanan data.
  function optionDisplay(field, rawValue) {
    if (!field || !Array.isArray(field.options)) return rawValue;
    const found = field.options.find(function (o) {
      return o && typeof o === 'object' ? o.value === rawValue : o === rawValue;
    });
    return (found && typeof found === 'object') ? found.display : rawValue;
  }

  function translateModules() {
    if (typeof I18N === 'undefined' || !I18N.dict.ms) return;
    Object.keys(MODULES).forEach(function (key) {
      var mod = MODULES[key];
      // Preserve the original i18n keys on first translation so we can re-translate
      // to the active language on every switch (the translated text itself is not
      // a dictionary key).
      if (!mod._i18n) mod._i18n = {};
      if (!mod._i18n.title) mod._i18n.title = mod.title;
      if (!mod._i18n.short) mod._i18n.short = mod.short;
      if (mod.description && !mod._i18n.description) mod._i18n.description = mod.description;
      if (mod.navTitle && !mod._i18n.navTitle) mod._i18n.navTitle = mod.navTitle;
      if (mod.noun && !mod._i18n.noun) mod._i18n.noun = mod.noun;
      if (mod.note && !mod._i18n.note) mod._i18n.note = mod.note;
      mod.title = I18N.t(mod._i18n.title);
      mod.short = I18N.t(mod._i18n.short);
      if (mod.description) mod.description = I18N.t(mod._i18n.description);
      if (mod.navTitle) mod.navTitle = I18N.t(mod._i18n.navTitle);
      if (mod.noun) mod.noun = I18N.t(mod._i18n.noun);
      if (mod.note) mod.note = I18N.t(mod._i18n.note, '');
      (mod.fields || []).forEach(function (f) {
        if (!f._i18n) f._i18n = {};
        if (!f._i18n.label) f._i18n.label = f.label;
        if (f.placeholder && !f._i18n.placeholder) f._i18n.placeholder = f.placeholder;
        if (Array.isArray(f.options) && !f._i18n.options) f._i18n.options = f.options.slice();
        f.label = I18N.t(f._i18n.label);
        if (f.placeholder) f.placeholder = I18N.t(f._i18n.placeholder);
        if (Array.isArray(f.options)) {
          // Rebuild options as {value, display} so the active language is shown
          // while the stored value stays the canonical MS text.
          f.options = (f._i18n.options || f.options).map(function (o) {
            return { value: translateOptionValue(o), display: I18N.t(o) };
          });
        }
      });
    });
  }

  // Keep the active language in sync with the URL hash (language prefix).
  // Re-translates the module schema when the language changes.
  function syncLanguage() {
    if (typeof I18N === 'undefined') return;
    var lang = I18N.detectFromHash();
    I18N.setLang(lang);
    translateModules();
    updateLanguageSwitcherState();
  }

  // Wire the topbar language switcher.
  function updateLanguageSwitcherState() {
    if (typeof I18N === 'undefined' || !document.getElementById('langSwitcher')) return;
    var lang = I18N.lang || 'ms';
    document.querySelectorAll('#langSwitcher .lang-btn').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.dataset.lang === lang));
      btn.classList.toggle('is-active', btn.dataset.lang === lang);
    });
  }

  function bindLanguageSwitcher() {
    if (typeof I18N === 'undefined') return;
    document.querySelectorAll('#langSwitcher .lang-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        I18N.switchLang(btn.dataset.lang, I18N.currentPath());
        updateLanguageSwitcherState();
      });
    });
    updateLanguageSwitcherState();
  }

  function runInit() {
    document.getElementById('year').textContent = new Date().getFullYear();
    bindGlobal();
    bindLanguageSwitcher();
    updateModeUI();
    startApp();
    // Peranan dahulu (sesi diketahui), kemudian konfigurasi rasmi daripada
    // pelayan supaya e-mel rasmi betul pada setiap peranti.
    refreshRole().then(loadRemoteConfig);
  }

  function init() {
    if (AUTH.required() && Store.isRemote() && !AUTH.getSession()) {
      AUTH.requireSignIn();
      return;
    }
    var i18nPromise = (typeof I18N !== 'undefined' && I18N.load) ? I18N.load() : Promise.resolve();
    i18nPromise
      .then(function () {
        syncLanguage();
        runInit();
      })
      .catch(function (err) {
        console.warn('[i18n] init fallback (empty dictionary):', err);
        runInit();
      });
  }

  // Peranan ditentukan oleh pelayan. Cache setempat memberi paparan segera;
  // jika pelayan melaporkan peranan berbeza, paparan dilukis semula. Sebelum
  // pengesahan, Store.role() melaporkan 'viewer' (baca sahaja), jadi UI tulis
  // hanya muncul selepas pelayan mengesahkan peranan sebenar.
  function refreshRole() {
    if (!Store || !Store.refreshRole) return Promise.resolve();
    const before = Store.role ? Store.role() : 'viewer';
    return Store.refreshRole().then(function (role) {
      if (role !== before && started) {
        renderNav();
        if (state.all || state.route.name === 'settings' || state.route.name === 'guide') renderCurrent();
      }
      updateUserUI();
      return role;
    }).catch(function () {
      /* luar talian: kekal baca sahaja sehingga pelayan mengesahkan */
      return before;
    });
  }

  // Muatkan konfigurasi rasmi (config_get) selepas sesi/peranan diketahui.
  // Bukan kritikal: kegagalan hanya bermakna nilai cache/APP_CONFIG digunakan.
  function loadRemoteConfig() {
    if (!Store || !Store.loadRemoteConfig) return Promise.resolve();
    return Promise.resolve(Store.loadRemoteConfig()).then(function (cfg) {
      if (started && (state.route.name === 'settings' || state.route.name === 'guide')) {
        renderCurrent();
      }
      return cfg;
    }).catch(function (err) {
      console.warn('[config] config_get fallback:', err && err.message ? err.message : err);
      return null;
    });
  }

  let started = false;

  function startApp() {
    if (started) return;
    started = true;
    updateUserUI();
    renderNav();
    route();
    registerSW();
    window.addEventListener('hashchange', route);
    window.addEventListener('online', function () {
      updateModeUI();
      UI.toast(tr('status.online', 'Sambungan internet kembali. Tekan muat semula untuk menyegerak.'), 'info');
    });
    window.addEventListener('offline', function () {
      updateModeUI();
      UI.toast(tr('status.offlineToast', 'Anda sedang luar talian. Data cache akan dipaparkan.'), 'error');
    });
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      installPrompt = e;
    });
  }

  function updateUserUI() {
    const btn = document.getElementById('avatarBtn');
    if (!btn) return;
    const session = AUTH.getSession ? AUTH.getSession() : null;
    if (session && Store.isRemote()) {
      const init = AUTH.initials ? AUTH.initials(session.name, session.email) : 'PT';
      const who = session.name || session.email || 'PT';
      btn.textContent = init;
      btn.title = who + ' · ' + tr('nav.settings', 'Tetapan');
      btn.classList.add('is-signed-in');
      btn.setAttribute('aria-label', who + ' — ' + tr('ui.settingsAria', 'Tetapan dan maklumat sistem'));
    } else {
      btn.textContent = 'PT';
      btn.title = tr('ui.settingsAria', 'Tetapan dan maklumat sistem');
      btn.classList.remove('is-signed-in');
      btn.setAttribute('aria-label', 'PT — ' + tr('ui.settingsAria', 'Tetapan dan maklumat sistem'));
    }
  }

  function registerSW() {
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .catch(function () { /* tidak kritikal */ });
    }
  }

  /* ================================================================= nav */

  function navItem(key, href, iconName, label, extra) {
    return '<a class="nav-item" href="' + href + '" data-nav="' + key + '">' +
      UI.icon(iconName) + '<span>' + label + '</span>' +
      (extra || '') + '</a>';
  }

  function renderNav() {
    let side = navItem('home', '#/', 'home', tr('nav.home', 'Utama'));
    side += '<div class="nav-label">' + tr('nav.moduleGroup', 'Modul') + '</div>';
    MODULE_ORDER.forEach(function (key) {
      const mod = MODULES[key];
      side += navItem(key, '#/m/' + key, mod.icon, mod.navTitle,
        '<span class="nav-count" data-count-for="' + key + '">0</span>');
    });
    side += '<div class="nav-divider"></div>';
    side += navItem('guide', '#/panduan', 'book', tr('nav.guide', 'Panduan Laporan'));
    side += navItem('settings', '#/tetapan', 'settings', tr('nav.settings', 'Tetapan'));
    sidenav.innerHTML = side;

    let bottom = '<a class="bn-item" href="#/" data-nav="home">' + UI.icon('home') + '<span>' + tr('nav.home', 'Utama') + '</span></a>';
    BOTTOM_KEYS.forEach(function (key) {
      const mod = MODULES[key];
      bottom += '<a class="bn-item" href="#/m/' + key + '" data-nav="' + key + '">' +
        UI.icon(mod.icon) + '<span>' + escShort(mod.navTitle) + '</span></a>';
    });
    bottom += '<button class="bn-item" id="moreNavBtn" data-action="open-sidebar">' + UI.icon('grid') + '<span>' + tr('nav.more', 'Lagi') + '</span></button>';
    bottomnav.innerHTML = bottom;
    updateNavCounts();
  }

  function escShort(label) {
    return label.replace('Peralatan ICT', 'Peralatan').replace('Kunjung Bantu', 'Kunjung').replace('Maklumat Pasukan', 'Pasukan');
  }

  function updateNavActive(route) {
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      const nav = a.getAttribute('data-nav');
      let active = false;
      if (route.name === 'home') active = nav === 'home';
      else if (route.name === 'module') active = nav === route.key;
      else if (route.name === 'settings') active = nav === 'settings';
      else if (route.name === 'guide') active = nav === 'guide';
      a.classList.toggle('is-active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const more = document.getElementById('moreNavBtn');
    if (more) {
      const useMore = route.name === 'settings' || route.name === 'guide' || (route.name === 'module' && BOTTOM_KEYS.indexOf(route.key) < 0);
      more.classList.toggle('is-active', useMore);
    }
  }

  function updateNavCounts() {
    document.querySelectorAll('[data-count-for]').forEach(function (el) {
      const key = el.getAttribute('data-count-for');
      const rows = state.all && state.all[key] ? state.all[key] : [];
      el.textContent = key === 'scst'
        ? String(scstSchools().length)
        : key === 'peralatan' ? peralatanUnits(rows) : rows.length;
    });
  }

  function updateModeUI() {
    const remote = Store.isRemote();
    const offline = remote && Store.status.offline;
    const label = !remote ? tr('status.demo', 'Demo')
      : offline ? tr('status.offline', 'Luar Talian')
      : tr('status.live', 'Google Sheets');
    const pill = document.getElementById('modePill');
    const side = document.getElementById('modeLabelSide');
    const main = document.getElementById('modeLabel');
    if (main) main.textContent = label;
    if (side) side.textContent = label;
    if (pill) {
      pill.className = 'mode-pill ' + (!remote ? 'is-demo' : offline ? 'is-offline' : 'is-live');
      pill.title = !remote
        ? tr('status.demoTitle', 'Demo — Data contoh disimpan pada peranti ini.')
        : offline
          ? tr('status.offlineTitle', 'Luar Talian — Sambungan terputus. Data cache dipaparkan.')
          : tr('status.liveTitle', 'Google Sheets — Data disegerak dengan Google Sheets.');
    }
    const storageLabel = document.getElementById('dataStorageLabel');
    if (storageLabel) {
      storageLabel.textContent = !remote
        ? tr('status.storage.demo', 'Data demo disimpan pada peranti ini')
        : offline
          ? tr('status.storage.offline', 'Data cache dipaparkan · menunggu sambungan')
          : tr('status.storage.live', 'Data disegerakkan dengan Google Sheets');
    }
    updateSyncPill();
  }

  // Bertukar daripada data demo kepada data sebenar Google Sheets.
  function connectLive() {
    if (!Store.setMode) return;
    Store.setMode('live');
    if (APP_CONFIG.appsScriptUrl) Store.saveConfig({ url: APP_CONFIG.appsScriptUrl });
    location.replace('index.html');
  }

  function updateSyncPill() {
    const syncPill = document.getElementById('syncPill');
    const syncLabel = document.getElementById('syncLabel');
    if (!syncPill || !syncLabel) return;
    const remote = Store.isRemote();
    const lastSync = Store.status && Store.status.lastSync;
    let text = '—';
    let tone = 'demo';
    if (!remote) {
      text = tr('status.demo', 'Demo');
      tone = 'demo';
    } else if (Store.status && Store.status.offline) {
      text = tr('status.offlineLower', 'Luar talian');
      tone = 'offline';
    } else if (lastSync) {
      try {
        const d = new Date(lastSync);
        text = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
      } catch (e) {
        text = '—';
      }
      tone = 'live';
    } else {
      text = tr('status.notSynced', 'Belum sync');
      tone = 'live';
    }
    syncLabel.textContent = text;
    syncPill.className = 'sync-pill is-' + tone;
    if (remote && Store.status && Store.status.offline) {
      syncPill.title = tr('status.offlineLower', 'Luar talian') + ' — '
        + (Store.status.lastError || tr('status.connInterrupted', 'Sambungan terganggu.')) + ' '
        + tr('status.clickRetry', 'Klik untuk cuba semula.');
    } else {
      syncPill.title = lastSync
        ? text + ' — ' + tr('status.lastSyncLabel', 'Segerak terakhir') + ': ' + new Date(lastSync).toLocaleString(locale())
        : text + ' — ' + (remote ? tr('status.neverSynced', 'Belum disegerak') : tr('status.demoStored', 'Data contoh disimpan dalam pelayar'));
    }
  }

  /* ============================================================== router */

  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    // Strip a leading language segment (ms/en) so /ms/m/panduan and /m/panduan
    // resolve to the same route; language itself is handled by I18N.
    let parts = raw.split('/').filter(Boolean);
    if (parts.length && (parts[0] === 'ms' || parts[0] === 'en')) parts = parts.slice(1);
    if (!parts.length) return { name: 'home' };
    if (parts[0] === 'm' && parts[1] && MODULES[parts[1]]) return { name: 'module', key: parts[1] };
    if (parts[0] === 's' && parts[1]) return { name: 'school', kod: decodeURIComponent(parts[1]) };
    if (parts[0] === 'panduan') return { name: 'guide' };
    if (parts[0] === 'tetapan') return { name: 'settings' };
    return { name: 'home' };
  }

  async function route() {
    const r = parseHash();
    state.route = r;
    syncLanguage();
    // Mode/sync pills live in the shell, so refresh them on every route change
    // (a language switch also changes their labels).
    updateModeUI();
    // Sidebar labels come from the (re-translated) module schema, so it has to
    // follow a language change; route() used to leave it in the old language
    // until a full reload.
    renderNav();
    UI.closePanel();
    UI.closeModal();
    closeSidebar();
    window.scrollTo(0, 0);
    updateChrome(r);
    const token = ++state.loadToken;

    if (r.name === 'settings') {
      renderSettings();
      if (!state.all) {
        ensureAll().then(function () {
          if (token === state.loadToken && state.route.name === 'settings') refreshSettingsStatusUI();
        });
      }
      return;
    }
    if (r.name === 'guide') {
      renderGuide();
      if (!state.all) ensureAll();
      return;
    }

    view.innerHTML = skeletonHTML(r.name);
    await ensureAll();
    if (token !== state.loadToken) return;

    if (r.name === 'home') renderHome();
    else if (r.name === 'school') renderSchool(r.kod);
    else renderModule(r.key);
  }

  function renderCurrent() {
    const r = state.route || parseHash();
    if (r.name === 'settings') renderSettings();
    else if (r.name === 'guide') renderGuide();
    else if (r.name === 'school') renderSchool(r.kod);
    else if (r.name === 'module') renderModule(r.key);
    else renderHome();
  }

  function updateChrome(r) {
    const crumb = document.getElementById('crumb');
    const title = document.getElementById('pageTitle');
    let c = tr('nav.home', 'Utama');
    let t = tr('page.dashboard', 'Papan Pemuka');
    if (r.name === 'school') {
      const school = findSchool(r.kod);
      c = tr('page.school', 'Sekolah');
      t = school ? school.namaSekolah : r.kod;
      document.title = t + ' · PTIS';
    } else if (r.name === 'module') {
      const mod = MODULES[r.key];
      c = tr('page.module', 'Modul');
      t = mod.navTitle;
      document.title = mod.navTitle + ' · PTIS';
    } else if (r.name === 'settings') {
      c = tr('page.system', 'Sistem');
      t = tr('page.settings', 'Tetapan');
      document.title = t + ' · PTIS';
    } else if (r.name === 'guide') {
      c = tr('page.help', 'Bantuan');
      t = tr('nav.guide', 'Panduan Laporan');
      document.title = t + ' · PTIS';
    } else {
      document.title = 'PTIS · Pasukan Teknikal ICT Sekolah Daerah Selangau';
    }
    if (crumb) crumb.textContent = c;
    if (title) title.textContent = t;
    updateNavActive(r);
  }

  async function ensureAll(force) {
    if (state.all && !force) return state.all;
    if (allPromise && !force) return allPromise;
    allPromise = Store.listAll().then(function (all) {
      state.all = all;
      updateNavCounts();
      updateModeUI();
      if (Store.status.offline) {
        const reason = (Store.status.lastError || '').trim();
        UI.toast(tr('status.offlineData', 'Mod luar talian: data cache dipaparkan.')
          + (reason ? ' ' + tr('status.reason', 'Sebab:') + ' ' + reason : ''), 'error', 7000);
      }
      return all;
    }).finally(function () {
      allPromise = null;
    });
    return allPromise;
  }

  /* ================================================================ home */

  function renderHome() {
    const all = state.all || {};
    const cfg = Store.getConfig();
    const total = MODULE_ORDER.reduce(function (sum, key) { return sum + (all[key] || []).length; }, 0);
    const thisMonth = (all.pergerakan || []).filter(function (r) {
      return UI.monthKey(r.tarikh) === UI.monthKey(new Date());
    }).length;
    const kunjungDisahkan = (all.kunjungBantu || []).filter(function (r) { return r.status === 'Disahkan'; }).length;
    const aktif = (all.pasukan || []).filter(function (r) { return r.status === 'Aktif'; }).length;
    const jam = new Date().getHours();
    const sapaan = jam < 12 ? tr('greet.morning', 'Selamat pagi')
      : jam < 19 ? tr('greet.afternoon', 'Selamat petang')
      : tr('greet.evening', 'Selamat malam');

    view.innerHTML =
      '<section class="hero">' +
        '<div class="hero-pattern" aria-hidden="true"></div>' +
        '<div class="hero-main">' +
          '<span class="eyebrow eyebrow--light"><span class="pulse"></span>' + UI.esc(cfg.teamLabel) + '</span>' +
          '<h2>' + sapaan + ',<br><span>' + tr('greet.return', 'selamat kembali') + '.</span></h2>' +
          '<p>' + tr('home.hero.sub', 'Urus pergerakan, laporan kunjung bantu dan aset ICT sekolah dalam satu papan pemuka yang tersambung ke Google Sheets.') + '</p>' +
          '<div class="hero-actions">' +
            '<a class="btn btn-gold" href="#/m/pergerakan">' + UI.icon('route') + tr('home.cta.movements', 'Lihat Pergerakan') + '</a>' +
            '<a class="btn btn-glass" href="#/panduan">' + UI.icon('book') + tr('home.cta.guide', 'Panduan Laporan') + '</a>' +
          '</div>' +
          '<div class="tagline">“' + UI.esc(APP_CONFIG.tagline) + '”</div>' +
        '</div>' +
        '<aside class="hero-vm" aria-label="' + UI.esc(tr('home.aria.heroVm', 'Maklumat operasi, Visi dan Misi JDN')) + '">' +
          '<div class="hero-console">' +
            '<div class="console-label"><span class="pulse"></span>PTIS / PPD SELANGAU</div>' +
            '<div class="console-bottom"><div class="console-count"><strong>' + scstSchools().length + '</strong><span>' + tr('home.console.schools', 'Sekolah <br>disenaraikan') + '</span></div>' +
            '<div class="console-grid" aria-hidden="true">' + scstSchools().map(function () { return '<i></i>'; }).join('') + '</div></div>' +
          '</div>' +
          '<div class="vm-card">' +
            '<span class="vm-label">' + UI.icon('award') + tr('home.console.vision', 'Visi') + '</span>' +
            '<p>' + UI.esc(APP_CONFIG.visi) + '</p>' +
          '</div>' +
          '<div class="vm-card">' +
            '<span class="vm-label">' + UI.icon('route') + tr('home.console.mission', 'Misi') + '</span>' +
            '<p>' + UI.esc(APP_CONFIG.misi) + '</p>' +
          '</div>' +
        '</aside>' +
      '</section>' +

      (Store.isRemote() && Store.status && Store.status.offline
        ? '<section class="error-banner" role="alert">' +
          '<div class="error-banner-text">' +
            '<strong>' + tr('home.offline.title', 'Sambungan ke Google Sheets terganggu') + '</strong>' +
            '<span>' + UI.esc(Store.status.lastError || tr('home.offline.desc', 'Tidak dapat membaca data. Data cache dipaparkan.')) + '</span>' +
          '</div>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="retry-sync">' + UI.icon('refresh') + tr('home.offline.retry', 'Cuba semula') + '</button>' +
        '</section>'
        : '') +

      (Store.isRemote() ? '' :
        '<section class="demo-banner" role="status">' +
          '<div class="demo-banner-text">' +
            '<strong>' + tr('home.demo.title', 'Mod Demo aktif') + '</strong>' +
            '<span>' + tr('home.demo.desc', 'Data di bawah ialah contoh pada peranti ini. Sambung ke Google Sheets untuk melihat data sebenar pasukan.') + '</span>' +
          '</div>' +
          (canWrite() ? '<button class="btn btn-primary" type="button" data-action="go-live">' +
            UI.icon('refresh') + tr('home.demo.cta', 'Sambung ke Google Sheets') + '</button>' : '') +
        '</section>') +

      '<section class="kpi-grid" aria-label="' + UI.esc(tr('home.kpi.aria', 'Ringkasan data')) + '">' +
        kpiCard(tr('home.kpi.total.label', 'Jumlah Rekod'), (all.peralatan || []).length, tr('home.kpi.total.sub', 'Rekod Peralatan'), 'grid', 'blue') +
        kpiCard(tr('home.kpi.month.label', 'Pergerakan Bulan Ini'), thisMonth, monthName(), 'route', 'teal') +
        kpiCard(tr('home.kpi.kunjung.label', 'Kunjung Bantu Disahkan'), kunjungDisahkan,
          tr('home.kpi.kunjung.sub', 'Daripada {n} laporan').replace('{n}', String((all.kunjungBantu || []).length)), 'clipboard', 'green') +
        kpiCard(tr('home.kpi.team.label', 'Anggota Aktif'), aktif,
          tr('home.kpi.team.sub', '{n} anggota berdaftar').replace('{n}', String((all.pasukan || []).length)), 'users', 'gold') +
      '</section>' +

      reportChannelsMarkup() +

      '<section class="section-block">' +
        '<div class="section-head">' +
          '<div><span class="eyebrow">' + tr('home.section.modules.eyebrow', 'Menu utama') + '</span><h2>' + tr('home.section.modules.title', 'Modul pengurusan') + '</h2></div>' +
          '<span class="section-hint">' + tr('home.section.modules.hint', '6 modul · satu dashboard') + '</span>' +
        '</div>' +
        '<div class="module-grid">' + MODULE_ORDER.map(function (key) { return moduleCard(key, all[key] || []); }).join('') + '</div>' +
      '</section>' +

      '<div class="home-lower">' +
        '<section class="card chart-card">' +
          '<div class="card-head">' +
            '<div><span class="eyebrow">' + tr('home.chart.eyebrow', '6 bulan terakhir') + '</span><h3>' + tr('home.chart.title', 'Pergerakan Pasukan') + '</h3></div>' +
            '<a href="#/m/pergerakan" class="link-more">' + tr('home.chart.all', 'Semua') + ' ' + UI.icon('chevron') + '</a>' +
          '</div>' +
          '<div class="chart">' + chartMarkup(all.pergerakan || []) + '</div>' +
        '</section>' +
        '<section class="card recent-card">' +
          '<div class="card-head">' +
            '<div><span class="eyebrow">' + tr('home.recent.eyebrow', 'Aktiviti') + '</span><h3>' + tr('home.recent.title', 'Pergerakan Terkini') + '</h3></div>' +
            '<button class="link-more" data-action="new" data-key="pergerakan"' + (canWrite() ? '' : ' hidden') + '>' + UI.icon('plus') + tr('home.recent.add', 'Tambah') + '</button>' +
          '</div>' +
          '<div class="recent-list">' + recentMarkup(all.pergerakan || []) + '</div>' +
        '</section>' +
      '</div>' +

      '<section class="quote-band">' +
        '<div class="quote-mark">“</div>' +
        '<p>' + UI.esc(APP_CONFIG.misi) + '</p>' +
        '<span>' + tr('home.quote.mission', 'Misi JDN') + '</span>' +
      '</section>';
  }

  function kpiCard(label, value, sub, iconName, tone) {
    return '<article class="kpi kpi--' + tone + '">' +
      '<span class="kpi-icon">' + UI.icon(iconName) + '</span>' +
      '<div><span class="kpi-label">' + UI.esc(label) + '</span>' +
      '<strong class="kpi-value">' + value + '</strong>' +
      '<span class="kpi-sub">' + UI.esc(sub) + '</span></div>' +
      '</article>';
  }

  function reportChannelsMarkup() {
    const isdUrl = APP_CONFIG.isdUrl || 'https://isd.moe.gov.my';
    return '<section class="report-channels" aria-label="' + UI.esc(tr('home.report.aria', 'Saluran laporan sekolah')) + '">' +
      '<div class="report-channels-head">' +
        '<div><span class="eyebrow">' + tr('home.report.eyebrow', 'Sekolah buat laporan') + '</span><h2>' + tr('home.report.title', 'Pilih saluran yang betul') + '</h2></div>' +
        '<a class="link-more" href="#/panduan">' + tr('home.report.more', 'Panduan lengkap') + ' ' + UI.icon('chevron') + '</a>' +
      '</div>' +
      '<div class="report-channel-grid">' +
        '<a class="report-channel tone-blue" href="' + UI.esc(isdUrl) + '" target="_blank" rel="noopener noreferrer">' +
          '<span class="report-channel-icon">' + UI.icon('clipboard') + '</span>' +
          '<span class="report-channel-label">' + tr('home.report.isd.label', 'Saluran rasmi KPM') + '</span>' +
          '<h3>' + tr('home.report.isd.title', 'Lapor melalui ISD') + '</h3>' +
          '<p>' + tr('home.report.isd.desc', 'Peranti pajakan, M365, e-mel KPM, internet kontrak dan sistem aplikasi pusat.') + '</p>' +
          '<span class="report-channel-go">' + tr('home.report.isd.cta', 'Buka portal ISD') + ' ' + UI.icon('external') + '</span>' +
        '</a>' +
        '<a class="report-channel tone-teal" href="#/panduan">' +
          '<span class="report-channel-icon">' + UI.icon('mail') + '</span>' +
          '<span class="report-channel-label">' + tr('home.report.letter.label', 'Kerja teknikal di sekolah') + '</span>' +
          '<h3>' + tr('home.report.letter.title', 'Surat / e-mel rasmi') + '</h3>' +
          '<p>' + tr('home.report.letter.desc', 'Pendawaian, pemasangan, semakan aset, bimbingan dan lawatan teknikal PTIS.') + '</p>' +
          '<span class="report-channel-go">' + tr('home.report.letter.cta', 'Lihat templat rasmi') + ' ' + UI.icon('chevron') + '</span>' +
        '</a>' +
      '</div>' +
    '</section>';
  }

  function scstSchools() {
    const extra = (state && state.all && Array.isArray(state.all.Sekolah)) ? state.all.Sekolah : null;
    try {
      if (window.Store && typeof Store.getSchools === 'function') {
        const merged = Store.getSchools(extra);
        if (merged && merged.length) return merged;
      }
    } catch (e) { /* jatuh balik kepada senarai statik */ }
    return (window.APP_CONFIG && Array.isArray(APP_CONFIG.selangauSchools)) ? APP_CONFIG.selangauSchools : [];
  }
  function scstDefaultUrl(kod) {
    return 'https://v4.dtpcare.com/modul/scst/index.php?k=' + encodeURIComponent(kod || '');
  }

  function moduleCard(key, rows) {
    const mod = MODULES[key];
    const isLink = key === 'scst' || mod.db === false;
    const index = String(MODULE_ORDER.indexOf(key) + 1).padStart(2, '0');
    return '<a class="module-card tone-' + mod.tone + '" href="#/m/' + key + '" data-module="' + key + '">' +
      '<div class="module-top">' +
        '<span class="module-icon">' + UI.icon(mod.icon) + '</span>' +
        '<span class="module-count">' + (isLink
          ? countLabel('count.schools', String(scstSchools().length))
          : key === 'peralatan'
            ? countLabel('count.units', String(peralatanUnits(rows)))
            : countLabel('count.records', String(rows.length))) + '</span>' +
      '</div>' +
      '<h3>' + UI.esc(mod.title) + '</h3>' +
      '<p>' + UI.esc(mod.description) + '</p>' +
      '<div class="module-foot"><span class="module-index">MODULE / ' + index + '</span>' +
      '<span class="module-go">' + (isLink ? tr('home.card.openLink', 'Buka pautan') : tr('home.card.openModule', 'Buka modul')) + UI.icon('chevron') + '</span></div>' +
      '</a>';
  }

  function monthName() {
    try {
      return new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(new Date());
    } catch (e) {
      return tr('home.month.current', 'Bulan semasa');
    }
  }

  function chartMarkup(rows) {
    const months = [];
    const base = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      let label;
      try {
        label = new Intl.DateTimeFormat(locale(), { month: 'short' }).format(d);
      } catch (e) {
        label = String(d.getMonth() + 1);
      }
      months.push({ key: key, label: label, count: 0 });
    }
    rows.forEach(function (r) {
      const mk = UI.monthKey(r.tarikh);
      const found = months.find(function (m) { return m.key === mk; });
      if (found) found.count += 1;
    });
    const max = Math.max.apply(null, months.map(function (m) { return m.count; }).concat([1]));
    const total = months.reduce(function (sum, m) { return sum + m.count; }, 0);
    if (!total) {
      return '<div class="chart-empty">' +
        '<p class="chart-empty-title">' + tr('home.chart.empty.title', 'Tiada pergerakan direkod') + '</p>' +
        '<p class="chart-empty-note">' + tr('home.chart.empty.note', 'Enam bulan terakhir belum mempunyai rekod pergerakan. Rekod baharu akan muncul di sini.') + '</p>' +
        '<div class="chart-empty-axis" aria-hidden="true">' +
          months.map(function (m) { return '<span>' + UI.esc(m.label) + '</span>'; }).join('') +
        '</div>' +
      '</div>';
    }
    return '<div class="bars">' + months.map(function (m) {
      const h = Math.max(4, Math.round((m.count / max) * 100));
      const zero = m.count === 0 ? ' is-zero' : '';
      return '<div class="bar-col' + zero + '" title="' + UI.esc(tr('home.chart.barTitle', '{n} {month} pergerakan').replace('{n}', String(m.count)).replace('{month}', m.label)) + '">' +
        '<span class="bar-value">' + m.count + '</span>' +
        '<div class="bar-track"><div class="bar-fill' + zero + '" style="height:' + h + '%"></div></div>' +
        '<span class="bar-label">' + m.label + '</span>' +
        '</div>';
    }).join('') + '</div>';
  }

  function recentMarkup(rows) {
    const sorted = rows.slice().sort(byDateDesc('tarikh')).slice(0, 5);
    if (!sorted.length) {
      return '<div class="recent-empty">' + UI.icon('route') + '<p>' + tr('home.recent.empty', 'Belum ada pergerakan direkod.') + '</p></div>';
    }
    return sorted.map(function (r) {
      return '<button class="recent-item" data-action="detail" data-key="pergerakan" data-id="' + UI.esc(r.id) + '">' +
        '<span class="recent-date"><strong>' + UI.fmtDate(r.tarikh, 'short').split(' ')[0] + '</strong><small>' + (UI.fmtDate(r.tarikh, 'short').split(' ')[1] || '') + '</small></span>' +
        '<span class="recent-main"><strong>' + UI.esc(r.sekolah || tr('home.recent.noSchool', 'Tanpa nama sekolah')) + '</strong>' +
        '<small>' + UI.esc(r.jenisPergerakan || 'Pergerakan') + ' · ' + UI.esc(r.anggota || tr('home.recent.noMember', 'Tiada anggota')) + '</small></span>' +
        UI.badge(r.status) +
        '</button>';
    }).join('');
  }

  /* ============================================================== module */

  function renderScstResults(query) {
    const wrap = document.getElementById('scstResults');
    const count = document.getElementById('scstSearchCount');
    if (!wrap) return;
    const q = String(query || '').trim().toLowerCase();
    const schools = scstSchools();
    const filtered = schools.filter(function (s) {
      const text = String(s.namaSekolah || '') + ' ' + String(s.kodSekolah || '');
      return !q || text.toLowerCase().includes(q);
    });
    if (count) count.textContent = String(filtered.length) + (q ? ' ' + tr('scst.of', 'daripada') + ' ' + schools.length : '') + ' ' + tr('scst.schools', 'sekolah');
    wrap.innerHTML = filtered.length ? filtered.map(function (s) {
      const kod = s.kodSekolah || '';
      const nama = s.namaSekolah || kod;
      const open = scstDefaultUrl(kod);
      return '<article class="card scst-school-item" data-kod="' + UI.esc(kod) + '">' +
        '<div class="scst-school-row">' +
          '<div class="scst-school-info"><h4>' + UI.esc(nama) + '</h4><span class="scst-code">' + UI.esc(kod) + ' / SCST</span></div>' +
          '<div class="scst-actions">' +
            '<a class="btn btn-ghost btn-sm" href="#/s/' + encodeURIComponent(kod) + '">' + UI.icon('home') + tr('scst.profile', 'Profil') + '</a>' +
            '<a class="btn btn-primary btn-sm scst-open" href="' + UI.esc(open) + '" target="_blank" rel="noopener noreferrer" data-kod="' + UI.esc(kod) + '">' + UI.icon('external') + tr('scst.open', 'Buka SCST') + '</a>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('') : '<div class="empty-state">' + UI.icon('search') + '<h3>' + tr('scst.notFound.title', 'Tiada sekolah sepadan') + '</h3><p>' + tr('scst.notFound.note', 'Cuba carian menggunakan nama atau kod sekolah yang lain.') + '</p><button class="btn btn-ghost" type="button" id="scstClearSearch">' + tr('list.clear', 'Kosongkan carian') + '</button></div>';

    const clear = document.getElementById('scstClearSearch');
    if (clear) clear.addEventListener('click', function () {
      state.search.scst = '';
      const search = document.getElementById('scstSearch');
      if (search) { search.value = ''; search.focus(); }
      renderScstResults('');
    });
  }

  function renderScstModule(key) {
    const mod = MODULES[key];
    const schools = scstSchools();
    view.innerHTML =
      '<section class="page-head">' +
        '<div class="page-head-main">' +
          '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
          '<div class="title-row"><span class="page-icon tone-' + mod.tone + '">' + UI.icon(mod.icon) + '</span>' +
          '<div><h2>' + UI.esc(mod.title) + '</h2><p>' + tr('scst.note', 'Pautan modul SCST mengikut sekolah. Bukan rekod pangkalan data.') + '</p></div></div>' +
        '</div>' +
      '</section>' +
      '<section class="card list-card scst-list-card">' +
        '<div class="card-head"><div><span class="eyebrow">' + tr('scst.eyebrow', 'Pautan SCST') + '</span><h3>' + tr('scst.listTitle', 'Senarai sekolah & pautan') + '</h3></div><span class="badge badge--gold">' + countLabel('count.schools', String(schools.length)) + '</span></div>' +
        '<div class="list-toolbar">' +
          '<div class="search-box">' + UI.icon('search') + '<input type="search" id="scstSearch" placeholder="' + UI.esc(tr('scst.searchPlaceholder', 'Cari nama atau kod sekolah...')) + '" value="' + UI.esc(state.search.scst || '') + '" aria-label="' + UI.esc(tr('scst.searchAria', 'Cari sekolah SCST')) + '"></div>' +
          '<span class="result-count" id="scstSearchCount" role="status" aria-live="polite"></span>' +
        '</div>' +
        '<div class="card-body"><div id="scstResults" class="scst-results"></div></div>' +
      '</section>';

    const search = document.getElementById('scstSearch');
    if (search) search.addEventListener('input', function () {
      state.search.scst = search.value;
      renderScstResults(search.value);
    });
    renderScstResults(state.search.scst || '');
  }

  function peralatanQty(r) {
    const n = Number(r && r.bilangan);
    return (isNaN(n) || n < 1) ? 1 : n;
  }
  function peralatanUnits(rows) {
    return (rows || []).reduce(function (sum, r) { return sum + peralatanQty(r); }, 0);
  }
  function peralatanSummary(rows) {
    const bySchool = {};
    const byType = {};
    let totalCount = 0;
    rows.forEach(function (r) {
      const school = r.sekolah || tr('peralatan.noSchool', 'Tanpa sekolah');
      const q = peralatanQty(r);
      if (!bySchool[school]) bySchool[school] = { total: 0, types: {} };
      bySchool[school].total += q;
      const type = r.jenisPeralatan || 'Lain-lain';
      bySchool[school].types[type] = (bySchool[school].types[type] || 0) + q;
      byType[type] = (byType[type] || 0) + q;
      totalCount += q;
    });
    const schoolCount = Object.keys(bySchool).length;
    const typeEntries = Object.entries(byType).sort(function (a, b) { return b[1] - a[1]; });
    return { bySchool, byType, schoolCount, totalCount, typeEntries };
  }

  function renderPeralatanModule(key) {
    const mod = MODULES[key];
    const rows = (state.all && state.all[key]) || [];
    const summary = peralatanSummary(rows);
    const filterField = mod.filterKey ? mod.fields.find(function (f) { return f.key === mod.filterKey; }) : null;
    const currentFilter = state.filter[key] || '';
    const q = String(state.search[key] || '').trim().toLowerCase();

    let filtered = rows.slice();
    if (q) {
      filtered = filtered.filter(function (r) {
        return mod.searchKeys.some(function (k) {
          return String(r[k] || '').toLowerCase().indexOf(q) !== -1;
        });
      });
    }
    if (currentFilter && mod.filterKey) {
      filtered = filtered.filter(function (r) { return String(r[mod.filterKey] || '') === currentFilter; });
    }

    const grouped = {};
    filtered.forEach(function (r) {
      const school = r.sekolah || tr('peralatan.noSchool', 'Tanpa sekolah');
      if (!grouped[school]) grouped[school] = [];
      grouped[school].push(r);
    });
    const schoolNames = Object.keys(grouped).sort();
    const expandAll = !!q || !!currentFilter; // collapsed by default; auto-expand when searching/filtering

    view.innerHTML =
      '<section class="page-head">' +
        '<div class="page-head-main">' +
          '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
          '<div class="title-row"><span class="page-icon tone-' + mod.tone + '">' + UI.icon(mod.icon) + '</span>' +
          '<div><h2>' + UI.esc(mod.title) + '</h2><p>' + UI.esc(mod.description) + '</p></div></div>' +
        '</div>' +
        '<div class="page-head-actions">' +
          '<button class="btn btn-ghost" data-action="export" data-key="' + key + '" aria-label="' + UI.esc(tr('list.export', 'Eksport CSV')) + '">' + UI.icon('download') + '<span class="hide-sm">' + tr('list.export', 'Eksport CSV') + '</span></button>' +
          (canWrite() ? '<button class="btn btn-primary" data-action="new" data-key="' + key + '">' + UI.icon('plus') + tr('list.new', 'Rekod Baharu') + '</button>' : '') +
        '</div>' +
      '</section>' +

      '<section class="card peralatan-summary-card">' +
        '<div class="card-body">' +
          '<div class="peralatan-summary-grid">' +
            '<div class="peralatan-summary-stat"><strong>' + summary.totalCount + '</strong><span>' + tr('peralatan.summary.total', 'Jumlah Peralatan') + '</span></div>' +
            '<div class="peralatan-summary-stat"><strong>' + summary.schoolCount + '</strong><span>' + tr('stats.schools', 'Sekolah') + '</span></div>' +
            summary.typeEntries.map(function (entry) {
              return '<div class="peralatan-summary-stat"><strong>' + entry[1] + '</strong><span>' + UI.esc(entry[0]) + '</span></div>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</section>' +

      // Contract reference
      '<section class="card peralatan-contract-card">' +
        '<details class="peralatan-contract-details">' +
          '<summary><span class="eyebrow">' + tr('peralatan.contract.eyebrow', 'Rujukan') + '</span><h3>' + tr('peralatan.contract.title', 'Kontrak ICT PPD Selangau') + '</h3><span class="badge badge--neutral">' + tr('peralatan.contract.count', '{n} kontrak').replace('{n}', String(((state.all && state.all.kontrak) ? state.all.kontrak.length : (APP_CONFIG.ictContracts || []).length))) + '</span></summary>' +
          '<div class="card-body">' +
            '<div class="peralatan-contract-list">' +
            ((state.all && state.all.kontrak && state.all.kontrak.length ? state.all.kontrak : (APP_CONFIG.ictContracts || []))).map(function (c) {
              const phase = c.fasa || c.phase || '—';
              const category = c.kategori || c.category || '—';
              const statusCls = /tamat|ended/i.test(c.status) ? 'is-ended' : /pelaksanaan|rollout/i.test(c.status) ? 'is-rollout' : 'is-active';
              return '<div class="peralatan-contract-item">' +
                '<div class="peralatan-contract-top">' +
                  '<div><span class="peralatan-contract-phase">' + UI.esc(phase) + '</span>' +
                  '<div class="peralatan-contract-vendor">' + UI.esc(category) + ' · ' + UI.esc(c.vendor) + '</div></div>' +
                  '<span class="peralatan-contract-status ' + statusCls + '">' + UI.esc(c.status) + '</span>' +
                '</div>' +
                '<div class="peralatan-contract-meta">' +
                  '<span><strong>' + tr('peralatan.contract.start', 'Mula:') + '</strong> ' + UI.esc(c.start) + '</span>' +
                  '<span><strong>' + tr('peralatan.contract.end', 'Tamat:') + '</strong> ' + UI.esc(c.end) + '</span>' +
                  '<span><strong>' + tr('peralatan.contract.duration', 'Tempoh:') + '</strong> ' + tr('peralatan.contract.months', '{n} bulan').replace('{n}', String(UI.esc(c.duration))) + '</span>' +
                  (c.contractNo && c.contractNo !== '-' ? '<span><strong>' + tr('peralatan.contract.no', 'No. Kontrak:') + '</strong> ' + UI.esc(c.contractNo) + '</span>' : '') +
                '</div>' +
                '<div class="peralatan-contract-coverage">' + UI.esc(c.coverage) + '</div>' +
              '</div>';
            }).join('') +
            '</div>' +
          '</div>' +
        '</details>' +
      '</section>' +

      '<section class="card list-card">' +
        '<div class="list-toolbar">' +
          '<div class="search-box">' + UI.icon('search') +
            '<input type="search" id="peralatanSearch" placeholder="' + UI.esc(tr('peralatan.searchPlaceholder', 'Cari sekolah, jenama, model, no. siri...')) + '" value="' + UI.esc(state.search[key] || '') + '" aria-label="' + UI.esc(tr('list.searchAria', 'Cari rekod')) + '">' +
          '</div>' +
          (filterField ?
            '<select class="select-filter" id="peralatanFilter" aria-label="' + UI.esc(tr('list.filterAria', 'Tapis mengikut {label}').replace('{label}', filterField.label)) + '">' +
              '<option value="">' + UI.esc(tr('list.filterAll', 'Semua {label}').replace('{label}', filterField.label)) + '</option>' +
              filterField.options.map(function (o) {
                return '<option value="' + UI.esc(o.value) + '"'+ (currentFilter === o.value ? ' selected' : '') + '>' + UI.esc(o.display) + '</option>';
              }).join('') +
            '</select>' : '') +
          '<span class="result-count" id="listCount">' + countLabel('count.records', String(filtered.length)) + '</span>' +
        '</div>' +
        '<div class="peralatan-expand-bar" id="peralatanExpandBar"' + (filtered.length ? '' : ' hidden') + '>' +
          '<span class="peralatan-hint">' + tr('list.hint', 'Klik nama sekolah untuk lihat peralatan.') + '</span>' +
          '<button class="btn btn-ghost btn-sm" type="button" id="peralatanExpandAll">' + tr('list.expandAll', 'Kembang semua') + '</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" id="peralatanCollapseAll">' + tr('list.collapseAll', 'Kuncup semua') + '</button>' +
        '</div>' +
        '<div id="listRegion"></div>' +
      '</section>';

    function renderItems() {
      const qNow = String(state.search[key] || '').trim().toLowerCase();
      const filterNow = state.filter[key] || '';
      let filteredNow = rows.slice();
      if (qNow) {
        filteredNow = filteredNow.filter(function (r) {
          return mod.searchKeys.some(function (k) {
            return String(r[k] || '').toLowerCase().indexOf(qNow) !== -1;
          });
        });
      }
      if (filterNow && mod.filterKey) {
        filteredNow = filteredNow.filter(function (r) { return String(r[mod.filterKey] || '') === filterNow; });
      }

      const groupedNow = {};
      filteredNow.forEach(function (r) {
        const school = r.sekolah || tr('peralatan.noSchool', 'Tanpa sekolah');
        if (!groupedNow[school]) groupedNow[school] = [];
        groupedNow[school].push(r);
      });
      const schoolNamesNow = Object.keys(groupedNow).sort();
      const expandAllNow = !!qNow || !!filterNow;

      const region = document.getElementById('listRegion');
      const countEl = document.getElementById('listCount');
      if (countEl) countEl.textContent = countLabel('count.records', String(filteredNow.length));
      const bar = document.getElementById('peralatanExpandBar');
      if (bar) bar.hidden = !filteredNow.length;
      if (!region) return;
      if (!filteredNow.length) {
        region.innerHTML = '<div class="empty-state"><span class="empty-icon">' + UI.icon(mod.icon) + '</span><h3>' + tr('list.empty.title', 'Tiada rekod sepadan') + '</h3><p>' + tr('list.empty.note', 'Cuba tukar carian atau tapisan anda.') + '</p><button class="btn btn-ghost" type="button" id="peralatanClear">' + tr('list.clear', 'Kosongkan carian') + '</button></div>';
        const clear = document.getElementById('peralatanClear');
        if (clear) clear.addEventListener('click', function () {
          state.search[key] = '';
          state.filter[key] = '';
          const s = document.getElementById('peralatanSearch');
          const f = document.getElementById('peralatanFilter');
          if (s) s.value = '';
          if (f) f.value = '';
          renderItems();
        });
        return;
      }
      region.innerHTML = schoolNamesNow.map(function (school) {
        const schoolRows = groupedNow[school];
        const schoolSummary = peralatanSummary(schoolRows);
        const kod = schoolRows[0] && schoolRows[0].kodSekolah ? schoolRows[0].kodSekolah : '';
        const isOpen = expandAllNow;
        return '<div class="peralatan-school-group">' +
          '<button type="button" class="peralatan-school-head" data-school="' + UI.esc(school) + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
            '<span class="peralatan-toggle' + (isOpen ? ' is-open' : '') + '">' + UI.icon('chevron') + '</span>' +
            '<div class="peralatan-school-title">' +
              '<h4>' + UI.esc(school) + '</h4>' +
              (kod ? '<span class="peralatan-school-code">' + UI.esc(kod) + '</span>' : '') +
            '</div>' +
            '<div class="peralatan-school-meta">' +
              '<span class="peralatan-school-badge">' + countLabel('count.units', String(schoolSummary.totalCount)) + '</span>' +
              '<span class="peralatan-school-types">' + schoolSummary.typeEntries.map(function (e) { return e[1] + ' ' + UI.esc(e[0]); }).join(' · ') + '</span>' +
            '</div>' +
          '</button>' +
          '<div class="peralatan-school-tools"><a class="peralatan-school-link" href="#/s/' + encodeURIComponent(kod || school) + '">' + UI.icon('home') + tr('peralatan.schoolProfile', 'Profil sekolah') + '</a></div>' +
          '<div class="peralatan-school-items"' + (isOpen ? '' : ' hidden') + '>' +
            schoolRows.map(function (r) {
              return '<article class="peralatan-item" data-row data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" tabindex="0">' +
                '<div class="peralatan-item-head">' +
                  '<div class="peralatan-item-left">' +
                    '<span class="peralatan-item-type">' + UI.esc(r.jenisPeralatan || tr('peralatan.item.fallback', 'Peralatan')) + '</span>' +
                    '<strong class="peralatan-item-name">' + UI.esc(r.jenama || '—') + '</strong>' +
                    '<span class="peralatan-item-qty">' + countLabel('count.units', String(peralatanQty(r))) + '</span>' +
                  '</div>' +
                  '<div class="peralatan-item-right">' + UI.badge(r.keadaan || 'Baik') +
                    (canWrite() ? '<button class="icon-btn icon-btn--sm" data-action="edit" data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" aria-label="' + UI.esc(tr('list.edit', 'Sunting')) + '">' + UI.icon('edit') + '</button>' : '') +
                  '</div>' +
                '</div>' +
                '<dl class="peralatan-item-dl">' +
                  '<div><dt>' + tr('peralatan.item.model', 'Model') + '</dt><dd>' + UI.esc(r.model || '—') + '</dd></div>' +
                  '<div><dt>' + tr('peralatan.item.qty', 'Bilangan Unit') + '</dt><dd>' + countLabel('count.units', String(peralatanQty(r))) + '</dd></div>' +
                  '<div><dt>' + tr('peralatan.item.serial', 'No. Siri') + '</dt><dd class="mono">' + UI.esc(r.noSiri || '—') + '</dd></div>' +
                  '<div><dt>' + tr('peralatan.item.location', 'Lokasi') + '</dt><dd>' + UI.esc(r.lokasi || '—') + '</dd></div>' +
                  '<div><dt>' + tr('peralatan.item.phase', 'Fasa') + '</dt><dd>' + UI.esc(r.fasa || '—') + '</dd></div>' +
                  (r.vendor ? '<div class="full"><dt>' + tr('peralatan.item.vendor', 'Vendor / Kontrak') + '</dt><dd>' + UI.esc(r.vendor) + '</dd></div>' : '') +
                  (r.catatan ? '<div class="full"><dt>' + tr('peralatan.item.notes', 'Catatan / No. Pendaftaran') + '</dt><dd>' + UI.esc(r.catatan) + '</dd></div>' : '') +
                '</dl>' +
                '<div class="peralatan-item-foot"><button class="btn btn-ghost btn-sm" data-action="detail" data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '">' + tr('list.viewDetails', 'Lihat butiran') + '</button></div>' +
              '</article>';
            }).join('') +
          '</div>' +
        '</div>';
      }).join('');

      region.querySelectorAll('.peralatan-school-head').forEach(function (btn) {
        btn.addEventListener('click', function () {
          // Panel senarai ialah adik-beradik KEDUA selepas butang (yang pertama
          // ialah baris "Profil sekolah"), jadi cari dalam kumpulan, bukan
          // nextElementSibling — jika tidak butang ini menyembunyikan pautan
          // profil dan senarai peralatan tidak pernah dibuka.
          const group = btn.parentElement;
          const items = group ? group.querySelector('.peralatan-school-items') : null;
          const toggle = btn.querySelector('.peralatan-toggle');
          if (!items) return;
          const open = items.hasAttribute('hidden');
          if (open) items.removeAttribute('hidden'); else items.setAttribute('hidden', '');
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
          if (toggle) toggle.classList.toggle('is-open', open);
        });
      });
    }

    renderItems();

    const searchEl = document.getElementById('peralatanSearch');
    if (searchEl) searchEl.addEventListener('input', function () {
      state.search[key] = searchEl.value;
      clearTimeout(searchTimers[key]);
      searchTimers[key] = setTimeout(renderItems, 150);
    });
    const filterEl = document.getElementById('peralatanFilter');
    if (filterEl) filterEl.addEventListener('change', function () {
      state.filter[key] = filterEl.value;
      renderItems();
    });
    const expandAllBtn = document.getElementById('peralatanExpandAll');
    if (expandAllBtn) expandAllBtn.addEventListener('click', function () {
      document.querySelectorAll('.peralatan-school-items[hidden]').forEach(function (el) { el.removeAttribute('hidden'); });
      document.querySelectorAll('.peralatan-school-head').forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
      document.querySelectorAll('.peralatan-toggle').forEach(function (t) { t.classList.add('is-open'); });
    });
    const collapseAllBtn = document.getElementById('peralatanCollapseAll');
    if (collapseAllBtn) collapseAllBtn.addEventListener('click', function () {
      document.querySelectorAll('.peralatan-school-items').forEach(function (el) { el.setAttribute('hidden', ''); });
      document.querySelectorAll('.peralatan-school-head').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
      document.querySelectorAll('.peralatan-toggle').forEach(function (t) { t.classList.remove('is-open'); });
    });
  }

  function renderModule(key) {
    const mod = MODULES[key];
    if (key === 'scst' || mod.db === false) { renderScstModule(key); return; }
    if (key === 'peralatan') { renderPeralatanModule(key); return; }
    const rows = (state.all && state.all[key]) || [];
    const stats = moduleStats(mod, rows);
    const filterField = mod.filterKey ? mod.fields.find(function (f) { return f.key === mod.filterKey; }) : null;
    const currentFilter = state.filter[key] || '';

    view.innerHTML =
      '<section class="page-head">' +
        '<div class="page-head-main">' +
          '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
          '<div class="title-row"><span class="page-icon tone-' + mod.tone + '">' + UI.icon(mod.icon) + '</span>' +
          '<div><h2>' + UI.esc(mod.title) + '</h2><p>' + UI.esc(mod.description) + '</p></div></div>' +
          (mod.note ? '<div class="note note--warn">' + UI.icon('alert') + '<span>' + UI.esc(mod.note) + '</span></div>' : '') +
          (!canSeePersonal() && mod.fields.some(function (f) { return f.personal; }) ? '<div class="note note--info">' + UI.icon('lock') + '<span>' + tr('mod.privacyNote', 'Medan peribadi (No. KP, telefon, e-mel, alamat) disembunyikan daripada akaun anda dan tidak dihantar oleh pelayan.') + '</span></div>' : '') +
        '</div>' +
        '<div class="page-head-actions">' +
          '<button class="btn btn-ghost" data-action="export" data-key="' + key + '" aria-label="' + UI.esc(tr('list.export', 'Eksport CSV')) + '">' + UI.icon('download') + '<span class="hide-sm">' + tr('list.export', 'Eksport CSV') + '</span></button>' +
          (canWrite() ? '<button class="btn btn-primary" data-action="new" data-key="' + key + '">' + UI.icon('plus') + tr('list.new', 'Rekod Baharu') + '</button>' : '') +
        '</div>' +
      '</section>' +

      '<section class="stat-strip">' + stats.map(function (s) {
        return '<article class="stat-chip">' +
          '<span class="stat-icon tone-' + s.tone + '">' + UI.icon(s.icon) + '</span>' +
          '<div><span>' + UI.esc(s.label) + '</span><strong>' + s.value + '</strong></div>' +
          '</article>';
      }).join('') + '</section>' +

      '<section class="card list-card">' +
        '<div class="list-toolbar">' +
          '<div class="search-box">' + UI.icon('search') +
            '<input type="search" data-action="search" data-key="' + key + '" placeholder="' + UI.esc(tr('list.searchPlaceholder', 'Cari {noun}...').replace('{noun}', mod.noun)) + '" value="' + UI.esc(state.search[key] || '') + '" aria-label="' + UI.esc(tr('list.searchAria', 'Cari rekod')) + '">' +
          '</div>' +
          (filterField ?
            '<select class="select-filter" data-filter="' + key + '" aria-label="' + UI.esc(tr('list.filterAria', 'Tapis mengikut {label}').replace('{label}', filterField.label)) + '">' +
              '<option value="">' + UI.esc(tr('list.filterAll', 'Semua {label}').replace('{label}', filterField.label)) + '</option>' +
              filterField.options.map(function (o) {
                return '<option value="' + UI.esc(o.value) + '"'+ (currentFilter === o.value ? ' selected' : '') + '>' + UI.esc(o.display) + '</option>';
              }).join('') +
            '</select>' : '') +
          '<span class="result-count" id="listCount"></span>' +
        '</div>' +
        '<div id="listRegion"></div>' +
      '</section>';

    renderList(key);
  }

  function moduleStats(mod, rows) {
    const out = [{ label: tr('stats.total', 'Jumlah {noun}').replace('{noun}', mod.noun), value: rows.length, icon: 'grid', tone: 'blue' }];
    if (mod.dateKey) {
      const mk = UI.monthKey(new Date());
      out.push({
        label: tr('stats.thisMonth', 'Bulan ini'),
        value: rows.filter(function (r) { return UI.monthKey(r[mod.dateKey]) === mk; }).length,
        icon: 'calendar',
        tone: 'teal'
      });
    }
    if (mod.key === 'peralatan') {
      const bad = rows.filter(function (r) { return r.keadaan === 'Rosak' || r.keadaan === 'Perlu Penyelenggaraan'; }).length;
      out.push({ label: tr('stats.attention', 'Perlu perhatian'), value: bad, icon: 'alert', tone: 'orange' });
      const good = rows.filter(function (r) { return r.keadaan === 'Baik'; }).length;
      out.push({ label: tr('stats.good', 'Keadaan baik'), value: good, icon: 'check', tone: 'green' });
    } else if (mod.key === 'organisasi') {
      const schools = new Set(rows.map(function (r) { return r.sekolah; }).filter(Boolean));
      const daerah = new Set(rows.map(function (r) { return r.daerah; }).filter(Boolean));
      out.push({ label: tr('stats.schoolsInvolved', 'Sekolah terlibat'), value: schools.size, icon: 'home', tone: 'teal' });
      out.push({ label: tr('stats.district', 'Daerah'), value: daerah.size, icon: 'route', tone: 'gold' });
    } else if (mod.key === 'pasukan') {
      out.push({ label: tr('stats.active', 'Aktif'), value: rows.filter(function (r) { return r.status === 'Aktif'; }).length, icon: 'check', tone: 'green' });
      const schools = new Set(rows.map(function (r) { return r.sekolah; }).filter(Boolean));
      out.push({ label: tr('stats.schools', 'Sekolah'), value: schools.size, icon: 'home', tone: 'teal' });
    } else if (mod.key === 'kunjungBantu') {
      out.push({ label: tr('stats.verified', 'Disahkan'), value: rows.filter(function (r) { return r.status === 'Disahkan'; }).length, icon: 'check', tone: 'green' });
      out.push({ label: tr('stats.draft', 'Draf'), value: rows.filter(function (r) { return r.status === 'Draf'; }).length, icon: 'edit', tone: 'gold' });
    } else if (mod.key === 'kontrak') {
      out.push({ label: tr('stats.active', 'Aktif'), value: rows.filter(function (r) { return /aktif/i.test(r.status); }).length, icon: 'check', tone: 'green' });
      out.push({ label: tr('stats.expired', 'Tamat'), value: rows.filter(function (r) { return /tamat/i.test(r.status); }).length, icon: 'alert', tone: 'orange' });
    } else {
      out.push({ label: tr('stats.completed', 'Selesai'), value: rows.filter(function (r) { return r.status === 'Selesai'; }).length, icon: 'check', tone: 'green' });
      out.push({ label: tr('stats.inProgress', 'Dalam tindakan'), value: rows.filter(function (r) { return r.status === 'Dalam Tindakan' || r.status === 'Sedang Berjalan'; }).length, icon: 'refresh', tone: 'orange' });
    }
    return out.slice(0, 4);
  }

  function byDateDesc(key) {
    return function (a, b) {
      const av = String(a[key] || '');
      const bv = String(b[key] || '');
      if (av === bv) return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      return bv.localeCompare(av);
    };
  }

  function filteredRows(key) {
    const mod = MODULES[key];
    let rows = ((state.all && state.all[key]) || []).slice();
    const q = String(state.search[key] || '').trim().toLowerCase();

    if (q) {
      rows = rows.filter(function (r) {
        return mod.searchKeys.some(function (k) {
          return String(r[k] || '').toLowerCase().indexOf(q) !== -1;
        });
      });
    }

    const filter = state.filter[key];
    if (filter && mod.filterKey) {
      rows = rows.filter(function (r) { return String(r[mod.filterKey] || '') === filter; });
    }

    if (mod.key === 'organisasi') {
      rows.sort(function (a, b) {
        const ai = ORG_ORDER.indexOf(a.jawatan);
        const bi = ORG_ORDER.indexOf(b.jawatan);
        if (ai !== bi) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
        const au = Number(a.urutan || 999);
        const bu = Number(b.urutan || 999);
        if (au !== bu) return au - bu;
        return String(a.nama || '').localeCompare(String(b.nama || ''));
      });
    } else if (mod.dateKey) {
      rows.sort(byDateDesc(mod.dateKey));
    } else {
      rows.sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    }
    return rows;
  }

  function renderList(key) {
    const region = document.getElementById('listRegion');
    if (!region) return;
    const mod = MODULES[key];
    const rows = filteredRows(key);
    const limit = state.limit[key] || 25;
    const shown = rows.slice(0, limit);
    const countEl = document.getElementById('listCount');
    if (countEl) countEl.textContent = countLabel('count.records', String(rows.length));

    if (!rows.length) {
      const hasFilter = Boolean(state.search[key] || state.filter[key]);
      region.innerHTML =
        '<div class="empty-state">' +
          '<span class="empty-icon">' + UI.icon(hasFilter ? 'search' : mod.icon) + '</span>' +
          '<h3>' + (hasFilter ? tr('list.empty.title', 'Tiada rekod sepadan')
            : tr('list.empty.none', 'Belum ada {noun}').replace('{noun}', UI.esc(mod.noun))) + '</h3>' +
          '<p>' + (hasFilter ? tr('list.empty.note', 'Cuba tukar carian atau tapisan anda.')
            : tr('list.empty.start', 'Mulakan dengan menambah rekod pertama untuk modul ini.')) + '</p>' +
          (hasFilter
            ? '<button class="btn btn-ghost" data-action="clear-filter" data-key="' + key + '">' + tr('list.clear', 'Kosongkan carian') + '</button>'
            : (canWrite() ? '<button class="btn btn-primary" data-action="new" data-key="' + key + '">' + UI.icon('plus') + tr('list.add', 'Tambah Rekod') + '</button>' : '')) +
        '</div>';
      return;
    }

    let markup = '';
    if (mod.view === 'org') {
      markup = orgMarkup(shown);
    } else {
      markup = tableMarkup(mod, shown) + mobileCardsMarkup(mod, shown);
    }

    if (rows.length > shown.length) {
      markup += '<div class="load-more-wrap"><button class="btn btn-ghost" data-action="more" data-key="' + key + '">' + tr('list.loadMore', 'Muat lagi ({n})').replace('{n}', String(rows.length - shown.length)) + '</button></div>';
    }
    region.innerHTML = markup;
  }

  function tableMarkup(mod, rows) {
    return '<div class="table-wrap"><table class="data-table">' +
      '<thead><tr>' +
      visibleCols(mod).map(function (col) {
        const f = mod.fields.find(function (x) { return x.key === col; });
        return '<th>' + UI.esc(f ? f.label : col) + '</th>';
      }).join('') +
      '<th class="th-actions"><span class="sr-only">' + tr('list.actions', 'Tindakan') + '</span></th>' +
      '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr class="row-click" data-row data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" tabindex="0">' +
          visibleCols(mod).map(function (col) {
            const f = mod.fields.find(function (x) { return x.key === col; });
            return '<td>' + cellValue(f || { key: col }, r) + '</td>';
          }).join('') +
          '<td class="cell-actions">' +
            '<button class="icon-btn icon-btn--sm" data-action="detail" data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" aria-label="' + UI.esc(tr('list.viewDetails', 'Lihat butiran')) + '" title="' + UI.esc(tr('list.view', 'Lihat')) + '">' + UI.icon('search') + '</button>' +
            (canWrite() ? '<button class="icon-btn icon-btn--sm" data-action="edit" data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" aria-label="' + UI.esc(tr('list.editAria', 'Sunting rekod')) + '" title="' + UI.esc(tr('list.edit', 'Sunting')) + '">' + UI.icon('edit') + '</button>' : '') +
          '</td>' +
          '</tr>';
      }).join('') +
      '</tbody></table></div>';
  }

  function mobileCardsMarkup(mod, rows) {
    return '<div class="record-cards">' + rows.map(function (r) {
      const cols = visibleCols(mod).slice(1, 4);
      return '<article class="record-card" data-row data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" tabindex="0">' +
        '<div class="record-top"><span class="record-date">' + UI.icon('calendar') + UI.fmtDate(r[mod.dateKey] || r.createdAt, 'short') + '</span>' +
          (r.status ? UI.badge(r.status) : r.keadaan ? UI.badge(r.keadaan) : '') + '</div>' +
        '<h3>' + UI.esc(recordTitle(mod, r)) + '</h3>' +
        '<p class="record-sub">' + UI.esc(r.jenisPergerakan || r.jenisKhidmat || r.jenisPeralatan || r.jawatan || r.daerah || '') + '</p>' +
        '<dl class="record-meta">' + cols.map(function (col) {
          const f = mod.fields.find(function (x) { return x.key === col; });
          if (!f) return '';
          const v = r[col];
          if (!v) return '';
          return '<div><dt>' + UI.esc(f.label) + '</dt><dd>' + cellValue(f, r) + '</dd></div>';
        }).join('') + '</dl>' +
        '<div class="record-actions">' +
          '<button class="btn btn-ghost btn-sm" data-action="detail" data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '">' + tr('list.view', 'Lihat') + '</button>' +
          (canWrite() ? '<button class="icon-btn icon-btn--sm" data-action="edit" data-key="' + mod.key + '" data-id="' + UI.esc(r.id) + '" aria-label="' + UI.esc(tr('list.edit', 'Sunting')) + '">' + UI.icon('edit') + '</button>' : '') +
        '</div>' +
        '</article>';
    }).join('') + '</div>';
  }

  function cellValue(field, row) {
    const v = row[field.key];
    if (v === undefined || v === null || v === '') return '<span class="muted">—</span>';
    if (field.type === 'date') return UI.fmtDate(v);
    if (field.key === 'status' || field.key === 'keadaan') return UI.badge(v, optionDisplay(field, v));
    if (field.type === 'select') return UI.esc(optionDisplay(field, v));
    if (field.key === 'skor') return UI.esc(v) + '%';
    if (field.key === 'tempohJam') return UI.esc(v) + ' ' + tr('unit.hours', 'jam');
    return UI.esc(v);
  }

  function recordTitle(mod, row) {
    if (row.nama) return row.nama;
    if (row.sekolah) return row.sekolah;
    const first = mod.listCols[0];
    return row[first] || tr('list.record', 'Rekod');
  }

  function orgMarkup(rows) {
    const groups = {};
    rows.forEach(function (r) {
      const j = r.jawatan || tr('role.member', 'Ahli');
      (groups[j] = groups[j] || []).push(r);
    });
    const order = ORG_ORDER.filter(function (j) { return groups[j] && groups[j].length; });
    Object.keys(groups).forEach(function (j) {
      if (order.indexOf(j) < 0) order.push(j);
    });

    return '<div class="org-view">' + order.map(function (jawatan) {
      const isLead = ['Pengerusi', 'Timbalan Pengerusi', 'Setiausaha'].indexOf(jawatan) >= 0;
      return '<section class="org-group">' +
        '<div class="org-group-head"><h3>' + UI.esc(jawatan) + '</h3><span>' + tr('org.members', '{n} ahli').replace('{n}', String(groups[jawatan].length)) + '</span></div>' +
        '<div class="org-grid' + (isLead ? ' org-grid--lead' : '') + '">' +
          groups[jawatan].map(function (r) {
            const tel = String(r.noTelefon || '').replace(/[^\d+]/g, '');
            return '<article class="org-card' + (isLead ? ' is-lead' : '') + '" data-row data-key="organisasi" data-id="' + UI.esc(r.id) + '" tabindex="0">' +
              '<div class="org-avatar">' + UI.esc(UI.initials(r.nama)) + '</div>' +
              '<div class="org-info">' +
                '<h4>' + UI.esc(r.nama) + '</h4>' +
                '<span class="org-role">' + UI.esc(r.jawatan) + '</span>' +
                '<p>' + UI.esc(r.sekolah || '') + (r.daerah ? ' · ' + UI.esc(r.daerah) : '') + '</p>' +
                '<div class="org-links">' +
                  (tel ? '<a href="tel:' + UI.esc(tel) + '" aria-label="' + UI.esc(tr('org.phoneAria', 'Telefon {name}').replace('{name}', UI.esc(r.nama))) + '">' + UI.icon('phone') + UI.esc(r.noTelefon) + '</a>' : '') +
                  (r.emel ? '<a href="mailto:' + UI.esc(r.emel) + '" aria-label="' + UI.esc(tr('org.emailAria', 'E-mel {name}').replace('{name}', UI.esc(r.nama))) + '">' + UI.icon('mail') + UI.esc(r.emel) + '</a>' : '') +
                '</div>' +
              '</div>' +
              (canWrite() ? '<button class="icon-btn icon-btn--sm org-edit" data-action="edit" data-key="organisasi" data-id="' + UI.esc(r.id) + '" aria-label="' + UI.esc(tr('org.editAria', 'Sunting {name}').replace('{name}', UI.esc(r.nama))) + '">' + UI.icon('edit') + '</button>' : '') +
              '</article>';
          }).join('') +
        '</div>' +
      '</section>';
    }).join('') + '</div>';
  }

  /* ============================================================ sekolah */

  function normSchool(value) {
    return String(value || '').trim().toUpperCase().replace(/\s+/g, ' ');
  }

  function findSchool(kodOrName) {
    const key = normSchool(kodOrName);
    if (!key) return null;
    return scstSchools().find(function (s) {
      return normSchool(s.kodSekolah) === key || normSchool(s.namaSekolah) === key;
    }) || null;
  }

  function inSchool(row, kod, nama) {
    if (!row) return false;
    if (kod && normSchool(row.kodSekolah) === normSchool(kod)) return true;
    return Boolean(nama) && normSchool(row.sekolah) === normSchool(nama);
  }

  function statChip(label, value, iconName, tone) {
    return '<article class="stat-chip">' +
      '<span class="stat-icon tone-' + tone + '">' + UI.icon(iconName) + '</span>' +
      '<div><span>' + UI.esc(label) + '</span><strong>' + UI.esc(String(value)) + '</strong></div>' +
      '</article>';
  }

  function schoolRowButton(key, row, title, meta, status) {
    return '<button type="button" class="school-row" data-action="detail" data-key="' + key + '" data-id="' + UI.esc(row.id) + '">' +
      '<span class="school-row-main"><strong>' + UI.esc(title) + '</strong><small>' + UI.esc(meta || '') + '</small></span>' +
      (status ? UI.badge(status) : '') +
      '</button>';
  }

  // Profil sekolah: satu paparan yang menyatukan modul yang selama ini
  // berasingan, dicantumkan melalui kod sekolah (atau nama sekolah).
  function renderSchool(kodOrName) {
    const all = state.all || {};
    const known = findSchool(kodOrName);
    const kod = known ? known.kodSekolah : String(kodOrName || '').toUpperCase();
    const nama = known ? known.namaSekolah : '';

    const peralatan = (all.peralatan || []).filter(function (r) { return inSchool(r, kod, nama); });
    const pergerakan = (all.pergerakan || []).filter(function (r) { return inSchool(r, kod, nama); });
    const kunjung = (all.kunjungBantu || []).filter(function (r) { return inSchool(r, kod, nama); });
    const pasukan = (all.pasukan || []).filter(function (r) { return inSchool(r, kod, nama); });
    const organisasi = (all.organisasi || []).filter(function (r) { return inSchool(r, kod, nama); });

    if (!known && !peralatan.length && !pergerakan.length && !kunjung.length && !pasukan.length && !organisasi.length) {
      view.innerHTML =
        '<section class="page-head">' +
          '<div class="page-head-main">' +
            '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
            '<div class="title-row"><span class="page-icon tone-slate">' + UI.icon('home') + '</span>' +
            '<div><h2>' + tr('school.notFound.title', 'Sekolah tidak dijumpai') + '</h2><p>' + tr('school.notFound.desc', 'Tiada rekod untuk') + ' <strong>' + UI.esc(kod) + '</strong>.</p></div></div>' +
          '</div>' +
        '</section>' +
        '<div class="empty-state">' + UI.icon('search') + '<h3>' + tr('school.empty.title', 'Tiada data sekolah') + '</h3>' +
        '<p>' + tr('school.empty.note', 'Kod atau nama ini tiada dalam senarai sekolah daerah dan tiada rekod menggunakannya.') + '</p>' +
        '<a class="btn btn-ghost" href="#/m/scst">' + tr('school.empty.link', 'Senarai sekolah SCST') + '</a></div>';
      return;
    }

    const title = nama || (peralatan[0] && peralatan[0].sekolah) || (pergerakan[0] && pergerakan[0].sekolah) || (kunjung[0] && kunjung[0].sekolah) || String(kodOrName || tr('page.school', 'Sekolah'));
    const daerah = (peralatan[0] && peralatan[0].daerah) || (pasukan[0] && pasukan[0].daerah) || 'Selangau';
    const summary = peralatanSummary(peralatan);
    const tahun = String(new Date().getFullYear());
    const tahunMoves = pergerakan.filter(function (r) { return String(r.tarikh || '').slice(0, 4) === tahun; }).length;
    const disahkan = kunjung.filter(function (r) { return r.status === 'Disahkan'; }).length;

    const fasaList = [];
    peralatan.forEach(function (r) { if (r.fasa && fasaList.indexOf(r.fasa) < 0) fasaList.push(r.fasa); });
    const contracts = (all.kontrak && all.kontrak.length ? all.kontrak : (APP_CONFIG.ictContracts || []))
      .filter(function (c) { return fasaList.indexOf(c.fasa || c.phase) >= 0; });

    const equipmentRows = peralatan.slice().sort(function (a, b) {
      const byFasa = String(a.fasa || '').localeCompare(String(b.fasa || ''));
      if (byFasa !== 0) return byFasa;
      return String(a.jenisPeralatan || '').localeCompare(String(b.jenisPeralatan || ''));
    });
    const shownEquipment = equipmentRows.slice(0, 40);
    const kunjungRows = kunjung.slice().sort(byDateDesc('tarikh')).slice(0, 6);

    view.innerHTML =
      '<section class="page-head">' +
        '<div class="page-head-main">' +
          '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
          '<div class="title-row"><span class="page-icon tone-blue">' + UI.icon('home') + '</span>' +
            '<div><h2>' + UI.esc(title) + '</h2>' +
            '<p class="school-head-meta"><span class="badge badge--neutral">' + UI.esc(kod || tr('school.code.none', 'Tanpa kod')) + '</span>' +
            '<span>' + tr('school.district', 'Daerah {name}').replace('{name}', UI.esc(daerah)) + '</span></p></div>' +
          '</div>' +
        '</div>' +
        '<div class="page-head-actions">' +
          '<a class="btn btn-ghost" href="' + UI.esc(scstDefaultUrl(kod)) + '" target="_blank" rel="noopener noreferrer">' + UI.icon('external') + tr('school.openScst', 'Buka SCST') + '</a>' +
          (canWrite() ? '<button class="btn btn-primary" data-action="new" data-key="pergerakan" data-preset-kod="' + UI.esc(kod) + '" data-preset-sekolah="' + UI.esc(title) + '">' + UI.icon('plus') + tr('school.newMovement', 'Rekod Pergerakan') + '</button>' : '') +
        '</div>' +
      '</section>' +

      '<section class="stat-strip">' +
        statChip(tr('school.stat.units', 'Unit peralatan'), summary.totalCount, 'device', 'blue') +
        statChip(tr('school.stat.equipment', 'Rekod peralatan'), peralatan.length, 'clipboard', 'indigo') +
        statChip(tr('school.stat.movements', 'Pergerakan {year}').replace('{year}', tahun), tahunMoves, 'route', 'gold') +
        statChip(tr('school.stat.verified', 'Kunjung disahkan'), disahkan + ' / ' + kunjung.length, 'check', 'green') +
      '</section>' +

      '<div class="school-grid">' +
        '<section class="card list-card">' +
          '<div class="card-head"><div><span class="eyebrow">' + tr('school.inventory.eyebrow', 'Inventori') + '</span><h3>' + tr('school.inventory.title', 'Peralatan ICT') + '</h3></div>' +
          '<a class="link-more" href="#/m/peralatan">' + tr('school.fullModule', 'Modul penuh') + ' ' + UI.icon('chevron') + '</a></div>' +
          (peralatan.length
            ? ('<div class="card-body school-badges">' + summary.typeEntries.map(function (e) {
                return '<span class="badge badge--neutral">' + e[1] + ' ' + UI.esc(e[0]) + '</span>';
              }).join('') + '</div>' +
              '<div class="table-wrap"><table class="data-table"><thead><tr>' +
              '<th>' + tr('school.table.type', 'Jenis') + '</th><th>' + tr('school.table.brandModel', 'Jenama / Model') + '</th><th>' + tr('school.table.units', 'Unit') + '</th><th>' + tr('school.table.condition', 'Keadaan') + '</th><th>' + tr('school.table.location', 'Lokasi') + '</th>' +
              '</tr></thead><tbody>' +
              shownEquipment.map(function (r) {
                return '<tr class="row-click" data-row data-key="peralatan" data-id="' + UI.esc(r.id) + '" tabindex="0">' +
                  '<td>' + UI.esc(r.jenisPeralatan || '—') + '</td>' +
                  '<td>' + UI.esc([r.jenama, r.model].filter(Boolean).join(' · ') || '—') + '</td>' +
                  '<td>' + peralatanQty(r) + '</td>' +
                  '<td>' + UI.badge(r.keadaan || 'Baik') + '</td>' +
                  '<td>' + UI.esc(r.lokasi || '—') + '</td>' +
                '</tr>';
              }).join('') +
              '</tbody></table></div>' +
              (equipmentRows.length > shownEquipment.length
                ? '<div class="card-body"><p class="hint">' + tr('school.hint.shown', 'Menunjukkan {shown} daripada {total} rekod. Buka modul untuk senarai penuh.')
                  .replace('{shown}', String(shownEquipment.length)).replace('{total}', String(equipmentRows.length)) + '</p></div>'
                : ''))
            : '<div class="card-body"><p class="muted">' + tr('school.noEquipment', 'Tiada rekod peralatan untuk sekolah ini.') + '</p></div>') +
        '</section>' +

        '<section class="card recent-card">' +
          '<div class="card-head"><div><span class="eyebrow">' + tr('school.moves.eyebrow', 'Aktiviti') + '</span><h3>' + tr('school.moves.title', 'Pergerakan') + '</h3></div>' +
          '<a class="link-more" href="#/m/pergerakan">' + tr('school.fullModule', 'Modul penuh') + ' ' + UI.icon('chevron') + '</a></div>' +
          '<div class="recent-list">' +
          (pergerakan.length
            ? recentMarkup(pergerakan)
            : '<div class="recent-empty">' + UI.icon('route') + '<p>' + tr('school.moves.empty', 'Tiada pergerakan direkod untuk sekolah ini.') + '</p></div>') +
          '</div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><div><span class="eyebrow">' + tr('school.kunjung.eyebrow', 'Pelaporan') + '</span><h3>' + tr('school.kunjung.title', 'Kunjung Bantu') + '</h3></div>' +
          '<a class="link-more" href="#/m/kunjungBantu">' + tr('school.fullModule', 'Modul penuh') + ' ' + UI.icon('chevron') + '</a></div>' +
          '<div class="card-body"><div class="school-card-list">' +
          (kunjungRows.length
            ? kunjungRows.map(function (r) {
                return schoolRowButton('kunjungBantu', r, UI.fmtDate(r.tarikh), String(r.dapatan || r.tujuan || tr('school.kunjung.fallback', 'Laporan kunjung bantu')).slice(0, 120), r.status);
              }).join('')
            : '<p class="muted">' + tr('school.kunjung.empty', 'Tiada laporan kunjung bantu untuk sekolah ini.') + '</p>') +
          '</div></div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><div><span class="eyebrow">' + tr('school.team.eyebrow', 'Pasukan') + '</span><h3>' + tr('school.team.title', 'Anggota & organisasi') + '</h3></div>' +
          '<a class="link-more" href="#/m/pasukan">' + tr('school.fullModule', 'Modul penuh') + ' ' + UI.icon('chevron') + '</a></div>' +
          '<div class="card-body"><div class="school-card-list">' +
          (organisasi.length || pasukan.length
            ? organisasi.map(function (r) {
                return schoolRowButton('organisasi', r, r.nama || tr('school.name.none', 'Tanpa nama'), r.jawatan || '');
              }).join('') +
              pasukan.map(function (r) {
                const tel = (canSeePersonal() && r.noTelefon) ? ' · ' + r.noTelefon : '';
                return schoolRowButton('pasukan', r, r.nama || tr('school.name.none', 'Tanpa nama'), (r.jawatan || '') + tel, r.status);
              }).join('')
            : '<p class="muted">' + tr('school.team.empty', 'Tiada anggota pasukan atau organisasi direkod untuk sekolah ini.') + '</p>') +
          '</div></div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><div><span class="eyebrow">' + tr('school.contract.eyebrow', 'Rujukan') + '</span><h3>' + tr('school.contract.title', 'Kontrak berkaitan') + '</h3></div>' +
          '<a class="link-more" href="#/m/kontrak">' + tr('school.fullModule', 'Modul penuh') + ' ' + UI.icon('chevron') + '</a></div>' +
          '<div class="card-body"><div class="school-card-list">' +
          (contracts.length
            ? contracts.map(function (c) {
                return '<div class="school-row"><span class="school-row-main"><strong>' + UI.esc(c.fasa || c.phase || '—') + '</strong>' +
                  '<small>' + UI.esc(c.vendor || '') + ' · ' + tr('school.contract.ends', 'Tamat {date}').replace('{date}', UI.esc(c.end || '—')) + '</small></span>' +
                  UI.badge(c.status || '') + '</div>';
              }).join('')
            : '<p class="muted">' + tr('school.contract.empty', 'Tiada kontrak sepadan dengan fasa peralatan sekolah ini.') + '</p>') +
          '</div></div>' +
        '</section>' +
      '</div>';
  }

  /* ============================================================== detail */

  function openDetail(key, id) {
    const mod = MODULES[key];
    const rows = (state.all && state.all[key]) || [];
    const row = rows.find(function (r) { return String(r.id) === String(id); });
    if (!row) {
      UI.toast(tr('form.detail.notFound', 'Rekod tidak dijumpai. Muat semula data.'), 'error');
      return;
    }
    activeDetail = { key: key, id: id };

    const statusField = mod.fields.find(function (f) { return f.key === 'status'; }) ||
      mod.fields.find(function (f) { return f.key === 'keadaan'; });
    const statusValue = statusField ? row[statusField.key] : '';

    const body = visibleFields(mod).map(function (f) {
      return '<div class="detail-field' + (f.wide ? ' detail-field--wide' : '') + '">' +
        '<dt>' + UI.esc(f.label) + '</dt>' +
        '<dd>' + detailValue(f, row) + '</dd>' +
        '</div>';
    }).join('');

    UI.openModal(
      '<div class="modal modal--lg" role="dialog" aria-modal="true" aria-labelledby="detailTitle">' +
        '<div class="modal-head">' +
          '<div class="modal-title-wrap">' +
            '<span class="page-icon tone-' + mod.tone + '">' + UI.icon(mod.icon) + '</span>' +
            '<div><span class="eyebrow">' + UI.esc(mod.short) + '</span><h2 id="detailTitle">' + UI.esc(recordTitle(mod, row)) + '</h2>' +
            '<div class="modal-sub">' + (statusValue ? UI.badge(statusValue) : '') +
            '<span>' + UI.esc(row.sekolah && row.nama ? row.sekolah : (row.daerah || mod.noun)) + '</span></div></div>' +
          '</div>' +
          '<button class="icon-btn" data-close="modal" aria-label="' + UI.esc(tr('form.close', 'Tutup')) + '">' + UI.icon('x') + '</button>' +
        '</div>' +
        '<div class="modal-body">' +
          '<dl class="detail-grid">' + body + '</dl>' +
          '<div class="detail-meta">' +
            '<span>' + tr('form.detail.recorded', 'Direkod {date}').replace('{date}', UI.fmtDateTime(row.createdAt)) + '</span>' +
            '<span>' + tr('form.detail.updated', 'Dikemas kini {date}').replace('{date}', UI.fmtDateTime(row.updatedAt)) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="modal-foot">' +
          (canWrite() ? '<button class="btn btn-danger-ghost" data-detail-action="delete">' + UI.icon('trash') + tr('form.delete', 'Padam') + '</button>' : '<span></span>') +
          '<div class="foot-right">' +
            ((row.kodSekolah || row.sekolah) ? '<a class="btn btn-ghost" href="#/s/' + encodeURIComponent(row.kodSekolah || row.sekolah) + '">' + UI.icon('home') + tr('peralatan.schoolProfile', 'Profil sekolah') + '</a>' : '') +
            '<button class="btn btn-ghost" data-close="modal">' + tr('form.close', 'Tutup') + '</button>' +
            (canWrite() ? '<button class="btn btn-primary" data-detail-action="edit">' + UI.icon('edit') + tr('form.edit.title', 'Sunting Rekod') + '</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>'
    );

    const root = document.getElementById('modal-root');
    const editBtn = root.querySelector('[data-detail-action="edit"]');
    const delBtn = root.querySelector('[data-detail-action="delete"]');
    if (editBtn) editBtn.addEventListener('click', function () { UI.closeModal(); openForm(key, id); });
    if (delBtn) delBtn.addEventListener('click', function () { deleteRecord(key, id); });
  }

  function detailValue(field, row) {
    const v = row[field.key];
    if (v === undefined || v === null || v === '') return '<span class="muted">—</span>';
    if (field.key === 'status' || field.key === 'keadaan') return UI.badge(v, optionDisplay(field, v));
    if (field.type === 'select') return UI.esc(optionDisplay(field, v));
    if (field.type === 'file') return attachmentsDetail(v);
    if (field.type === 'date') return UI.fmtDate(v, 'long');
    if (field.type === 'email') return '<a href="mailto:' + UI.esc(v) + '">' + UI.esc(v) + '</a>';
    if (field.type === 'tel') {
      const tel = String(v).replace(/[^\d+]/g, '');
      return '<a href="tel:' + UI.esc(tel) + '">' + UI.esc(v) + '</a>';
    }
    if (field.type === 'url') {
      const href = UI.safeHref(v);
      return href ? '<a href="' + UI.esc(href) + '" target="_blank" rel="noopener noreferrer">' + UI.esc(href) + '</a>' : UI.esc(v);
    }
    if (field.key === 'skor') return UI.esc(v) + '%';
    if (field.key === 'tempohJam') return UI.esc(v) + ' ' + tr('unit.hours', 'jam');
    if (field.key === 'bilangan') return countLabel('count.units', UI.esc(v));
    if (field.type === 'textarea') return '<span class="pre-line">' + UI.esc(v) + '</span>';
    return UI.esc(v);
  }

  /* ================================================================ form */

  const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
  const ATTACHMENT_EXT = /\.(pdf|docx?|jpe?g|png|webp|gif)$/i;

  function parseAttachments(value) {
    if (Array.isArray(value)) return value.filter(function (a) { return a && a.url; });
    const s = String(value || '').trim();
    if (!s) return [];
    if (s.charAt(0) === '[') {
      try {
        const list = JSON.parse(s);
        return Array.isArray(list) ? list.filter(function (a) { return a && a.url; }) : [];
      } catch (e) {
        return [];
      }
    }
    if (/^https?:\/\//i.test(s)) return [{ name: tr('form.attachment.linkName', 'Pautan lampiran'), url: s }];
    return [];
  }

  function attachmentsDetail(value) {
    const items = parseAttachments(value);
    if (!items.length) return '<span class="muted">—</span>';
    return '<ul class="attach-list">' + items.map(function (a) {
      const href = UI.safeHref(a.url);
      return '<li>' + (href
        ? '<a href="' + UI.esc(href) + '" target="_blank" rel="noopener noreferrer">' + UI.esc(a.name || tr('form.attachment.default', 'Lampiran')) + '</a>'
        : UI.esc(a.name || tr('form.attachment.default', 'Lampiran'))) + '</li>';
    }).join('') + '</ul>';
  }

  function formatBytes(n) {
    if (!n) return '';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(n / 1024)) + ' KB';
  }

  function attachmentError(file) {
    if (!ATTACHMENT_EXT.test(file.name || '')) {
      return tr('form.attachment.badType', 'Jenis fail "{name}" tidak disokong. Gunakan PDF, Word atau gambar.').replace('{name}', String(file.name || ''));
    }
    if (file.size > ATTACHMENT_MAX_BYTES) {
      return tr('form.attachment.tooBig', 'Fail "{name}" melebihi 10 MB.').replace('{name}', String(file.name || ''));
    }
    return '';
  }

  function defaultsFor(mod) {
    const out = {};
    mod.fields.forEach(function (f) {
      out[f.key] = '';
      if (f.type === 'date' && f.key === 'tarikh') out[f.key] = UI.todayISO();
      if (f.type === 'date' && f.key === 'tarikhSemakan') out[f.key] = UI.todayISO();
      if (f.key === 'tahun') out[f.key] = String(new Date().getFullYear());
      if (f.key === 'status') out[f.key] = DEFAULT_STATUS[mod.key] || (f.options && f.options[0] ? f.options[0].value : '');
      if (f.key === 'keadaan') out[f.key] = 'Baik';
      if (f.key === 'daerah') out[f.key] = 'Selangau';
      if (f.key === 'urutan') {
        const rows = (state.all && state.all[mod.key]) || [];
        out[f.key] = String(rows.length + 1);
        if (mod.key === 'organisasi') {
          const max = rows.reduce(function (m, r) { return Math.max(m, Number(r.urutan) || 0); }, 0);
          out[f.key] = String(max + 1);
        }
      }
    });
    return out;
  }

  function schoolList() {
    return scstSchools();
  }

  function schoolByName(name) {
    const n = String(name || '').trim().toLowerCase();
    if (!n) return null;
    return schoolList().find(function (s) { return String(s.namaSekolah || '').trim().toLowerCase() === n; }) || null;
  }

  function schoolDatalistMarkup(id) {
    const list = schoolList();
    if (id === 'schools') {
      return '<datalist id="dl_schools">' + list.map(function (s) {
        return '<option value="' + UI.esc(s.namaSekolah) + '" label="' + UI.esc(s.kodSekolah) + '"></option>';
      }).join('') + '</datalist>';
    }
    if (id === 'schoolCodes') {
      return '<datalist id="dl_schoolCodes">' + list.map(function (s) {
        return '<option value="' + UI.esc(s.kodSekolah) + '"></option>';
      }).join('') + '</datalist>';
    }
    return '';
  }

  function fieldMarkup(f, value) {
    const id = 'f_' + f.key;
    const req = f.required ? ' required aria-required="true"' : '';
    const requiredMark = f.required ? '<span class="req" aria-hidden="true">*</span>' : '';
    let control = '';
    let extra = '';

    if (f.type === 'file') {
      control = '<div class="file-list" data-file-list="' + f.key + '"></div>' +
        '<label class="btn btn-ghost btn-sm file-pick">' + UI.icon('upload') + tr('form.attachment.add', 'Tambah fail') +
        '<input class="sr-only" id="' + id + '" type="file" data-file-input="' + f.key + '" accept="' + UI.esc(f.accept || '') + '" multiple>' +
        '</label>' +
        '<p class="hint">' + tr('form.attachment.hint', 'PDF, Word atau gambar. Maks 10 MB setiap fail.') + '</p>';
    } else if (f.type === 'textarea') {
      control = '<textarea id="' + id + '" name="' + f.key + '" rows="3" placeholder="' +
        UI.esc(f.placeholder || '') + '"' + req + '>' + UI.esc(value) + '</textarea>';
    } else if (f.type === 'select') {
      control = '<select id="' + id + '" name="' + f.key + '"' + req + '>' +
        '<option value="">' + UI.esc(tr('form.select.placeholder', '— Pilih —')) + '</option>' +
        f.options.map(function (o) {
          return '<option value="' + UI.esc(o.value) + '"'+ (String(value) === o.value ? ' selected' : '') + '>' + UI.esc(o.display) + '</option>';
        }).join('') +
        '</select>';
    } else {
      const attrs = [];
      if (f.min !== undefined) attrs.push('min="' + f.min + '"');
      if (f.max !== undefined) attrs.push('max="' + f.max + '"');
      if (f.step !== undefined) attrs.push('step="' + f.step + '"');
      if (f.placeholder) attrs.push('placeholder="' + UI.esc(f.placeholder) + '"');
      if (f.type === 'tel') attrs.push('inputmode="tel" autocomplete="tel"');
      if (f.type === 'email') attrs.push('inputmode="email" autocomplete="email"');
      if (f.type === 'url') attrs.push('inputmode="url"');
      if (f.list) attrs.push('list="dl_' + UI.esc(f.list) + '"');
      if (f.readonly) attrs.push('readonly tabindex="-1" aria-readonly="true"');
      if (f.list === 'schools') attrs.push('autocomplete="off"');
      control = '<input id="' + id + '" name="' + f.key + '" type="' + f.type + '" value="' + UI.esc(value) + '"' + req + ' ' + attrs.join(' ') + '>';
      if (f.list) extra = schoolDatalistMarkup(f.list);
    }

    return '<div class="field' + (f.wide ? ' field--wide' : '') + '" data-field="' + f.key + '">' +
      '<label for="' + id + '">' + UI.esc(f.label) + requiredMark + '</label>' +
      control + extra +
      '<p class="field-error" id="err_' + f.key + '" hidden></p>' +
      '</div>';
  }

  function validateField(f, value) {
    const v = String(value || '').trim();
    if (f.required && !v) return tr('validate.required', 'Medan ini wajib diisi.');
    if (!v) return '';
    if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return tr('validate.email', 'Format e-mel tidak sah.');
    if (f.type === 'tel' && !/^[+()\d\s-]{7,20}$/.test(v)) return tr('validate.tel', 'Format nombor telefon tidak sah.');
    if (f.type === 'url' && !/^https?:\/\/\S+$/i.test(v)) return tr('validate.url', 'Sertakan URL lengkap bermula dengan https://');
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return tr('validate.date', 'Tarikh tidak sah.');
    if (f.type === 'number') {
      const n = Number(v);
      if (isNaN(n)) return tr('validate.number', 'Masukkan nombor yang sah.');
      if (f.min !== undefined && n < Number(f.min)) return tr('validate.min', 'Nilai minimum ialah {n}.').replace('{n}', String(f.min));
      if (f.max !== undefined && n > Number(f.max)) return tr('validate.max', 'Nilai maksimum ialah {n}.').replace('{n}', String(f.max));
    }
    return '';
  }

  function openForm(key, id, preset) {
    if (!canWrite()) {
      UI.toast(tr('form.readonly', 'Akaun anda hanya boleh membaca data. Hubungi pentadbir untuk akses tulis.'), 'error', 5200);
      return;
    }
    const mod = MODULES[key];
    const existing = id ? ((state.all && state.all[key]) || []).find(function (r) { return String(r.id) === String(id); }) : null;
    if (id && !existing) {
      UI.toast(tr('form.notFound', 'Rekod tidak dijumpai.'), 'error');
      return;
    }
    const row = existing || Object.assign(defaultsFor(mod), preset && typeof preset === 'object' ? preset : {});
    // Nilai updatedAt semasa borang dibuka: pelayan menolak simpanan jika rekod
    // telah diubah oleh pengguna lain sejak itu, supaya suntingan tidak hilang.
    const loadedUpdatedAt = existing ? existing.updatedAt : '';
    const fileFields = visibleFields(mod).filter(function (f) { return f.type === 'file'; });
    const files = {};
    fileFields.forEach(function (f) {
      files[f.key] = parseAttachments(row[f.key]).map(function (a) { return Object.assign({}, a); });
    });
    const content =
      '<form id="recordForm" novalidate>' +
        '<div class="form-grid">' + visibleFields(mod).map(function (f) { return fieldMarkup(f, row[f.key]); }).join('') + '</div>' +
      '</form>';

    const footer =
      '<button class="btn btn-ghost" data-close="panel" type="button">' + tr('form.cancel', 'Batal') + '</button>' +
      '<button class="btn btn-primary" type="submit" form="recordForm" id="saveBtn">' + UI.icon('check')
        + (id ? tr('form.save', 'Simpan Perubahan') : tr('form.saveNew', 'Simpan Rekod')) + '</button>';

    UI.openPanel({
      title: id ? tr('form.edit.title', 'Sunting Rekod') : tr('form.new.title', 'Rekod Baharu'),
      eyebrow: mod.short,
      subtitle: id
        ? tr('form.edit.subtitle', 'Kemas kini maklumat {noun}.').replace('{noun}', mod.noun)
        : tr('form.new.subtitle', 'Isi maklumat {noun}. Medan bertanda * wajib diisi.').replace('{noun}', mod.noun),
      wide: true,
      content: content,
      footer: footer,
      onMount: function (root) {
        const form = root.querySelector('#recordForm');
        const saveBtn = root.querySelector('#saveBtn');

        const renderFiles = function () {
          fileFields.forEach(function (f) {
            const list = form.querySelector('[data-file-list="' + f.key + '"]');
            if (!list) return;
            const items = files[f.key];
            list.innerHTML = items.length ? items.map(function (a, i) {
              const href = UI.safeHref(a.url);
              return '<div class="file-item' + (a.pending ? ' is-pending' : '') + '">' +
                '<span class="file-name">' + UI.esc(a.name) + '</span>' +
                '<span class="file-meta">' + (a.pending ? tr('form.attachment.pending', 'Belum dimuat naik') : UI.esc(formatBytes(a.size))) + '</span>' +
                (href ? '<a class="icon-btn icon-btn--sm" href="' + UI.esc(href) + '" target="_blank" rel="noopener noreferrer" aria-label="' + UI.esc(tr('form.attachment.openAria', 'Buka {name}').replace('{name}', UI.esc(a.name))) + '">' + UI.icon('external') + '</a>' : '') +
                '<button class="icon-btn icon-btn--sm" type="button" data-file-remove="' + f.key + '" data-index="' + i + '" aria-label="' + UI.esc(tr('form.attachment.removeAria', 'Buang {name}').replace('{name}', UI.esc(a.name))) + '">' + UI.icon('x') + '</button>' +
                '</div>';
            }).join('') : '<p class="muted file-empty">' + tr('form.attachment.empty', 'Tiada lampiran.') + '</p>';
          });
        };
        renderFiles();

        form.addEventListener('change', function (event) {
          const input = event.target;
          const key = input && input.dataset ? input.dataset.fileInput : '';
          if (!key) return;
          Array.from(input.files || []).forEach(function (file) {
            const error = attachmentError(file);
            if (error) {
              UI.toast(error, 'error', 5200);
              return;
            }
            files[key].push({ name: file.name, size: file.size, mime: file.type, file: file, pending: true });
          });
          input.value = '';
          renderFiles();
        });

        form.addEventListener('click', function (event) {
          const btn = event.target.closest('[data-file-remove]');
          if (!btn) return;
          files[btn.dataset.fileRemove].splice(Number(btn.dataset.index), 1);
          renderFiles();
        });

        form.addEventListener('submit', async function (event) {
          event.preventDefault();
          let valid = true;
          let firstInvalid = null;
          const data = {};

          visibleFields(mod).forEach(function (f) {
            if (f.type === 'file') return;
            const input = form.elements[f.key];
            const raw = input ? input.value : '';
            const value = raw.trim();
            const error = validateField(f, value);
            const fieldWrap = form.querySelector('[data-field="' + f.key + '"]');
            const errorEl = form.querySelector('#err_' + f.key);
            if (error) {
              valid = false;
              if (fieldWrap) fieldWrap.classList.add('is-invalid');
              if (errorEl) { errorEl.textContent = error; errorEl.hidden = false; }
              if (!firstInvalid && input) firstInvalid = input;
            } else {
              if (fieldWrap) fieldWrap.classList.remove('is-invalid');
              if (errorEl) { errorEl.textContent = ''; errorEl.hidden = true; }
            }
            data[f.key] = value;
          });

          if (!valid) {
            if (firstInvalid) {
              firstInvalid.focus();
              firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            return;
          }

          const pendingFiles = [];
          fileFields.forEach(function (f) {
            files[f.key].forEach(function (a) { if (a.pending) pendingFiles.push(a); });
          });

          UI.setBusy(saveBtn, true, pendingFiles.length ? tr('form.uploading', 'Memuat naik...') : tr('form.saving', 'Menyimpan...'));
          try {
            for (const a of pendingFiles) {
              const uploaded = await Store.uploadFile(a.file);
              a.id = uploaded.id;
              a.name = uploaded.name;
              a.url = uploaded.url;
              a.mime = uploaded.mime;
              a.size = uploaded.size;
              a.pending = false;
              delete a.file;
            }
            fileFields.forEach(function (f) {
              const cleaned = files[f.key].map(function (a) {
                return { id: a.id || '', name: a.name, url: a.url, mime: a.mime || '', size: a.size || 0 };
              });
              data[f.key] = cleaned.length ? JSON.stringify(cleaned) : '';
            });

            let saved;
            if (id) {
              data._expectedUpdatedAt = loadedUpdatedAt || '';
              saved = await Store.update(key, id, data);
            } else {
              saved = await Store.create(key, data);
            }

            const arr = (state.all && state.all[key]) || [];
            if (id) {
              const idx = arr.findIndex(function (r) { return String(r.id) === String(id); });
              if (idx >= 0) arr[idx] = saved;
              else arr.unshift(saved);
            } else {
              arr.unshift(saved);
            }
            if (state.all) state.all[key] = arr;

            UI.closePanel();
            UI.toast(id ? tr('form.saved.update', 'Rekod berjaya dikemas kini.')
              : tr('form.saved.create', 'Rekod baharu berjaya disimpan.'), 'success');
            updateModeUI();
            updateNavCounts();
            renderCurrent();
          } catch (err) {
            UI.setBusy(saveBtn, false);
            UI.toast(err && err.message ? err.message : tr('form.saveFailed', 'Rekod gagal disimpan.'), 'error', 6500);
          }
        });

        form.addEventListener('input', function (event) {
          const field = event.target.closest('.field');
          if (field && field.classList.contains('is-invalid')) {
            field.classList.remove('is-invalid');
            const errEl = field.querySelector('.field-error');
            if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
          }
          if (event.target && event.target.name === 'sekolah') {
            const match = schoolByName(event.target.value);
            const kodInput = form.elements.kodSekolah;
            if (kodInput && match) kodInput.value = match.kodSekolah;
            const daerahInput = form.elements.daerah;
            if (daerahInput && match && !String(daerahInput.value || '').trim()) daerahInput.value = 'Selangau';
          }
        });

        form.addEventListener('change', function (event) {
          if (event.target && event.target.name === 'sekolah') {
            const match = schoolByName(event.target.value);
            const kodInput = form.elements.kodSekolah;
            if (kodInput) kodInput.value = match ? match.kodSekolah : kodInput.value;
            const daerahInput = form.elements.daerah;
            if (daerahInput && match && !String(daerahInput.value || '').trim()) daerahInput.value = 'Selangau';
          }
        });
      }
    });
  }

  async function deleteRecord(key, id) {
    if (!canWrite()) {
      UI.toast(tr('form.readonly', 'Akaun anda hanya boleh membaca data. Hubungi pentadbir untuk akses tulis.'), 'error', 5200);
      return;
    }
    const mod = MODULES[key];
    const row = ((state.all && state.all[key]) || []).find(function (r) { return String(r.id) === String(id); });
    if (!row) return;
    const target = Store.isRemote()
      ? tr('form.delete.target.sheets', 'Google Sheets')
      : tr('form.delete.target.demo', 'storan demo');
    const ok = await UI.confirm({
      title: tr('form.delete.title', 'Padam rekod ini?'),
      message: tr('form.delete.message', 'Rekod "{name}" akan dipadam secara kekal daripada {target}. Tindakan ini tidak boleh dibatalkan.')
        .replace('{name}', recordTitle(mod, row))
        .replace('{target}', target),
      confirmLabel: tr('form.delete.confirm', 'Ya, padam'),
      cancelLabel: tr('form.cancel', 'Batal'),
      danger: true
    });
    if (!ok) return;

    try {
      await Store.remove(key, id);
      state.all[key] = ((state.all && state.all[key]) || []).filter(function (r) { return String(r.id) !== String(id); });
      updateNavCounts();
      updateModeUI();
      UI.toast(tr('form.deleted', 'Rekod telah dipadam.'), 'success');
      renderCurrent();
    } catch (err) {
      UI.toast(err && err.message ? err.message : tr('form.deleteFailed', 'Rekod gagal dipadam.'), 'error', 6000);
    }
  }

  /* =========================================================== laporan */

  const OFFICIAL_LETTER = `[KEPALA SURAT RASMI SEKOLAH]
[Alamat penuh sekolah]
[No. telefon] | [E-mel rasmi sekolah]

Ruj. Kami : [Kod Sekolah]/ICT/[Bil.]/[Tahun]
Tarikh    : [Hari Bulan Tahun]

Pengarah Pendidikan
Jabatan Pendidikan Negeri Sarawak
Jalan Diplomatik, Off Jalan Bako
93050 Petra Jaya, Kuching, Sarawak

(u.p.: Sektor Pengurusan Maklumat ICT — Pasukan Teknikal ICT Sekolah Daerah Selangau)

Tuan/Puan,

PERMOHONAN KHIDMAT BANTUAN TEKNIKAL ICT —
[PENDAWAIAN SEMULA KABEL LAN / SEMAKAN ASET ICT]
DI [NAMA PENUH SEKOLAH], [DAERAH]

Dengan segala hormatnya perkara di atas adalah dirujuk.

2. Dimaklumkan bahawa [nyatakan keadaan semasa secara ringkas dan faktual — contoh: rangkaian di Blok B tidak stabil sejak (tarikh) berikutan kabel LAN sedia ada telah usang dan sebahagiannya putus].

3. Butiran keperluan adalah seperti berikut:

   (a) Lokasi          : [Blok / bilik / aras]
   (b) Skop kerja      : [Contoh: pendawaian semula 12 titik rangkaian]
   (c) Bilangan unit   : [Bilangan peranti atau titik terlibat]
   (d) Tarikh dicadang : [Tarikh atau julat tarikh yang sesuai]

4. Keadaan ini menjejaskan [nyatakan kesan — contoh: pelaksanaan PdP berasaskan digital, urusan pentadbiran sekolah dan persediaan peperiksaan berasaskan komputer].

5. Sehubungan itu, pihak sekolah memohon jasa baik pihak tuan/puan untuk mengaturkan lawatan juruteknik Pasukan Teknikal ICT Sekolah Daerah Selangau bagi tujuan pemeriksaan dan pelaksanaan kerja berkenaan.

6. Sebarang pertanyaan lanjut boleh dirujuk kepada [nama pegawai perhubungan], [jawatan], di talian [no. telefon] atau e-mel [alamat e-mel].

Kerjasama dan perhatian pihak tuan/puan amatlah dihargai dan didahului dengan ucapan terima kasih.

Sekian.

"BERKHIDMAT UNTUK NEGARA"

Saya yang menjalankan amanah,


...............................................
([NAMA PENGETUA / GURU BESAR])
Pengetua / Guru Besar
[Nama Sekolah]

s.k.  Pegawai Pendidikan Daerah [Daerah]
      Penyelaras PTIS Daerah [Daerah]
      Fail Timbul ICT Sekolah`;

  const OFFICIAL_EMAIL_SUBJECT = 'PERMOHONAN KHIDMAT BANTUAN TEKNIKAL ICT — [JENIS KERJA] — [NAMA SEKOLAH]';

  const OFFICIAL_EMAIL_BODY = `Kepada Sektor Pengurusan Maklumat ICT / Pasukan Teknikal ICT Sekolah Daerah Selangau,

PERMOHONAN KHIDMAT BANTUAN TEKNIKAL ICT

Tuan/Puan,

Dengan segala hormatnya perkara di atas adalah dirujuk. Pihak sekolah memohon lawatan juruteknik Pasukan Teknikal ICT Sekolah Daerah Selangau bagi kerja teknikal berikut:

1. Nama sekolah       : [NAMA PENUH SEKOLAH]
2. Kod sekolah        : [KOD SEKOLAH]
3. Daerah             : [DAERAH]
4. Jenis kerja        : [PENDAWAIAN / PEMASANGAN / SEMAKAN ASET / LAIN-LAIN]
5. Lokasi             : [BLOK / BILIK / ARAS]
6. Skop kerja         : [BUTIRAN RINGKAS DAN FAKTUAL]
7. Bilangan unit      : [BILANGAN PERANTI ATAU TITIK TERLIBAT]
8. Tarikh dicadangkan : [TARIKH ATAU JULAT TARIKH]
9. Kesan kepada PdP / pentadbiran / peperiksaan : [NYATAKAN KESAN]
10. No. rujukan ISD berkaitan (jika ada) : [NOMBOR RUJUKAN]

Pegawai perhubungan sekolah:
Nama     : [NAMA PEGAWAI]
Jawatan  : [JAWATAN]
Telefon  : [NO. TELEFON]
E-mel    : [E-MEL RASMI]

Surat rasmi bertandatangan pengetua/guru besar berserta gambar, pelan lantai atau senarai aset disertakan bersama e-mel ini.

Kerjasama dan perhatian pihak tuan/puan didahului dengan ucapan terima kasih.

Sekian.

Saya yang menjalankan amanah,
[NAMA PENGETUA / GURU BESAR]
[NAMA SEKOLAH]`;

  function guideList(items) {
    return '<ul class="guide-list">' + items.map(function (item) {
      return '<li><strong>' + UI.esc(item[0]) + '</strong><span>' + UI.esc(item[1]) + '</span></li>';
    }).join('') + '</ul>';
  }

  function guideSteps(items) {
    return '<ol class="steps guide-steps">' + items.map(function (item, index) {
      return '<li><span>' + String(index + 1).padStart(2, '0') + '</span><div><strong>' + UI.esc(item[0]) + '</strong><p>' + UI.esc(item[1]) + '</p></div></li>';
    }).join('') + '</ol>';
  }

  function renderGuide() {
    const cfg = Store.getConfig();
    const email = String(cfg.officialEmail || '').trim();
    const isdUrl = APP_CONFIG.isdUrl || 'https://isd.moe.gov.my';
    const subject = encodeURIComponent(OFFICIAL_EMAIL_SUBJECT);
    const body = encodeURIComponent(OFFICIAL_EMAIL_BODY);
    const gmailUrl = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(email) + '&su=' + subject + '&body=' + body;
    const mailUrl = 'mailto:' + encodeURIComponent(email) + '?subject=' + subject + '&body=' + body;

    view.innerHTML =
      '<section class="page-head">' +
        '<div class="page-head-main">' +
          '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
          '<div class="title-row"><span class="page-icon tone-blue">' + UI.icon('book') + '</span>' +
          '<div><h2>' + tr('guide.header', 'Panduan Laporan Sekolah') + '</h2><p>' + tr('guide.sub', 'Aduan melalui ISD atau permohonan kerja teknikal melalui surat dan e-mel rasmi.') + '</p></div></div>' +
        '</div>' +
      '</section>' +

      '<div class="guide-channel-grid">' +
        '<section class="card guide-channel guide-channel--blue" id="saluran-isd">' +
          '<div class="card-body">' +
            '<span class="guide-channel-tag">' + tr('guide.channel.isd.tag', 'Saluran 01 · ISD') + '</span>' +
            '<h3>' + tr('guide.channel.isd.title', 'Aduan perkhidmatan & peranti KPM') + '</h3>' +
            '<p>' + tr('guide.channel.isd.desc', 'ISD (Integrated Service Desk) ialah meja bantuan berpusat KPM. Setiap aduan direkod, diberi nombor rujukan, diagihkan dan dipantau sehingga ditutup.') + '</p>' +
            '<a class="btn btn-primary" href="' + UI.esc(isdUrl) + '" target="_blank" rel="noopener noreferrer">' + UI.icon('external') + tr('guide.channel.isd.cta', 'Buka Portal ISD') + '</a>' +
          '</div>' +
        '</section>' +
        '<section class="card guide-channel guide-channel--teal">' +
          '<div class="card-body">' +
            '<span class="guide-channel-tag">' + tr('guide.channel.letter.tag', 'Saluran 02 · Surat / e-mel rasmi') + '</span>' +
            '<h3>' + tr('guide.channel.letter.title', 'Kerja teknikal di lokasi sekolah') + '</h3>' +
            '<p>' + tr('guide.channel.letter.desc', 'Kerja yang memerlukan tenaga dan masa juruteknik di premis sekolah perlu dijadualkan melalui surat rasmi daripada pengetua atau guru besar.') + '</p>' +
            '<a class="btn btn-primary" href="#surat-rasmi">' + UI.icon('mail') + tr('guide.channel.letter.cta', 'Sediakan Surat Rasmi') + '</a>' +
          '</div>' +
        '</section>' +
      '</div>' +

      '<div class="note note--info guide-note">' + UI.icon('info') + '<span><strong>' + tr('guide.note.title', 'Jangan lapor hanya melalui WhatsApp atau panggilan telefon.') + '</strong> ' + tr('guide.note.body', 'Ia tiada nombor rujukan rasmi dan sukar dipantau. Gunakan ISD atau surat rasmi, kemudian hubungi penyelaras PTIS daerah jika masih tidak pasti.') + '</span></div>' +

      '<section class="card guide-card">' +
        '<div class="card-head"><div><span class="eyebrow">' + tr('guide.scope.eyebrow', 'Skop') + '</span><h3>' + tr('guide.scope.title', 'Saluran mana yang perlu digunakan?') + '</h3></div></div>' +
        '<div class="card-body guide-scope-grid">' +
          '<div class="guide-scope">' +
            '<h4>' + tr('guide.scope.isd', 'Lapor melalui ISD') + '</h4>' +
            '<p>' + tr('guide.scope.isd.desc', 'Perkhidmatan dan peranti di bawah kontrak atau lesen pusat KPM.') + '</p>' +
            guideList([
              ['Peranti pajakan', 'Peranti Guru, JTK, Peranti Cerdik, Chromebook dan komputer pajakan yang rosak, tidak boot, skrin pecah atau perlu tuntutan waranti.'],
              ['Lesen Microsoft 365', 'Akaun tidak aktif, lesen tamat, kata laluan terkunci, pendaftaran pengguna baharu atau penarikan lesen.'],
              ['E-mel rasmi KPM', 'Akaun @moe.gov.my tidak dapat diakses, kata laluan perlu ditetapkan semula atau akaun baharu diperlukan.'],
              ['Talian internet kontrak', 'Talian terputus, kelajuan jauh di bawah kontrak atau peralatan rangkaian vendor gagal berfungsi.'],
              ['Sistem aplikasi KPM', 'Masalah log masuk atau ralat SSDM, APDM, e-Operasi, SPLKPM dan portal pusat lain.'],
              ['Perkakasan di bawah waranti', 'Peralatan ICT bekalan KPM yang masih dalam tempoh waranti atau kontrak penyelenggaraan vendor.']
            ]) +
          '</div>' +
          '<div class="guide-scope">' +
            '<h4>' + tr('guide.scope.letter', 'Hantar surat rasmi kepada PTIS') + '</h4>' +
          '  <p>' + tr('guide.scope.letter.desc', 'Kerja teknikal di lokasi yang berada di luar kontrak pusat.') + '</p>' +
            guideList([
              ['Pendawaian semula kabel LAN', 'Kabel baharu atau rosak, titik rangkaian di blok baharu, rak dan patch panel.'],
              ['Semakan aset ICT sekolah', 'Verifikasi fizikal, pengiraan semula, pelabelan dan penyelarasan rekod aset alih kerajaan.'],
              ['Pemasangan & pemindahan', 'Makmal komputer, pemindahan peralatan antara blok, projektor, papan interaktif atau CCTV rangkaian.'],
              ['Khidmat nasihat pelupusan', 'Nasihat teknikal dan pengesahan keadaan peralatan bagi proses pelupusan aset alih kerajaan.'],
              ['Bimbingan & latihan pengguna', 'Sesi bimbingan sistem KPM atau peralatan ICT untuk guru dan staf sekolah.'],
              ['Lawatan menyeluruh', 'Pemeriksaan infrastruktur ICT atau bantuan teknikal bagi program dan peperiksaan berasaskan komputer.']
            ]) +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="card guide-card" id="isd">' +
        '<div class="card-head">' +
          '<div><span class="eyebrow">' + tr('guide.isd.eyebrow', 'Langkah demi langkah') + '</span><h3>' + tr('guide.isd.title', 'Cara membuat laporan ISD') + '</h3></div>' +
          '<a class="link-more" href="' + UI.esc(isdUrl) + '" target="_blank" rel="noopener noreferrer">isd.moe.gov.my ' + UI.icon('external') + '</a>' +
        '</div>' +
        '<div class="card-body">' +
          guideSteps([
            ['Pastikan ada ID pengguna ISD', 'Lazimnya Guru Penyelaras ICT atau juruteknik PTIS sekolah. Jika belum ada, mohon melalui penyelaras PTIS daerah. Sediakan nama penuh, No. KP, jawatan, e-mel rasmi, kod dan nama sekolah serta pengesahan pengetua/guru besar.'],
            ['Kumpul maklumat sebelum log masuk', 'Sediakan kod sekolah, lokasi tepat, nama peranti, jenama, model, nombor siri, tarikh masalah, gambar dan tindakan yang sudah dicuba.'],
            ['Log masuk ke portal ISD', 'Gunakan ID sekolah dan pilih modul aduan yang betul: peranti, rangkaian, e-mel, lesen atau sistem aplikasi. Jangan buka aduan berulang bagi isu yang sama.'],
            ['Isi aduan dengan tepat', 'Gunakan tajuk peranti + lokasi + gejala, contohnya “Chromebook Peranti Cerdik tidak boot — Makmal 2”. Tulis butiran fakta, lampirkan gambar dan pilih keutamaan dengan jujur.'],
            ['Simpan nombor rujukan', 'Catat nombor rujukan, tarikh dan kategori dalam buku log ICT. Kongsikan dengan juruteknik PTIS sekolah dan simpan tangkapan skrin pengesahan.'],
            ['Pantau dan sahkan penutupan', 'Semak status secara berkala dan sahkan penutupan hanya selepas peranti diuji berfungsi. Rujuk nombor aduan asal jika isu berulang.']
          ]) +
          '<div class="guide-quick">' +
            '<div><strong>01</strong><span>ID pengguna → maklumat lengkap → portal ISD</span></div>' +
            '<div><strong>02</strong><span>Tajuk jelas → butiran fakta → lampiran gambar</span></div>' +
            '<div><strong>03</strong><span>Nombor rujukan → pantau → sahkan penutupan</span></div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="card guide-card" id="surat-rasmi">' +
        '<div class="card-head"><div><span class="eyebrow">' + tr('guide.letter.eyebrow', 'Di luar skop ISD') + '</span><h3>' + tr('guide.letter.title', 'Surat rasmi & e-mel rasmi kepada PTIS') + '</h3></div></div>' +
        '<div class="card-body">' +
          '<div class="guide-letter-grid">' +
            '<div>' +
              '<h4>' + tr('guide.letter.why', 'Kenapa surat rasmi diperlukan?') + '</h4>' +
              guideList([
                ['Untuk penjadualan', 'Lawatan disusun mengikut daerah dan keutamaan, bukan mengikut siapa yang menelefon dahulu.'],
                ['Untuk tanggungjawab', 'Kelulusan bertulis melindungi sekolah dan juruteknik apabila kerja menyentuh harta kerajaan dan rekod aset.'],
                ['Untuk perancangan peruntukan', 'Kabel, trunking, switch dan bahan lain dapat dikenal pasti serta dirancang lebih awal.']
              ]) +
            '</div>' +
            '<div>' +
              '<h4>' + tr('guide.letter.required', 'Kandungan wajib') + '</h4>' +
              '<ul class="guide-bullets">' +
                '<li>Kepala surat, nombor rujukan dan tarikh</li>' +
                '<li>Jenis kerja, nama sekolah dan daerah</li>' +
                '<li>Latar belakang ringkas dan sejak bila berlaku</li>' +
                '<li>Blok, bilik, aras serta bilangan titik atau unit</li>' +
                '<li>Justifikasi kesan terhadap PdP, pentadbiran atau peperiksaan</li>' +
                '<li>Cadangan tarikh lawatan dan pegawai perhubungan</li>' +
                '<li>Tandatangan serta cop rasmi pengetua atau guru besar</li>' +
                '<li>Lampiran gambar, pelan lantai, senarai aset atau nombor ISD</li>' +
              '</ul>' +
            '</div>' +
          '</div>' +

          '<h4 class="guide-subhead">' + tr('guide.letter.send', 'Cara menghantar') + '</h4>' +
          guideSteps([
            ['Dapatkan kelulusan rasmi', 'Dapatkan tandatangan dan cop rasmi pengetua atau guru besar.'],
            ['Sediakan satu fail PDF', 'Imbas surat lengkap bersama semua lampiran dalam satu fail PDF.'],
            ['Hantar salinan daerah', 'Hantar salinan kepada Pejabat Pendidikan Daerah dan penyelaras PTIS daerah.'],
            ['Hantar kepada sektor berkenaan', 'Hantar salinan digital kepada Sektor Pengurusan Maklumat ICT melalui e-mel rasmi di bawah.'],
            ['Simpan untuk audit', 'Simpan salinan asal dalam fail timbul ICT sekolah.'],
            ['Susuli dengan berhemah', 'Susuli melalui penyelaras daerah selepas satu minggu jika tiada maklum balas.']
          ]) +

          '<div class="guide-email-box">' +
            '<div class="guide-email-head">' +
              '<div><span class="eyebrow">' + tr('guide.email.eyebrow', 'Hantar digital') + '</span><h4>' + tr('guide.email.title', 'Tulis e-mel rasmi atau buka terus dalam Gmail') + '</h4></div>' +
              UI.icon('mail') +
            '</div>' +
            '<p>' + tr('guide.email.desc1', 'Templat e-mel sudah disediakan. Gantikan semua teks dalam') + ' <strong>[KURUNGAN SIKU]</strong>' + tr('guide.email.desc2', ', lengkapkan surat rasmi dan lampirkan PDF sebelum menghantar.') + '</p>' +
            '<div class="guide-recipient"><span>' + tr('guide.email.recipient', 'Penerima rasmi') + '</span><strong>' + (email ? UI.esc(email) : tr('guide.email.notSet', 'Belum ditetapkan')) + '</strong></div>' +
            '<div class="form-actions form-actions--wrap">' +
              (email
                ? '<a class="btn btn-primary" href="' + UI.esc(gmailUrl) + '" target="_blank" rel="noopener noreferrer">' + UI.icon('mail') + tr('guide.btn.gmail', 'Buka Gmail') + '</a>' +
                  '<a class="btn btn-ghost" href="' + UI.esc(mailUrl) + '">' + UI.icon('external') + tr('guide.btn.mailApp', 'Buka Aplikasi E-mel') + '</a>'
                : '<button class="btn btn-primary" type="button" disabled>' + UI.icon('mail') + tr('guide.btn.gmail', 'Buka Gmail') + '</button>' +
                  '<a class="btn btn-ghost" href="#/tetapan">' + UI.icon('settings') + tr('guide.btn.setEmail', 'Tetapkan E-mel Rasmi') + '</a>') +
              '<button class="btn btn-ghost" type="button" id="copyEmailBtn">' + UI.icon('copy') + tr('guide.btn.copyEmail', 'Salin Templat E-mel') + '</button>' +
            '</div>' +
            (email ? '' : '<p class="hint">' + tr('guide.email.hint1', 'Pentadbir perlu mengisi') + ' <strong>' + tr('settings.field.email', 'E-mel rasmi PTIS') + '</strong> ' + tr('guide.email.hint2', 'di Tetapan untuk mengaktifkan butang Gmail dan aplikasi e-mel. Alamat e-mel tidak diandaikan oleh aplikasi.') + '</p>') +
          '</div>' +

          '<details class="template-details">' +
            '<summary>' + tr('guide.template.summary', 'Lihat templat surat rasmi penuh') + '</summary>' +
            '<pre class="official-template">' + UI.esc(OFFICIAL_LETTER) + '</pre>' +
          '</details>' +
          '<div class="form-actions form-actions--wrap">' +
            '<button class="btn btn-ghost" type="button" id="copyLetterBtn">' + UI.icon('copy') + tr('guide.btn.copyLetter', 'Salin Templat Surat') + '</button>' +
            '<button class="btn btn-ghost" type="button" id="downloadLetterBtn">' + UI.icon('download') + tr('guide.btn.downloadLetter', 'Muat Turun Templat (.txt)') + '</button>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="card guide-card">' +
        '<div class="card-head"><div><span class="eyebrow">' + tr('guide.mistakes.eyebrow', 'Elakkan') + '</span><h3>' + tr('guide.mistakes.title', 'Kesilapan yang melambatkan penyelesaian') + '</h3></div></div>' +
        '<div class="card-body guide-mistakes">' +
          [
            ['Melapor kerja pendawaian melalui ISD', 'Kerja pemasangan di premis bukan skop vendor kontrak. Gunakan surat rasmi.'],
            ['Aduan tanpa nombor siri', 'Vendor tidak dapat mengesahkan waranti dan aduan mungkin dikembalikan.'],
            ['Mengadu hanya melalui WhatsApp', 'Tiada rekod rasmi, nombor rujukan atau pemantauan.'],
            ['Membuka aduan berulang', 'Aduan berganda memecahkan jejak penyelesaian dan melambatkan agihan tugas.'],
            ['Surat tanpa butiran lokasi', 'Tanpa blok, bilik dan bilangan titik, lawatan sukar dianggarkan dan dijadualkan.'],
            ['Tidak mengesahkan penutupan', 'Aduan yang selesai tetapi tidak disahkan kekal terbuka dalam rekod.']
          ].map(function (item) {
            return '<div class="guide-mistake">' + UI.icon('alert') + '<div><strong>' + UI.esc(item[0]) + '</strong><p>' + UI.esc(item[1]) + '</p></div></div>';
          }).join('') +
        '</div>' +
      '</section>' +

      '<section class="card guide-card">' +
        '<div class="card-head"><div><span class="eyebrow">' + tr('guide.admin.eyebrow', 'Rujukan operasi') + '</span><h3>' + tr('guide.admin.title', 'Semakan pentadbiran ICT sekolah') + '</h3></div></div>' +
        '<div class="card-body guide-scope-grid">' +
          '<div class="guide-scope">' +
            '<h4>' + tr('guide.admin.internet', 'Perkhidmatan internet (Lampiran 10)') + '</h4>' +
            guideList([
              ['Borang pengesahan bulanan', 'Sediakan dan hantar Borang Pengesahan Penerimaan Perkhidmatan Internet (Lampiran 10) mengikut bulan.'],
              ['Hantar awal', 'Galakkan penghantaran awal bagi membolehkan semakan dan pembetulan dibuat sebelum tarikh akhir.'],
              ['Simpan bukti', 'Simpan salinan borang dan rekod penghantaran dalam fail ICT sekolah untuk rujukan/susulan.']
            ]) +
          '</div>' +
          '<div class="guide-scope">' +
            '<h4>' + tr('guide.admin.ewaste', 'Pelupusan aset ICT (e-Waste)') + '</h4>' +
            '<p>' + tr('guide.admin.ewasteDesc', 'Selepas kelulusan pelupusan diperoleh, sediakan peralatan dan dokumen berkaitan sebelum pengumpulan.') + '</p>' +
            '<ul class="guide-bullets">' +
              '<li>Surat iringan daripada pihak sekolah</li>' +
              '<li>Kew.PA 23 (Sijil Pelupusan)</li>' +
              '<li>Kew.PA 24</li>' +
              '<li>Resit bayaran / resit kutipan hasil (jika berkaitan)</li>' +
              '<li>Dokumen sokongan lain yang diperlukan</li>' +
            '</ul>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="card guide-card">' +
        '<div class="card-head"><div><span class="eyebrow">' + tr('guide.scst.eyebrow', 'SCST') + '</span><h3>' + tr('guide.scst.title', 'Pautan SCST Sekolah Selangau') + '</h3></div><span class="badge badge--gold">' + countLabel('count.schools', UI.esc(String(scstSchools().length))) + '</span></div>' +
        '<div class="card-body">' +
          '<p class="hint" style="margin-bottom:.75rem">' + tr('guide.scst.hint', 'Buka modul SCST sekolah (dtpcare) mengikut kod sekolah.') + '</p>' +
          '<div class="form-actions form-actions--wrap guide-scst-links">' +
            scstSchools().map(function (s) {
              var kod = s.kodSekolah || s.kod || '';
              var nama = s.namaSekolah || s.nama || kod;
              return '<a class="btn btn-ghost" href="' + UI.esc(scstDefaultUrl(kod)) + '" target="_blank" rel="noopener noreferrer" title="' + UI.esc(kod + ' — ' + nama) + '">' + UI.icon('external') + UI.esc(nama) + ' <small style="opacity:.75;margin-left:.25rem">(' + UI.esc(kod) + ')</small></a>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="guide-record-callout">' +
        '<div><span class="eyebrow eyebrow--light">' + tr('guide.record.eyebrow', 'Selepas membuat laporan') + '</span>' +
        '<h3>' + tr('guide.record.title', 'Rekodkan tindakan dalam PTIS') + '</h3>' +
        '<p>' + tr('guide.record.desc1', 'Daftarkan pergerakan selepas lawatan teknikal dijadualkan atau selesai. Masukkan nombor rujukan ISD atau surat rasmi dalam medan') + ' <strong>' + tr('field.pergerakan.catatan.label', 'Catatan') + '</strong> ' + tr('guide.record.desc2', 'untuk memudahkan susulan.') + '</p></div>' +
        (canWrite() ? '<button class="btn btn-gold" type="button" data-action="new" data-key="pergerakan">' + UI.icon('plus') + tr('guide.record.cta', 'Daftar Pergerakan') + '</button>' : '') +
      '</section>' +

      '<p class="guide-source">' + tr('guide.source.prefix', 'Diadaptasi daripada') + ' <a href="https://ptissarawak.com/panduan" target="_blank" rel="noopener noreferrer">Panduan Aduan & Permohonan PTIS Sarawak</a>' + tr('guide.source.suffix', '. Hubungi penyelaras PTIS daerah jika tidak pasti saluran yang betul.') + '</p>';

    bindGuide();
  }

  function bindGuide() {
    const letterLink = view.querySelector('a[href="#surat-rasmi"]');
    if (letterLink) {
      letterLink.addEventListener('click', function (event) {
        event.preventDefault();
        const section = document.getElementById('surat-rasmi');
        if (section) {
          section.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            block: 'start'
          });
        }
      });
    }

    const copyEmailBtn = document.getElementById('copyEmailBtn');
    if (copyEmailBtn) {
      copyEmailBtn.addEventListener('click', function () {
        copyGuideText(tr('guide.copy.subjectPrefix', 'Subjek:') + ' ' + OFFICIAL_EMAIL_SUBJECT + '\n\n' + OFFICIAL_EMAIL_BODY, tr('guide.copy.emailDone', 'Templat e-mel rasmi telah disalin.'));
      });
    }

    const copyLetterBtn = document.getElementById('copyLetterBtn');
    if (copyLetterBtn) {
      copyLetterBtn.addEventListener('click', function () {
        copyGuideText(OFFICIAL_LETTER, tr('guide.copy.letterDone', 'Templat surat rasmi telah disalin.'));
      });
    }

    const downloadLetterBtn = document.getElementById('downloadLetterBtn');
    if (downloadLetterBtn) {
      downloadLetterBtn.addEventListener('click', function () {
        UI.download('Templat-Surat-Rasmi-PTIS.txt', OFFICIAL_LETTER, 'text/plain;charset=utf-8');
        UI.toast(tr('guide.download.done', 'Templat surat rasmi dimuat turun.'), 'success');
      });
    }
  }

  function copyGuideText(text, message) {
    function fallback() {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      area.remove();
      UI.toast(ok ? message : tr('guide.copy.failed', 'Salinan gagal. Pilih dan salin teks templat secara manual.'), ok ? 'success' : 'error', 5000);
    }

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () {
        UI.toast(message, 'success');
      }).catch(fallback);
    } else {
      fallback();
    }
  }

  /* ============================================================ settings */

  // Sandaran pelayan (Drive) — pentadbir sahaja.
  function serverBackupCard() {
    const admin = isAdmin();
    return '<section class="card">' +
      '<div class="card-head">' +
        '<div><span class="eyebrow">' + tr('backup.eyebrow', 'Pelayan') + '</span><h3>' + tr('backup.title', 'Sandaran Google Sheets') + '</h3></div>' +
        '<span class="version-tag">' + (admin ? tr('role.admin', 'Pentadbir') : tr('role.viewer', 'Baca sahaja')) + '</span>' +
      '</div>' +
      '<div class="card-body">' +
        (admin
          ? '<p class="body-text">' + tr('backup.desc1', 'Sandaran disimpan sebagai fail JSON dalam folder Drive')
              + ' <strong>' + tr('backup.folder', 'PTIS Sandaran') + '</strong>'
              + tr('backup.desc2', '. Pemulihan menulis semula tab data dan membuat sandaran keselamatan secara automatik terlebih dahulu.') + '</p>' +
            '<div class="form-actions form-actions--wrap">' +
              '<button class="btn btn-primary" id="backupNowBtn">' + UI.icon('upload') + tr('backup.now', 'Sandaran ke Drive') + '</button>' +
              '<button class="btn btn-ghost" id="backupRefreshBtn">' + UI.icon('refresh') + tr('backup.refresh', 'Muat semula senarai') + '</button>' +
            '</div>' +
            '<div class="backup-list" id="backupList"><p class="hint">' + tr('backup.loading', 'Memuatkan senarai sandaran…') + '</p></div>'
          : '<p class="hint">' + tr('backup.adminOnly', 'Hanya pentadbir PTIS boleh membuat atau memulihkan sandaran pangkalan data.') + '</p>') +
      '</div>' +
    '</section>';
  }

  /* ------------------------------------------------ pentadbir: pengguna */

  function adminRoleText(role) {
    return role === 'admin' ? tr('role.admin', 'Pentadbir')
      : role === 'viewer' ? tr('role.viewer', 'Baca sahaja')
      : tr('role.member', 'Ahli');
  }

  function isAdminEmail(email) {
    const list = (window.APP_CONFIG && Array.isArray(APP_CONFIG.adminEmails)) ? APP_CONFIG.adminEmails : [];
    const target = String(email || '').trim().toLowerCase();
    if (!target) return false;
    return list.some(function (e) { return String(e).trim().toLowerCase() === target; });
  }

  function adminUsersCard() {
    return '<section class="card" id="adminUsersCard">' +
      '<div class="card-head">' +
        '<div><span class="eyebrow">' + tr('settings.users.eyebrow', 'Pentadbir') + '</span><h3>' + tr('settings.users.title', 'Pengurusan Pengguna & Admin') + '</h3></div>' +
        '<span class="badge badge--neutral" id="adminUserCount">' + UI.esc(tr('settings.users.loadingShort', 'Memuatkan')) + '</span>' +
      '</div>' +
      '<div class="card-body">' +
        '<div id="adminUsersList" aria-live="polite"><p class="hint">' + tr('settings.users.loading', 'Memuatkan senarai pengguna…') + '</p></div>' +
        '<form id="adminUserForm" novalidate>' +
          '<div class="form-grid">' +
            '<div class="field field--wide">' +
              '<label for="adminUserEmail">' + tr('settings.users.email', 'E-mel pengguna') + ' <span class="req" aria-hidden="true">*</span></label>' +
              '<input id="adminUserEmail" name="email" type="email" inputmode="email" autocomplete="off" spellcheck="false" required aria-required="true" placeholder="nama@moe.gov.my">' +
            '</div>' +
            '<div class="field">' +
              '<label for="adminUserName">' + tr('settings.users.name', 'Nama penuh') + '</label>' +
              '<input id="adminUserName" name="name" type="text" autocomplete="off" maxlength="120">' +
            '</div>' +
            '<div class="field">' +
              '<label for="adminUserRole">' + tr('settings.users.role', 'Peranan') + '</label>' +
              '<select id="adminUserRole" name="role">' +
                '<option value="admin">' + tr('role.admin', 'Pentadbir') + '</option>' +
                '<option value="ahli" selected>' + tr('role.member', 'Ahli') + '</option>' +
                '<option value="viewer">' + tr('role.viewer', 'Baca sahaja') + '</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<label class="hint" for="adminUserActive">' +
            '<input id="adminUserActive" name="active" type="checkbox" checked> ' +
            tr('settings.users.active', 'Akaun aktif (boleh log masuk)') +
          '</label>' +
          '<p class="hint">' + tr('settings.users.hint', 'E-mel sedia ada akan dikemas kini. Peranan sebenar tetap disemak di pelayan; sekurang-kurangnya seorang pentadbir aktif mesti kekal.') + '</p>' +
          '<div class="form-actions">' +
            '<button class="btn btn-primary" type="submit" id="adminUserSubmit">' + UI.icon('users') + tr('settings.users.save', 'Simpan Pengguna') + '</button>' +
          '</div>' +
        '</form>' +
      '</div>' +
    '</section>';
  }

  function adminSchoolsCard() {
    const total = scstSchools().length;
    return '<section class="card" id="adminSchoolsCard">' +
      '<div class="card-head">' +
        '<div><span class="eyebrow">' + tr('settings.schools.eyebrow', 'Sekolah') + '</span><h3>' + tr('settings.schools.title', 'Pengurusan Sekolah & Pautan SCST') + '</h3></div>' +
        '<span class="badge badge--gold" id="adminSchoolCount">' + countLabel('count.schools', String(total)) + '</span>' +
      '</div>' +
      '<div class="card-body">' +
        '<form id="adminSchoolForm" novalidate>' +
          '<div class="form-grid">' +
            '<div class="field">' +
              '<label for="adminSchoolKod">' + tr('settings.schools.kod', 'Kod sekolah') + ' <span class="req" aria-hidden="true">*</span></label>' +
              '<input id="adminSchoolKod" name="kodSekolah" type="text" autocomplete="off" spellcheck="false" required aria-required="true" maxlength="14" placeholder="cth. YBA3206">' +
            '</div>' +
            '<div class="field">' +
              '<label for="adminSchoolDaerah">' + tr('settings.schools.daerah', 'Daerah') + '</label>' +
              '<input id="adminSchoolDaerah" name="daerah" type="text" autocomplete="off" value="SELANGAU" maxlength="60">' +
            '</div>' +
            '<div class="field field--wide">' +
              '<label for="adminSchoolNama">' + tr('settings.schools.nama', 'Nama sekolah') + ' <span class="req" aria-hidden="true">*</span></label>' +
              '<input id="adminSchoolNama" name="namaSekolah" type="text" autocomplete="off" required aria-required="true" maxlength="140" placeholder="cth. SEKOLAH KEBANGSAAN BUKIT ARIP">' +
            '</div>' +
            '<div class="field field--wide">' +
              '<span class="hint" id="adminSchoolUrlLabel">' + tr('settings.schools.preview', 'Pratonton pautan SCST') + '</span>' +
              '<p class="body-text" id="adminSchoolUrl">' + UI.esc(tr('settings.schools.previewEmpty', 'Masukkan kod sekolah untuk menjana pautan.')) + '</p>' +
              '<div class="form-actions form-actions--wrap">' +
                '<button type="button" class="btn btn-ghost btn-sm" id="adminSchoolCopy" aria-label="' + UI.esc(tr('settings.schools.copy', 'Salin pautan SCST')) + '">' + UI.icon('copy') + tr('settings.schools.copyShort', 'Salin pautan') + '</button>' +
                '<button type="button" class="btn btn-ghost btn-sm" id="adminSchoolOpen" aria-label="' + UI.esc(tr('settings.schools.open', 'Buka pautan SCST dalam tab baharu')) + '">' + UI.icon('external') + tr('settings.schools.openShort', 'Buka SCST') + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<p class="hint">' + tr('settings.schools.hint', 'Kod sedia ada akan dikemas kini. Sekolah baharu terus muncul dalam senarai SCST, profil sekolah dan medan borang.') + '</p>' +
          '<div class="form-actions">' +
            '<button class="btn btn-primary" type="submit" id="adminSchoolSubmit">' + UI.icon('award') + tr('settings.schools.save', 'Simpan Sekolah') + '</button>' +
          '</div>' +
        '</form>' +
      '</div>' +
    '</section>';
  }

  let adminUserRows = [];

  function renderAdminUsers(users, error) {
    const wrap = document.getElementById('adminUsersList');
    const count = document.getElementById('adminUserCount');
    if (!wrap) return;
    if (error) {
      wrap.innerHTML = '<div class="inline-result inline-result--error">' + UI.icon('alert') + '<span>' + UI.esc(error) + '</span></div>';
      if (count) count.textContent = '—';
      return;
    }
    adminUserRows = Array.isArray(users) ? users : [];
    if (count) {
      count.textContent = String(adminUserRows.length) + ' ' + tr('settings.users.countLabel', 'pengguna');
    }
    if (!adminUserRows.length) {
      wrap.innerHTML = '<p class="hint">' + tr('settings.users.empty', 'Belum ada pengguna tersenarai. Tambah pengguna di bawah.') + '</p>';
      return;
    }
    // Senarai ringkas (bukan jadual) supaya kekal kelihatan pada skrin mudah
    // alih — CSS sedia ada menyembunyikan .table-wrap pada lebar kecil.
    // Nota: CSP tapak ini menyekat atribut style sebaris, jadi susun atur
    // mesti bergantung pada kelas CSS sedia ada sahaja.
    wrap.innerHTML = '<div class="meta-list">' +
      adminUserRows.map(function (u) {
        const email = String(u.email || '');
        const isAdmin = Boolean(u.admin) || isAdminEmail(email) || u.role === 'admin';
        return '<div>' +
          '<span>' + UI.esc(email) +
            (isAdmin ? ' <span class="badge badge--warn">ADMIN</span>' : '') +
            (u.name ? '<br><small>' + UI.esc(u.name) + '</small>' : '') +
          '</span>' +
          '<strong>' + UI.esc(adminRoleText(u.role)) + ' ' +
            (u.active
              ? '<span class="badge badge--ok"><span class="badge-dot"></span>' + tr('settings.users.statusActive', 'Aktif') + '</span>'
              : '<span class="badge badge--danger"><span class="badge-dot"></span>' + tr('settings.users.statusInactive', 'Tidak aktif') + '</span>') +
            ' <button type="button" class="icon-btn icon-btn--sm" data-admin-edit-user="' + UI.esc(email) + '" aria-label="' + UI.esc(tr('settings.users.editAria', 'Sunting {email}').replace('{email}', email)) + '">' + UI.icon('edit') + '</button>' +
          '</strong>' +
        '</div>';
      }).join('') +
      '</div>';
  }

  async function loadAdminUsers() {
    try {
      const users = await Store.listUsers();
      renderAdminUsers(users);
    } catch (err) {
      renderAdminUsers([], err && err.message ? err.message : tr('settings.users.loadFailed', 'Gagal memuatkan senarai pengguna.'));
    }
  }

  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        const ok = document.execCommand('copy');
        ok ? resolve() : reject(new Error('copy'));
      } catch (e) {
        reject(e);
      } finally {
        ta.remove();
      }
    });
  }

  function copyText(text) {
    if (!text) return Promise.reject(new Error(tr('settings.schools.copyEmpty', 'Tiada pautan untuk disalin.')));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      // Kebenaran papan klip boleh ditolak (cth. iframe); cuba kaedah lama
      // sebelum melaporkan kegagalan kepada pengguna.
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }

  function updateAdminSchoolPreview() {
    const input = document.getElementById('adminSchoolKod');
    const out = document.getElementById('adminSchoolUrl');
    if (!input || !out) return '';
    const kod = String(input.value || '').trim().toUpperCase();
    if (!kod) {
      out.textContent = tr('settings.schools.previewEmpty', 'Masukkan kod sekolah untuk menjana pautan.');
      return '';
    }
    const url = scstDefaultUrl(kod);
    out.textContent = url;
    return url;
  }

  function bindAdminTools() {
    if (Store.role() !== 'admin') return;

    /* ---------------------------------------------------------- pengguna */

    const userForm = document.getElementById('adminUserForm');
    if (userForm) {
      const list = document.getElementById('adminUsersList');
      if (list) {
        list.addEventListener('click', function (event) {
          const btn = event.target.closest('[data-admin-edit-user]');
          if (!btn) return;
          const email = btn.getAttribute('data-admin-edit-user');
          const user = adminUserRows.find(function (u) { return u.email === email; });
          if (!user) return;
          document.getElementById('adminUserEmail').value = user.email || '';
          document.getElementById('adminUserName').value = user.name || '';
          document.getElementById('adminUserRole').value = user.role || 'ahli';
          document.getElementById('adminUserActive').checked = Boolean(user.active);
          document.getElementById('adminUserEmail').focus();
        });
      }

      userForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        const btn = document.getElementById('adminUserSubmit');
        const email = String(document.getElementById('adminUserEmail').value || '').trim();
        const name = String(document.getElementById('adminUserName').value || '').trim();
        const role = String(document.getElementById('adminUserRole').value || 'ahli');
        const active = document.getElementById('adminUserActive').checked;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          UI.toast(tr('settings.users.invalidEmail', 'Alamat e-mel pengguna tidak sah.'), 'error');
          document.getElementById('adminUserEmail').focus();
          return;
        }
        UI.setBusy(btn, true, tr('settings.users.saving', 'Menyimpan...'));
        try {
          const saved = await Store.upsertUser({ email: email, name: name, role: role, active: active });
          UI.toast(tr('settings.users.saved', 'Pengguna disimpan: {email}').replace('{email}', saved.email), 'success', 5000);
          // Kosongkan borang hanya selepas berjaya; nilai dikekalkan jika ralat.
          document.getElementById('adminUserEmail').value = '';
          document.getElementById('adminUserName').value = '';
          document.getElementById('adminUserRole').value = 'ahli';
          document.getElementById('adminUserActive').checked = true;
          await loadAdminUsers();
        } catch (err) {
          UI.toast(err && err.message ? err.message : tr('settings.users.saveFailed', 'Gagal menyimpan pengguna.'), 'error', 7000);
        } finally {
          UI.setBusy(btn, false);
        }
      });

      loadAdminUsers();
    }

    /* ---------------------------------------------------------- sekolah */

    const schoolForm = document.getElementById('adminSchoolForm');
    if (schoolForm) {
      const kodInput = document.getElementById('adminSchoolKod');
      const namaInput = document.getElementById('adminSchoolNama');
      const daerahInput = document.getElementById('adminSchoolDaerah');
      const copyBtn = document.getElementById('adminSchoolCopy');
      const openBtn = document.getElementById('adminSchoolOpen');

      function currentUrl() {
        const kod = String((kodInput && kodInput.value) || '').trim().toUpperCase();
        return kod ? scstDefaultUrl(kod) : '';
      }

      if (kodInput) {
        kodInput.addEventListener('input', updateAdminSchoolPreview);
        kodInput.addEventListener('blur', function () {
          kodInput.value = String(kodInput.value || '').trim().toUpperCase().replace(/\s+/g, '');
          updateAdminSchoolPreview();
        });
      }

      if (copyBtn) {
        copyBtn.addEventListener('click', async function () {
          const url = currentUrl();
          if (!url) {
            UI.toast(tr('settings.schools.copyEmpty', 'Tiada pautan untuk disalin.'), 'error');
            return;
          }
          try {
            await copyText(url);
            UI.toast(tr('settings.schools.copied', 'Pautan SCST disalin.'), 'success');
          } catch (e) {
            UI.toast(tr('settings.schools.copyFailed', 'Pautan tidak dapat disalin. Salin secara manual.'), 'error', 6000);
          }
        });
      }

      if (openBtn) {
        openBtn.addEventListener('click', function () {
          const url = currentUrl();
          if (!url) {
            UI.toast(tr('settings.schools.openEmpty', 'Masukkan kod sekolah terlebih dahulu.'), 'error');
            return;
          }
          window.open(url, '_blank', 'noopener');
        });
      }

      schoolForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        const btn = document.getElementById('adminSchoolSubmit');
        const kod = String((kodInput && kodInput.value) || '').trim().toUpperCase().replace(/\s+/g, '');
        const nama = String((namaInput && namaInput.value) || '').trim();
        const daerah = String((daerahInput && daerahInput.value) || '').trim() || 'SELANGAU';
        if (!kod) {
          UI.toast(tr('settings.schools.kodRequired', 'Kod sekolah diperlukan.'), 'error');
          if (kodInput) kodInput.focus();
          return;
        }
        if (!nama) {
          UI.toast(tr('settings.schools.namaRequired', 'Nama sekolah diperlukan.'), 'error');
          if (namaInput) namaInput.focus();
          return;
        }
        UI.setBusy(btn, true, tr('settings.schools.saving', 'Menyimpan...'));
        try {
          const saved = await Store.upsertSchool({ kodSekolah: kod, namaSekolah: nama, daerah: daerah, scstUrl: scstDefaultUrl(kod) });
          // Kemas kini senarai gabungan dalam memori supaya render seterusnya
          // (senarai sekolah, badge, pautan SCST) terus nampak sekolah baharu.
          if (!state.all) state.all = {};
          if (!Array.isArray(state.all.Sekolah)) state.all.Sekolah = [];
          const idx = state.all.Sekolah.findIndex(function (r) {
            return String((r && r.kodSekolah) || '').trim().toUpperCase() === saved.kodSekolah;
          });
          if (idx >= 0) state.all.Sekolah[idx] = saved;
          else state.all.Sekolah.push(saved);
          UI.toast(tr('settings.schools.saved', 'Sekolah disimpan: {name}').replace('{name}', saved.namaSekolah), 'success', 5000);
          updateNavCounts();
          renderSettings();
          // Kekalkan nilai dalam borang selepas berjaya supaya pautan SCST
          // yang baru dijana boleh terus disalin atau dibuka.
          const afterKod = document.getElementById('adminSchoolKod');
          if (afterKod) {
            afterKod.value = saved.kodSekolah || kod;
            document.getElementById('adminSchoolNama').value = saved.namaSekolah || nama;
            document.getElementById('adminSchoolDaerah').value = saved.daerah || daerah;
            updateAdminSchoolPreview();
          }
        } catch (err) {
          UI.setBusy(btn, false);
          UI.toast(err && err.message ? err.message : tr('settings.schools.saveFailed', 'Gagal menyimpan sekolah.'), 'error', 7000);
        }
      });
    }
  }

  // Kad "Tetapan umum" — pentadbir sahaja. E-mel rasmi disimpan di pelayan
  // melalui config_set, jadi ahli/viewer tidak boleh mengubahnya.
  function generalSettingsCard(cfg, statusTone, statusLabel) {
    return '<section class="card">' +
      '<div class="card-head">' +
        '<div><span class="eyebrow">' + tr('settings.system.eyebrow', 'Sistem') + '</span><h3>' + tr('settings.system.title', 'Tetapan umum') + '</h3></div>' +
        '<span id="settingsConnBadge" class="conn-badge conn-badge--' + statusTone + '"><span class="dot"></span>' + statusLabel + '</span>' +
      '</div>' +
      '<div class="card-body">' +
        '<form id="cfgForm" novalidate>' +
          '<div class="field">' +
            '<label for="cfgTeam">' + tr('settings.field.team', 'Nama pasukan / daerah') + '</label>' +
            '<input id="cfgTeam" type="text" value="' + UI.esc(cfg.teamLabel) + '" placeholder="' + UI.esc(tr('settings.field.team.ph', 'Pasukan Teknikal ICT Sekolah Daerah Selangau')) + '">' +
          '</div>' +
          '<div class="field">' +
            '<label for="cfgEmail">' + tr('settings.field.email', 'E-mel rasmi PTIS') + ' <span class="muted">' + tr('settings.field.email.note', '(penerima permohonan)') + '</span></label>' +
            '<input id="cfgEmail" type="email" inputmode="email" autocomplete="off" placeholder="' + UI.esc(tr('settings.field.email.ph', 'Contoh: ptis.sekolah@gmail.com')) + '" value="' + UI.esc(cfg.officialEmail) + '">' +
            '<p class="hint">' + tr('settings.field.email.hint1', 'Dipaparkan dalam')
              + ' <a href="#/panduan">' + tr('nav.guide', 'Panduan Laporan') + '</a> '
              + tr('settings.field.email.hint2', 'untuk butang') + ' <strong>' + tr('guide.btn.gmail', 'Buka Gmail') + '</strong> '
              + tr('settings.field.email.hint3', 'dan aplikasi e-mel. Gunakan e-mel rasmi, bukan e-mel peribadi.') + '</p>' +
          '</div>' +
          '<div class="form-actions">' +
            '<button class="btn btn-primary" type="submit" id="saveCfgBtn">' + UI.icon('check') + tr('settings.save', 'Simpan Tetapan') + '</button>' +
          '</div>' +
        '</form>' +
        '<p id="settingsSyncNotice" class="hint settings-sync-error" role="status" hidden></p>' +
      '</div>' +
    '</section>';
  }

  // Paparan baca sahaja untuk ahli/viewer — tiada borang, tiada butang simpan.
  function generalSettingsReadOnly(cfg) {
    return '<section class="card">' +
      '<div class="card-head">' +
        '<div><span class="eyebrow">' + tr('settings.system.eyebrow', 'Sistem') + '</span><h3>' + tr('settings.system.title', 'Tetapan umum') + '</h3></div>' +
        '<span class="version-tag">' + tr('role.viewer', 'Baca sahaja') + '</span>' +
      '</div>' +
      '<div class="card-body">' +
        '<div class="meta-list">' +
          '<div><span>' + tr('settings.field.team', 'Nama pasukan / daerah') + '</span><strong>' + UI.esc(cfg.teamLabel) + '</strong></div>' +
          '<div><span>' + tr('settings.field.email', 'E-mel rasmi PTIS') + '</span><strong>' + UI.esc(cfg.officialEmail || '—') + '</strong></div>' +
        '</div>' +
        '<p class="hint">' + tr('settings.adminOnly', 'Tetapan umum hanya boleh diubah oleh pentadbir PTIS. Hubungi pentadbir untuk sebarang perubahan.') + '</p>' +
      '</div>' +
    '</section>';
  }

  function renderSettings() {
    const cfg = Store.getConfig();
    const remote = Store.isRemote();
    const cache = Store.cacheInfo();
    const statusLabel = !remote ? tr('settings.status.demo', 'Mod Demo')
      : Store.status.offline ? tr('settings.status.offline', 'Luar Talian')
      : Store.status.lastSync ? tr('settings.status.live', 'Bersambung')
      : tr('settings.status.checking', 'Menyemak...');
    const statusTone = !remote ? 'demo' : Store.status.offline ? 'offline' : Store.status.lastSync ? 'live' : 'demo';

    view.innerHTML =
      '<section class="page-head">' +
        '<div class="page-head-main">' +
          '<a class="back-link" href="#/">' + UI.icon('chevron') + tr('page.dashboard', 'Papan Pemuka') + '</a>' +
          '<div class="title-row"><span class="page-icon tone-slate">' + UI.icon('settings') + '</span>' +
          '<div><h2>' + tr('settings.title', 'Tetapan sistem') + '</h2><p>' + tr('settings.sub', 'Tetapan umum, sandaran data dan maklumat aplikasi.') + '</p></div></div>' +
        '</div>' +
      '</section>' +

      '<div class="settings-grid">' +

        (isAdmin() ? generalSettingsCard(cfg, statusTone, statusLabel) : generalSettingsReadOnly(cfg)) +

        '<section class="card">' +
          '<div class="card-head">' +
            '<div><span class="eyebrow">' + tr('settings.data.eyebrow', 'Data') + '</span><h3>' + tr('settings.data.title', 'Sandaran & penyelenggaraan') + '</h3></div>' +
          '</div>' +
          '<div class="card-body">' +
            '<div class="meta-list">' +
              '<div><span>' + tr('settings.meta.mode', 'Mod data') + '</span><strong>' + (remote ? 'Google Sheets' : tr('settings.mode.demoBrowser', 'Demo (pelayar)')) + '</strong></div>' +
              '<div><span>' + tr('settings.meta.cache', 'Rekod cache') + '</span><strong id="settingsCacheCount">' + countLabel('count.records', String(cache.count)) + '</strong></div>' +
              '<div><span>' + tr('settings.meta.newest', 'Cache terakhir') + '</span><strong id="settingsCacheNewest">' + (cache.newest ? UI.fmtDateTime(cache.newest) : '—') + '</strong></div>' +
              '<div><span>' + tr('settings.meta.lastSync', 'Penyegerakan terakhir') + '</span><strong id="settingsLastSync">' + (Store.status.lastSync ? UI.fmtDateTime(Store.status.lastSync) : '—') + '</strong></div>' +
              (AUTH.getSession() ? '<div><span>' + tr('settings.meta.session', 'Log masuk sebagai') + '</span><strong>' + UI.esc(AUTH.getSession().email) + '</strong></div>' : '') +
              (remote ? '<div><span>' + tr('settings.meta.role', 'Peranan') + '</span><strong>' + UI.esc(roleLabel()) + '</strong></div>' : '') +
            '</div>' +
            '<div class="form-actions form-actions--wrap">' +
              '<button class="btn btn-ghost" id="backupBtn">' + UI.icon('download') + tr('settings.btn.backupJson', 'Sandaran JSON') + '</button>' +
              (isAdmin() ? '<button class="btn btn-ghost" id="importBtn">' + UI.icon('upload') + (remote ? tr('settings.btn.restore', 'Pulihkan fail JSON') : tr('settings.btn.import', 'Import JSON')) + '</button>' : '') +
              '<button class="btn btn-ghost" id="reloadBtn">' + UI.icon('refresh') + tr('settings.btn.reload', 'Muat Semula') + '</button>' +
              (!remote && canWrite() ? '<button class="btn btn-danger-ghost" id="resetBtn">' + UI.icon('refresh') + tr('settings.btn.resetDemo', 'Set Semula Demo') + '</button>' : '') +
              (!remote && canWrite() && AUTH.required() ? '<button class="btn btn-ghost" id="connectBtn">' + UI.icon('refresh') + tr('settings.btn.connect', 'Sambung ke Google Sheets') + '</button>' : '') +
              (remote && AUTH.getSession() ? '<button class="btn btn-ghost" id="logoutBtn">' + UI.icon('logout') + tr('settings.btn.logout', 'Log Keluar') + '</button>' : '') +
            '</div>' +
            '<input type="file" id="importFile" accept="application/json,.json" hidden>' +
            '<p class="hint">' + (!isAdmin()
              ? tr('settings.import.adminOnlyHint', 'Pemulihan atau import data hanya boleh dilakukan oleh pentadbir PTIS.')
              : (remote
                ? tr('settings.hint.restore.remote', 'Pemulihan fail JSON menulis semula tab Google Sheets (pentadbir sahaja) selepas sandaran keselamatan automatik.')
                : tr('settings.hint.restore.demo', 'Import JSON menggantikan data demo pada peranti ini.'))) + '</p>' +
          '</div>' +
        '</section>' +

        (isAdmin() ? adminUsersCard() + adminSchoolsCard() : '') +

        (remote ? serverBackupCard() : '') +

        '<section class="card">' +
          '<div class="card-head">' +
            '<div><span class="eyebrow">' + tr('settings.pwa.eyebrow', 'Aplikasi') + '</span><h3>' + tr('settings.pwa.title', 'Pasang pada peranti') + '</h3></div>' +
            '<span class="version-tag">v' + UI.esc(APP_CONFIG.version) + '</span>' +
          '</div>' +
          '<div class="card-body">' +
            '<p class="body-text">' + tr('settings.pwa.desc', 'PTIS ialah aplikasi web progresif (PWA). Pasang pada skrin utama untuk pengalaman seperti aplikasi natif.') + '</p>' +
            '<div class="install-row">' +
              '<button class="btn btn-primary" id="installBtn">' + UI.icon('device') + tr('settings.pwa.install', 'Pasang Aplikasi') + '</button>' +
            '</div>' +
            '<div class="platform-hints">' +
              '<div>' + UI.icon('phone') + '<span><strong>Android</strong>' + tr('settings.pwa.android', 'Menu Chrome → Pasang aplikasi') + '</span></div>' +
              '<div>' + UI.icon('device') + '<span><strong>iPhone / iPad</strong>' + tr('settings.pwa.iosShare', 'Kongsi') + ' ' + UI.icon('chevron') + ' ' + tr('settings.pwa.iosAdd', 'Tambah ke Skrin Utama') + '</span></div>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="card card--about">' +
          '<div class="about-mark"><img src="assets/img/logo.png" alt="PTIS"></div>' +
          '<div>' +
            '<span class="eyebrow">' + tr('settings.about.eyebrow', 'Tentang') + '</span>' +
            '<h3>Pasukan Teknikal ICT Sekolah Daerah Selangau</h3>' +
            '<p class="body-text">' + tr('settings.about.desc', 'Sistem pengurusan data PTIS yang menyatukan pergerakan, pelaporan kunjung bantu, aset dan maklumat pasukan sekolah.') + '</p>' +
            '<div class="about-vm"><strong>' + tr('home.console.vision', 'Visi') + '</strong><p>' + UI.esc(APP_CONFIG.visi) + '</p></div>' +
            '<div class="about-vm"><strong>' + tr('home.console.mission', 'Misi') + '</strong><p>' + UI.esc(APP_CONFIG.misi) + '</p></div>' +
            '<div class="about-tagline">“' + UI.esc(APP_CONFIG.tagline) + '”</div>' +
            '<p class="version-line">PTIS v' + UI.esc(APP_CONFIG.version) + ' · ' + UI.esc(APP_CONFIG.organisation) + '</p>' +
          '</div>' +
        '</section>' +

      '</div>';

    bindSettings();
    bindAdminTools();
    updateModeUI();
    refreshSettingsStatusUI();
  }

  function refreshSettingsStatusUI() {
    const badge = document.getElementById('settingsConnBadge');
    const remote = Store.isRemote();
    const offline = remote && Store.status.offline;
    const cache = Store.cacheInfo();
    // Badge sambungan hanya wujud dalam kad Tetapan umum (pentadbir).
    if (badge) {
      badge.className = 'conn-badge conn-badge--' + (!remote ? 'demo' : offline ? 'offline' : 'live');
      badge.innerHTML = '<span class="dot"></span>' + (!remote ? tr('settings.status.demo', 'Mod Demo')
        : offline ? tr('settings.status.offline', 'Luar Talian')
        : tr('settings.status.live', 'Bersambung'));
    }

    const count = document.getElementById('settingsCacheCount');
    const newest = document.getElementById('settingsCacheNewest');
    const lastSync = document.getElementById('settingsLastSync');
    if (count) count.textContent = countLabel('count.records', String(cache.count));
    if (newest) newest.textContent = cache.newest ? UI.fmtDateTime(cache.newest) : '—';
    if (lastSync) lastSync.textContent = Store.status.lastSync ? UI.fmtDateTime(Store.status.lastSync) : '—';

    const notice = document.getElementById('settingsSyncNotice');
    if (!notice) return;
    if (offline) {
      notice.textContent = tr('settings.sync.interrupted', 'Sambungan terganggu.') + ' '
        + (Store.status.lastError || tr('settings.sync.dataError', 'Tidak dapat membaca data Google Sheets.')) + ' '
        + tr('settings.sync.checkScript', 'Semak tab dan kebenaran Apps Script, kemudian cuba muat semula.');
      notice.hidden = false;
    } else if (remote && Store.status.lastSync && cache.count === 0) {
      notice.textContent = tr('settings.sync.empty', 'Sambungan aktif, tetapi belum ada rekod dalam Google Sheets. Rekod akan muncul selepas ditambah ke hamparan.');
      notice.hidden = false;
    } else {
      notice.hidden = true;
      notice.textContent = '';
    }
  }

  function bindSettings() {
    const form = document.getElementById('cfgForm');

    // Kad Tetapan umum hanya dirender untuk pentadbir, tetapi semak sekali
    // lagi supaya borang tidak boleh dipos melalui DOM yang dimanipulasi.
    async function saveConfigFromForm() {
      if (!isAdmin()) {
        throw new Error(tr('settings.adminOnly', 'Tetapan umum hanya boleh diubah oleh pentadbir PTIS.'));
      }
      const teamLabel = document.getElementById('cfgTeam').value.trim() || tr('settings.field.team.ph', 'Pasukan Teknikal ICT Sekolah Daerah Selangau');
      const officialEmail = document.getElementById('cfgEmail').value.trim();
      if (officialEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(officialEmail)) {
        throw new Error(tr('settings.email.invalid', 'E-mel rasmi PTIS tidak sah. Semak ejaan alamat e-mel.'));
      }
      const prev = Store.getConfig();
      // E-mel rasmi ialah tetapan pelayan (config_set). Simpan dahulu supaya
      // ralat pelayan (cth. FORBIDDEN) tidak meninggalkan perubahan separa.
      await Store.saveOfficialEmail(officialEmail);
      Store.saveConfig({ url: prev.url, token: prev.token, teamLabel: teamLabel });
      state.all = null;
      updateModeUI();
      renderNav();
      updateNavCounts();
      return Store.getConfig();
    }

    if (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const btn = document.getElementById('saveCfgBtn');
        if (btn) UI.setBusy(btn, true, tr('settings.saving', 'Menyimpan...'));
        try {
          await saveConfigFromForm();
          UI.toast(tr('settings.saved', 'Tetapan disimpan.'), 'success');
          renderSettings();
        } catch (err) {
          UI.toast(err && err.message ? err.message : tr('settings.saveFailed', 'Tetapan gagal disimpan.'), 'error', 6500);
          if (btn) UI.setBusy(btn, false);
        }
      });
    }

    /* Kawalan akses/log masuk telah dibuang. */

    const backupBtn = document.getElementById('backupBtn');
    if (backupBtn) {
      backupBtn.addEventListener('click', async function () {
        backupBtn.disabled = true;
        try {
          const data = await Store.exportAll();
          UI.download('PTIS-sandaran-' + UI.todayISO() + '.json', JSON.stringify(data, null, 2), 'application/json');
          UI.toast(tr('settings.backup.downloaded', 'Fail sandaran dimuat turun.'), 'success');
        } catch (err) {
          UI.toast(err.message || tr('settings.backup.failed', 'Sandaran gagal.'), 'error');
        } finally {
          backupBtn.disabled = false;
        }
      });
    }

    const importBtn = document.getElementById('importBtn');
    const importFile = document.getElementById('importFile');
    if (importBtn && importFile) {
      importBtn.addEventListener('click', function () {
        if (!isAdmin()) {
          UI.toast(tr('settings.import.adminOnly', 'Hanya pentadbir boleh memulihkan data daripada fail.'), 'error', 5200);
          return;
        }
        importFile.click();
      });
      importFile.addEventListener('change', async function () {
        if (!isAdmin()) {
          UI.toast(tr('settings.import.adminOnly', 'Hanya pentadbir boleh memulihkan data daripada fail.'), 'error', 5200);
          importFile.value = '';
          return;
        }
        const file = importFile.files && importFile.files[0];
        if (!file) return;
        const live = Store.isRemote();
        try {
          const text = await file.text();
          const payload = JSON.parse(text);
          const ok = await UI.confirm({
            title: live ? tr('settings.restore.title', 'Pulihkan data daripada fail?') : tr('settings.import.title', 'Import data sandaran?'),
            message: live
              ? tr('settings.restore.message', 'Semua data Google Sheets akan diganti dengan kandungan fail ini. Sandaran keselamatan dibuat secara automatik sebelum pemulihan.')
              : tr('settings.import.message', 'Data demo semasa akan diganti dengan kandungan fail ini. Teruskan?'),
            confirmLabel: live ? tr('settings.restore.confirm', 'Pulihkan') : tr('settings.import.confirm', 'Import'),
            danger: true
          });
          if (!ok) return;
          if (live) await Store.restore({ payload: payload });
          else Store.importDemo(payload);
          state.all = null;
          await ensureAll(true);
          UI.toast(live ? tr('settings.restore.done', 'Data dipulihkan daripada fail.')
            : tr('settings.import.done', 'Data sandaran berjaya diimport.'), 'success', 6000);
          renderSettings();
        } catch (err) {
          UI.toast(tr('settings.restore.failedPrefix', 'Pemulihan gagal:') + ' '
            + (err.message || tr('settings.restore.badFormat', 'format tidak dikenali.')), 'error', 6500);
        } finally {
          importFile.value = '';
        }
      });
    }

    /* ---------------------------------------- sandaran & pemulihan Drive */

    const backupNowBtn = document.getElementById('backupNowBtn');
    if (backupNowBtn) {
      backupNowBtn.addEventListener('click', async function () {
        UI.setBusy(backupNowBtn, true, tr('backup.backingUp', 'Menyandarkan...'));
        try {
          const result = await Store.backupNow();
          UI.toast(tr('backup.done', 'Sandaran dibuat: {name}').replace('{name}', result && result.name ? result.name : tr('backup.okSuffix', 'berjaya')), 'success', 6000);
          renderSettings();
        } catch (err) {
          UI.setBusy(backupNowBtn, false);
          UI.toast(err.message || tr('settings.backup.failed', 'Sandaran gagal.'), 'error', 6500);
        }
      });
    }

    const backupRefreshBtn = document.getElementById('backupRefreshBtn');
    if (backupRefreshBtn) {
      backupRefreshBtn.addEventListener('click', function () { renderSettings(); });
    }

    const backupListEl = document.getElementById('backupList');
    if (backupListEl) {
      const loadBackups = async function () {
        backupListEl.innerHTML = '<p class="hint">' + tr('backup.loading', 'Memuatkan senarai sandaran…') + '</p>';
        try {
          const list = await Store.listBackups();
          if (!list || !list.length) {
            backupListEl.innerHTML = '<p class="hint">' + tr('backup.none', 'Belum ada sandaran pada Drive.') + '</p>';
            return;
          }
          backupListEl.innerHTML = list.map(function (b) {
            return '<div class="backup-item"><div><strong>' + UI.esc(b.name) + '</strong>' +
              '<small>' + UI.esc(UI.fmtDateTime(b.at)) + ' · ' + UI.esc(formatBytes(b.size)) + '</small></div>' +
              '<button class="btn btn-ghost btn-sm" type="button" data-restore-backup="' + UI.esc(b.id) + '" data-restore-name="' + UI.esc(b.name) + '">' + UI.icon('refresh') + tr('backup.restore', 'Pulihkan') + '</button></div>';
          }).join('');
        } catch (err) {
          backupListEl.innerHTML = '<p class="hint">' + UI.esc(err.message || tr('backup.loadFailed', 'Gagal memuatkan sandaran.')) + '</p>';
        }
      };

      backupListEl.addEventListener('click', async function (event) {
        const btn = event.target.closest('[data-restore-backup]');
        if (!btn) return;
        const snapshotName = btn.getAttribute('data-restore-name');
        const ok = await UI.confirm({
          title: tr('backup.confirm.title', 'Pulihkan sandaran ini?'),
          message: tr('backup.confirm.message', 'Semua data semasa dalam Google Sheets akan diganti dengan kandungan {name}. Sandaran keselamatan dibuat secara automatik sebelum pemulihan.')
            .replace('{name}', snapshotName),
          confirmLabel: tr('backup.confirm.ok', 'Pulihkan data'),
          cancelLabel: tr('form.cancel', 'Batal'),
          danger: true
        });
        if (!ok) return;
        UI.setBusy(btn, true, tr('backup.restoring', 'Memulihkan...'));
        try {
          const result = await Store.restore({ backupId: btn.getAttribute('data-restore-backup') });
          state.all = null;
          await ensureAll(true);
          UI.toast(tr('backup.restored', 'Data dipulihkan. Sandaran keselamatan: {name}').replace('{name}', result && result.safetyBackup ? result.safetyBackup.name : '—'), 'success', 7000);
          renderSettings();
        } catch (err) {
          UI.setBusy(btn, false);
          UI.toast(err.message || tr('backup.restoreFailed', 'Pemulihan gagal.'), 'error', 7000);
        }
      });

      loadBackups();
    }

    const reloadBtn = document.getElementById('reloadBtn');
    if (reloadBtn) {
      reloadBtn.addEventListener('click', async function () {
        reloadBtn.disabled = true;
        try {
          state.all = null;
          Store.clearCache();
          await ensureAll(true);
          UI.toast(tr('settings.reload.done', 'Data dimuat semula daripada sumber.'), 'success');
          renderSettings();
        } catch (err) {
          UI.toast(err.message || tr('settings.reload.failed', 'Gagal memuat semula.'), 'error');
        } finally {
          reloadBtn.disabled = false;
        }
      });
    }

    const resetBtn = document.getElementById('resetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', async function () {
        const ok = await UI.confirm({
          title: tr('settings.reset.title', 'Set semula data demo?'),
          message: tr('settings.reset.message', 'Semua perubahan pada data demo akan dipadam dan diganti dengan data contoh asal.'),
          confirmLabel: tr('settings.reset.confirm', 'Set semula'),
          danger: true
        });
        if (!ok) return;
        Store.resetDemo();
        state.all = null;
        await ensureAll(true);
        UI.toast(tr('settings.reset.done', 'Data demo telah diset semula.'), 'success');
        renderSettings();
      });
    }

    const connectBtn = document.getElementById('connectBtn');
    if (connectBtn) {
      connectBtn.addEventListener('click', function () {
        if (Store.setMode) Store.setMode('live');
        Store.saveConfig({ url: APP_CONFIG.appsScriptUrl });
        location.reload();
      });
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () { AUTH.signOut(); });
    }

    const installBtn = document.getElementById('installBtn');
    if (installBtn) {
      installBtn.addEventListener('click', async function () {
        if (installPrompt) {
          installPrompt.prompt();
          const choice = await installPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            UI.toast(tr('settings.install.done', 'Aplikasi sedang dipasang.'), 'success');
          }
          installPrompt = null;
          return;
        }
        const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
        UI.toast(iOS
          ? tr('settings.install.ios', 'iPhone/iPad: tekan butang Kongsi, kemudian "Tambah ke Skrin Utama".')
          : tr('settings.install.other', 'Gunakan menu pelayar → "Pasang aplikasi" atau "Tambah ke skrin utama".'), 'info', 6000);
      });
    }
  }

  /* ============================================================== export */

  function csvCell(value) {
    const s = String(value === undefined || value === null ? '' : value);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function exportCSV(key) {
    const mod = MODULES[key];
    const rows = filteredRows(key);
    if (!rows.length) {
      UI.toast(tr('export.empty', 'Tiada rekod untuk dieksport.'), 'error');
      return;
    }
    const lines = [visibleFields(mod).map(function (f) { return csvCell(f.label); }).join(',')];
    rows.forEach(function (r) {
      lines.push(visibleFields(mod).map(function (f) {
        if (f.type === 'file') {
          return csvCell(parseAttachments(r[f.key]).map(function (a) { return a.name + ' ' + a.url; }).join('; '));
        }
        return csvCell(r[f.key]);
      }).join(','));
    });
    const content = '\uFEFF' + lines.join('\r\n');
    UI.download('PTIS-' + mod.short.replace(/\s+/g, '-') + '-' + UI.todayISO() + '.csv', content, 'text/csv;charset=utf-8');
    UI.toast(tr('export.done', '{n} rekod dieksport ke CSV.').replace('{n}', String(rows.length)), 'success');
  }

  /* ============================================================== events */

  function bindGlobal() {
    menuBtn.addEventListener('click', function () {
      if (document.getElementById('sidebar').classList.contains('open')) closeSidebar();
      else openSidebar();
    });
    scrim.addEventListener('click', closeSidebar);

    document.getElementById('avatarBtn').addEventListener('click', function () {
      location.hash = '#/tetapan';
    });

    document.getElementById('refreshBtn').addEventListener('click', async function () {
      const btn = this;
      if (btn.classList.contains('spinning')) return;
      btn.classList.add('spinning');
      try {
        state.all = null;
        if (Store.isRemote()) Store.clearCache();
        await ensureAll(true);
        UI.toast(tr('settings.data.reloaded', 'Data dimuat semula.'), 'success');
        renderCurrent();
        closeSidebar();
      } finally {
        setTimeout(function () { btn.classList.remove('spinning'); }, 500);
      }
    });

    document.addEventListener('click', function (event) {
      const actionEl = event.target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.getAttribute('data-action');
        const key = actionEl.getAttribute('data-key');
        const id = actionEl.getAttribute('data-id');

        if (action === 'go-live') { event.preventDefault(); connectLive(); return; }
        if (action === 'retry-sync') { event.preventDefault(); ensureAll(true).then(function () { renderHome(); }).catch(function () {}); return; }
        if (action === 'new') {
          event.preventDefault();
          // Butang "Rekod Pergerakan" pada profil sekolah menghantar kod dan nama
          // sekolah, jadi borang baharu terbuka dengan sekolah sudah terisi.
          const preset = {};
          const presetKod = actionEl.getAttribute('data-preset-kod');
          const presetSekolah = actionEl.getAttribute('data-preset-sekolah');
          if (presetKod) preset.kodSekolah = presetKod;
          if (presetSekolah) preset.sekolah = presetSekolah;
          openForm(key, undefined, Object.keys(preset).length ? preset : undefined);
          return;
        }
        if (action === 'edit') { event.preventDefault(); event.stopPropagation(); UI.closeModal(); openForm(key, id); return; }
        if (action === 'detail') { event.preventDefault(); event.stopPropagation(); openDetail(key, id); return; }
        if (action === 'delete') { event.preventDefault(); event.stopPropagation(); deleteRecord(key, id); return; }
        if (action === 'export') { event.preventDefault(); exportCSV(key); return; }
        if (action === 'more') {
          event.preventDefault();
          state.limit[key] = (state.limit[key] || 25) + 25;
          renderList(key);
          return;
        }
        if (action === 'clear-filter') {
          state.search[key] = '';
          state.filter[key] = '';
          state.limit[key] = 25;
          renderModule(key);
          return;
        }
        if (action === 'open-sidebar') { event.preventDefault(); openSidebar(); return; }
      }

      const rowEl = event.target.closest('[data-row]');
      if (rowEl && !event.target.closest('[data-action]') && !event.target.closest('a')) {
        openDetail(rowEl.getAttribute('data-key'), rowEl.getAttribute('data-id'));
      }

      const navLink = event.target.closest('.sidebar a, .bottomnav a');
      if (navLink) closeSidebar();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeSidebar();
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-row]')) {
        event.preventDefault();
        openDetail(event.target.getAttribute('data-key'), event.target.getAttribute('data-id'));
      }
    });

    document.addEventListener('input', function (event) {
      const input = event.target;
      if (input.matches('[data-action="search"]')) {
        const key = input.getAttribute('data-key');
        state.search[key] = input.value;
        state.limit[key] = 25;
        clearTimeout(searchTimers[key]);
        searchTimers[key] = setTimeout(function () { renderList(key); }, 180);
      }
    });

    document.addEventListener('change', function (event) {
      const sel = event.target;
      if (sel.matches('[data-filter]')) {
        const key = sel.getAttribute('data-filter');
        state.filter[key] = sel.value;
        state.limit[key] = 25;
        renderList(key);
      }
    });
  }

  function openSidebar() {
    document.getElementById('sidebar').classList.add('open');
    scrim.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    if (window.innerWidth < 900) document.body.classList.add('no-scroll');
  }

  function closeSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    scrim.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
    if (!document.getElementById('drawer-root').children.length && !document.getElementById('modal-root').children.length) {
      document.body.classList.remove('no-scroll');
    }
  }

  /* ============================================================ skeleton */

  function skeletonHTML(kind) {
    if (kind === 'home') {
      return '<div class="skeleton-page" aria-hidden="true">' +
        '<div class="sk sk-hero"></div>' +
        '<div class="sk-row">' + '<div class="sk sk-kpi"></div>'.repeat(4) + '</div>' +
        '<div class="sk sk-line"></div>' +
        '<div class="sk-row">' + '<div class="sk sk-card"></div>'.repeat(3) + '</div>' +
        '</div>';
    }
    return '<div class="skeleton-page" aria-hidden="true">' +
      '<div class="sk sk-line"></div>' +
      '<div class="sk sk-title"></div>' +
      '<div class="sk-row">' + '<div class="sk sk-kpi"></div>'.repeat(3) + '</div>' +
      '<div class="sk sk-table"></div>' +
      '</div>';
  }

  /* -------------------------------------------------------------- start */
  init();
})();
