/* ==========================================================================
   PTIS · Pengesahan (Log masuk Google)
   Aktif apabila APP_CONFIG.auth.clientId diisi. Pelayan (Code.gs) juga
   mengesahkan token setiap permintaan menggunakan GOOGLE_CLIENT_ID yang sama.
   Skrin log masuk ialah halaman berasingan (login.html).
   ========================================================================== */
(function () {
  'use strict';

  const SESSION_KEY = 'ptis.auth.v1';
  const CACHE_PREFIX = 'ptis.cache.v1.';
  const GIS_SRC = 'https://accounts.google.com/gsi/client';
  let gisPromise = null;

  function getConfig() {
    const cfg = (window.APP_CONFIG && APP_CONFIG.auth) || {};
    return {
      clientId: String(cfg.clientId || '').trim(),
      allowedDomains: (cfg.allowedDomains || []).map(function (d) { return String(d).toLowerCase(); })
    };
  }

  function domainOf(email) {
    const value = String(email || '').trim().toLowerCase();
    const at = value.lastIndexOf('@');
    return at >= 0 ? value.slice(at + 1) : '';
  }

  function initials(name, email) {
    const source = String(name || '').trim() || String(email || '').split('@')[0];
    const parts = source.replace(/[._-]+/g, ' ').split(/\s+/).filter(Boolean);
    if (!parts.length) return 'PT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function decodeJwt(token) {
    try {
      const part = String(token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(atob(part).split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      return JSON.parse(json);
    } catch (e) {
      return {};
    }
  }

  function readSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!s || !s.token || !s.exp || s.exp * 1000 - 60000 < Date.now()) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return s;
    } catch (e) {
      return null;
    }
  }

  function isAllowedEmail(email) {
    return Boolean(email) && getConfig().allowedDomains.indexOf(domainOf(email)) >= 0;
  }

  function required() {
    return Boolean(getConfig().clientId);
  }

  function clearCache() {
    Object.keys(localStorage).forEach(function (key) {
      if (key.indexOf(CACHE_PREFIX) === 0) localStorage.removeItem(key);
    });
    // Cache peranan mesti dibuang apabila akaun berubah.
    localStorage.removeItem('ptis.role.v1');
  }

  // Dipanggil oleh index.html apabila log masuk diperlukan: buang cache tempatan, kemudian ke halaman log masuk.
  function requireSignIn() {
    clearCache();
    location.replace('login.html');
  }

  function loadGis() {
    if (window.google && google.accounts && google.accounts.id) return Promise.resolve();
    if (!gisPromise) {
      gisPromise = new Promise(function (resolve, reject) {
        const script = document.createElement('script');
        script.src = GIS_SRC;
        script.async = true;
        script.onload = resolve;
        script.onerror = function () {
          gisPromise = null;
          reject(new Error('Gagal memuatkan log masuk Google. Semak sambungan internet.'));
        };
        document.head.appendChild(script);
      });
    }
    return gisPromise;
  }

  function showError(message) {
    const el = document.getElementById('authError');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function handleCredential(response) {
    const payload = decodeJwt(response.credential);
    if (payload.email_verified !== true || !isAllowedEmail(payload.email)) {
      showError('Akaun ' + (payload.email || '') + ' tidak dibenarkan. Gunakan akaun rasmi (' +
        getConfig().allowedDomains.join(', ') + ').');
      return;
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      token: response.credential,
      email: payload.email,
      name: payload.name || '',
      exp: payload.exp
    }));
    // Log masuk sentiasa membawa kembali ke data sebenar (Google Sheets).
    if (window.Store && Store.setMode) Store.setMode('live');
    location.replace('index.html');
  }

  // Dipanggil oleh login.html sahaja.
  function renderLogin(options) {
    const cfg = getConfig();
    const domains = document.getElementById('authDomains');
    if (domains) domains.textContent = cfg.allowedDomains.join(', ');

    const demo = document.getElementById('authDemo');
    if (demo && options && options.onDemo) demo.addEventListener('click', options.onDemo);

    loadGis().then(function () {
      google.accounts.id.initialize({
        client_id: cfg.clientId,
        callback: handleCredential,
        auto_select: false,
        // Teks butang GIS ikut bahasa ini ("Log masuk dengan Google"),
        // bukan teks Inggeris lalai.
        locale: 'ms'
      });
      // GIS menguatkuasakan lebar minimum sendiri untuk butang `large`
      // (±350px dengan teks + logo), dan mengabaikan `width` yang lebih kecil.
      // Jadi pilih saiz butang berdasarkan ruang yang benar-benar ada:
      // `medium` (±240px) untuk kad sempit, `large` hanya bila ruang cukup.
      const holder = document.getElementById('authButton');
      const avail = holder && holder.clientWidth ? holder.clientWidth : 280;
      const size = avail >= 350 ? 'large' : 'medium';
      const btnWidth = Math.max(200, Math.min(400, Math.floor(avail)));
      google.accounts.id.renderButton(holder, {
        theme: 'filled_black',
        size: size,
        shape: 'pill',
        text: 'signin_with',
        logo_alignment: 'left',
        width: btnWidth
      });
      syncGoogleButtonWidth(holder);
      // Jika GIS menolak origin ini (403 "origin is not allowed"), butang
      // tidak akan muncul langsung. Beri mesej yang boleh difahami, bukan
      // ruang kosong. Butang yang kelihatan ialah lapisan kita sendiri, jadi
      // semak iframe GIS dengan tepat.
      setTimeout(function () {
        if (holder && !holder.querySelector('iframe')) {
          showError('Butang log masuk Google tidak dapat dimuatkan. Alamat laman ini belum dibenarkan dalam tetapan Google. Hubungi pentadbir PTIS.');
        }
      }, 4000);
    }).catch(function (err) {
      showError(err.message);
    });
  }

  // Butang GIS menetapkan lebarnya sendiri (minimum ±350px untuk `large`),
  // jadi butang demo di bawahnya kelihatan tidak sejajar. Ukur pil GIS itu
  // dan dedahkan sebagai --gsi-w supaya butang demo boleh mengikut lebarnya.
  function syncGoogleButtonWidth(holder) {
    if (!holder) return;
    let tries = 0;

    const measure = function () {
      tries += 1;
      const avail = holder.clientWidth;
      if (!avail) return false;

      let pill = 0;
      const nodes = holder.querySelectorAll('*');
      for (let i = 0; i < nodes.length; i++) {
        const w = nodes[i].getBoundingClientRect().width;
        // Pil GIS lebih sempit daripada bekas penuh; ambil yang terlebar.
        if (w > pill && w < avail - 1) pill = w;
      }
      if (!pill) return false;

      document.documentElement.style.setProperty('--gsi-w', Math.round(pill) + 'px');
      return true;
    };

    if (measure()) return;
    const timer = setInterval(function () {
      if (measure() || tries > 24) clearInterval(timer);
    }, 100);
  }

  function signOut() {
    localStorage.removeItem(SESSION_KEY);
    clearCache();
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    location.replace('login.html');
  }

  window.Auth = {
    getConfig: getConfig,
    required: required,
    getSession: readSession,
    getSessionToken: function () {
      const s = readSession();
      return s ? s.token : '';
    },
    initials: initials,
    domainOf: domainOf,
    isAllowedEmail: isAllowedEmail,
    decodeJwt: decodeJwt,
    requireSignIn: requireSignIn,
    renderLogin: renderLogin,
    signOut: signOut,
    handleAuthError: function () {
      localStorage.removeItem(SESSION_KEY);
      requireSignIn();
    }
  };
})();
