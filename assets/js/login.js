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
