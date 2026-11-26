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
        auto_select: false
      });
      // Lebar butang Google mesti mengikut bekas. GIS mengabaikan `width`
      // apabila teks + logo memerlukan ruang lebih (butang large ~350px),
      // jadi butang diukur selepas render dan diskalakan jika melimpah.
      const holder = document.getElementById('authButton');
      const avail = holder && holder.clientWidth ? holder.clientWidth : 280;
      const btnWidth = Math.max(200, Math.min(400, Math.floor(avail)));
      google.accounts.id.renderButton(holder, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        logo_alignment: 'left',
        width: btnWidth
      });
      fitGoogleButton(holder);
    }).catch(function (err) {
      showError(err.message);
    });
  }

  // Butang GIS ialah div/iframe berlebar tetap yang tidak boleh dikecilkan
  // melalui pilihan `width`. Ukur selepas render; jika lebih lebar daripada
  // bekas, skala turun supaya tepi kanan bulat tidak terpotong.
  function fitGoogleButton(holder) {
    if (!holder) return;
    let attempts = 0;

    const apply = function () {
      attempts += 1;
      const btn = holder.firstElementChild;
      const avail = holder.clientWidth;
      if (!btn || !avail) return false;

      const rect = btn.getBoundingClientRect();
      if (!rect.width) return false;
      if (rect.width <= avail + 1) {
        btn.style.transform = '';
        btn.style.transformOrigin = '';
        holder.style.height = '';
        return true;
      }
      const k = avail / rect.width;
      btn.style.transformOrigin = 'left center';
      btn.style.transform = 'scale(' + k.toFixed(4) + ')';
      holder.style.height = Math.round(rect.height * k) + 'px';
      return true;
    };

    if (apply()) return;
    const timer = setInterval(function () {
      if (apply() || attempts > 20) clearInterval(timer);
    }, 120);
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
