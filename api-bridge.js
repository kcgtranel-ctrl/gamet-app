// Bridge kompatibilitas google.script.run -> fetch() ke Google Apps Script API (doPost)
(function (global) {
  'use strict';

  function getApiUrl_() {
    const cfg = global.GAMET_CONFIG || {};
    const url = String(cfg.apiUrl || '').trim();
    if (!url) throw new Error('Konfigurasi GAMET_CONFIG.apiUrl belum diatur.');
    return url;
  }

  function getTimeoutMs_() {
    const cfg = global.GAMET_CONFIG || {};
    const ms = Number(cfg.requestTimeoutMs);
    return (ms && ms >= 5000) ? ms : 90000;
  }

  function getSessionToken_() {
    try {
      return String(global.sessionStorage.getItem('gp-session-token') || '').trim();
    } catch (e) {
      return '';
    }
  }

  function invokeGasRpc_(rpcName, args, onSuccess, onFailure, userObject) {
    let url = '';
    try {
      url = getApiUrl_();
    } catch (cfgErr) {
      if (typeof onFailure === 'function') onFailure(cfgErr, userObject);
      return;
    }

    const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, getTimeoutMs_()) : null;

    const payload = {
      rpc: rpcName,
      args: Array.prototype.slice.call(args || []),
      sessionToken: getSessionToken_()
    };

    // Content-Type text/plain menghindari CORS preflight OPTIONS pada redirect 302 Google Apps Script.
    fetch(url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    })
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error('Server API mengembalikan status HTTP ' + resp.status + '.');
        }
        return resp.text();
      })
      .then(function (text) {
        let data = null;
        try {
          data = JSON.parse(text);
        } catch (parseErr) {
          throw new Error('Respon server bukan JSON valid. Pastikan Web App GAS sudah di-deploy dengan akses Anyone.');
        }
        if (!data || data.ok !== true) {
          const code = data && data.code ? String(data.code) : 'API_ERROR';
          const msg = (data && data.message) ? String(data.message) : 'Permintaan API gagal diproses.';
          if (code === 'SESSION_EXPIRED') {
            try { global.sessionStorage.removeItem('gp-session-token'); } catch (e) {}
            const appView = document.getElementById('app-view');
            if (appView && !appView.classList.contains('hidden') && typeof global.logout === 'function') {
              try { global.logout(); } catch (e) {}
            }
          }
          const err = new Error(msg);
          err.code = code;
          throw err;
        }
        if (typeof onSuccess === 'function') {
          onSuccess(data.result, userObject);
        }
      })
      .catch(function (err) {
        let finalErr = err;
        if (err && err.name === 'AbortError') {
          finalErr = new Error('Koneksi ke server melebihi batas waktu. Periksa jaringan lalu coba lagi.');
        } else if (!(err instanceof Error)) {
          finalErr = new Error(String(err || 'Gagal terhubung ke server API.'));
        }
        if (typeof onFailure === 'function') {
          onFailure(finalErr, userObject);
        } else {
          console.error('[GAMET API][' + rpcName + ']', finalErr);
        }
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
      });
  }

  function createRunner_(state) {
    const cur = state || { onSuccess: null, onFailure: null, userObject: undefined };
    return new Proxy({}, {
      get: function (_target, prop) {
        if (prop === 'withSuccessHandler') {
          return function (fn) {
            return createRunner_({ onSuccess: fn, onFailure: cur.onFailure, userObject: cur.userObject });
          };
        }
        if (prop === 'withFailureHandler') {
          return function (fn) {
            return createRunner_({ onSuccess: cur.onSuccess, onFailure: fn, userObject: cur.userObject });
          };
        }
        if (prop === 'withUserObject') {
          return function (obj) {
            return createRunner_({ onSuccess: cur.onSuccess, onFailure: cur.onFailure, userObject: obj });
          };
        }
        if (typeof prop === 'string') {
          return function () {
            invokeGasRpc_(prop, arguments, cur.onSuccess, cur.onFailure, cur.userObject);
          };
        }
        return undefined;
      }
    });
  }

  // Hanya aktifkan bridge saat berjalan di luar lingkungan iframe Google Apps Script
  if (!global.google || !global.google.script || !global.google.script.run) {
    global.google = global.google || {};
    global.google.script = global.google.script || {};
    Object.defineProperty(global.google.script, 'run', {
      configurable: true,
      enumerable: true,
      get: function () {
        return createRunner_(null);
      }
    });
  }
})(window);
