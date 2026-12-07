/* Jaring keselamatan: tunjuk butang pemulihan hanya jika skrip utama
       benar-benar gagal boot (cache lama / rangkaian), dan buang sendiri
       sebaik sahaja aplikasi memberi tanda hayat — sambungan perlahan di
       luar bandar tidak lagi terkunci pada skrin pemulihan. */
    (function () {
      var shown = false;
      var box = null;
      var graceTimer = null;
      var pollTimer = null;
      var pollCount = 0;
      var observer = null;

      function resetAndReload(btn) {
        if (btn) { btn.disabled = true; btn.textContent = 'Memuat semula…'; }
        var jobs = [];
        try {
          if (window.caches && caches.keys) jobs.push(caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (k) { return caches.delete(k); }));
          }));
        } catch (e) { /* abaikan */ }
        try {
          if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
            jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(regs.map(function (r) { return r.unregister(); }));
            }));
          }
        } catch (e) { /* abaikan */ }
        Promise.all(jobs).catch(function () {}).then(function () {
          location.replace(location.pathname + '?r=' + Date.now());
        });
      }

      // Tanda hayat aplikasi: #view sudah ada kandungan (skeleton/route pertama
      // dilukis oleh app.js) atau app menyiarkan peristiwa app-ready.
      function appAlive() {
        if (window.__ptisReady) return true;
        var v = document.getElementById('view');
        return !!(v && v.children.length);
      }

      function stopWatching() {
        if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (observer) { try { observer.disconnect(); } catch (e) {} observer = null; }
      }

      function dismiss() {
        if (box && box.parentNode) box.parentNode.removeChild(box);
        box = null;
        shown = false;
        stopWatching();
      }

      // Pantau hayat app dari saat skrip ini berjalan, bukan hanya pada satu
      // takat masa: bila #view mula berisi, overlay (jika ada) terus hilang.
      function watch() {
        var v = document.getElementById('view');
        if (v && !observer && window.MutationObserver) {
          observer = new MutationObserver(function () { if (appAlive()) dismiss(); });
          try { observer.observe(v, { childList: true, subtree: true }); } catch (e) { observer = null; }
        }
        if (!pollTimer) {
          pollTimer = setInterval(function () {
            pollCount++;
            if (appAlive()) { dismiss(); return; }
            if (pollCount > 300) stopWatching(); // ~4 minit: berhenti mengintai
          }, 800);
        }
      }

      function recover() {
        if (shown) return;
        if (appAlive()) { stopWatching(); return; }
        shown = true;

        box = document.createElement('div');
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;inset:0;z-index:2000;display:flex;flex-direction:column;' +
          'align-items:center;justify-content:center;gap:12px;padding:28px;text-align:center;' +
          'background:#0b0d10;color:#e7ebf0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';

        var h = document.createElement('h2');
        h.textContent = 'Aplikasi tidak dapat dimuatkan';
        h.style.cssText = 'margin:0;font-size:19px;';

        var p = document.createElement('p');
        p.textContent = 'Kemungkinan pelayar menyimpan versi lama. Tekan butang di bawah untuk memuat semula.';
        p.style.cssText = 'margin:0;max-width:340px;font-size:13.5px;line-height:1.5;color:#9aa6b2;';

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Muat semula';
        btn.style.cssText = 'margin-top:6px;padding:11px 22px;border-radius:10px;border:0;cursor:pointer;' +
          'font:inherit;font-weight:600;background:#3d7cf2;color:#fff;';
        btn.addEventListener('click', function () { resetAndReload(btn); });

        // Pautan keluar supaya pengguna tidak terperangkap jika app sebenarnya
        // masih memuat; overlay tetap akan hilang sendiri bila app hidup.
        var close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Teruskan tanpa memuat semula';
        close.style.cssText = 'margin-top:2px;padding:8px 14px;border-radius:8px;border:0;cursor:pointer;' +
          'font:inherit;font-size:12.5px;background:transparent;color:#8fa3ba;text-decoration:underline;';
        close.addEventListener('click', dismiss);

        box.appendChild(h);
        box.appendChild(p);
        box.appendChild(btn);
        box.appendChild(close);
        document.body.appendChild(box);

        watch();
      }

      window.addEventListener('app-ready', dismiss);
      window.addEventListener('ptis:ready', dismiss);

      window.addEventListener('error', function (event) {
        var t = event.target;
        if (t && t !== window && t.tagName !== 'SCRIPT' && t.tagName !== 'LINK') return;
        // Beri app satu gelung untuk boot sebelum menuduhnya gagal.
        setTimeout(recover, 1200);
      }, true);

      // Beri masa muatan perlahan (luar bandar) sebelum menganggap app gagal;
      // recover() sendiri menyemak hayat app dan watch() membuang overlay
      // sebaik sahaja app benar-benar hidup.
      watch();
      graceTimer = setTimeout(function () {
        graceTimer = null;
        recover();
      }, 6000);
    })();

(function () {
      var A = window.Auth;
      var S = window.Store;

      function resetAndReload() {
        var jobs = [];
        try {
          if (window.caches && caches.keys) jobs.push(caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (k) { return caches.delete(k); }));
          }));
        } catch (e) { /* abaikan */ }
        try {
          if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
            jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(regs.map(function (r) { return r.unregister(); }));
            }));
          }
        } catch (e) { /* abaikan */ }
        Promise.all(jobs).catch(function () {}).then(function () {
          location.replace('login.html?r=' + Date.now());
        });
      }

      document.getElementById('authReset').addEventListener('click', resetAndReload);

      if (!A || !A.required || !A.required() || (A.getSession && A.getSession())) {
        location.replace('index.html');
        return;
      }

      if (typeof A.renderLogin !== 'function') {
        var err = document.getElementById('authError');
        err.textContent = 'Skrip log masuk tidak dimuatkan. Tekan "Kosongkan cache" di bawah.';
        err.hidden = false;
        return;
      }

      A.renderLogin({
        onDemo: function () {
          // Jangan kosongkan URL Google Sheets; hanya tandakan mod demo.
          if (S && S.setMode) {
            S.setMode('demo');
          } else if (S && S.saveConfig) {
            S.saveConfig({ url: '' });
          }
          location.replace('index.html');
        }
      });
    })();
