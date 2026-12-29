# GAMET PRO — Frontend (GitHub Pages)

Frontend web statis untuk **GAMET PRO (Sistem Monitoring Ganti kWH Meter & Work Order)** yang di-hosting di **GitHub Pages** dan terhubung ke backend **Google Apps Script (API-only)** melalui `fetch()`.

## Arsitektur
- **Frontend**: GitHub Pages (`index.html`, `styles.css`, `config.js`, `api-bridge.js`, `app.js`, `manifest.json`, `icon.svg`).
- **Backend API & Database**: Google Apps Script Web App (`doPost` JSON RPC router) + Google Sheets + Google Drive (foto dokumentasi).
- **Integrasi FSO**: Poller PC Lokal + Caddy + Cloudflare Quick Tunnel (seluruh kredensial dan secret tersimpan aman di backend GAS & PC lokal, tidak ada di repository ini).

## Konfigurasi
Jika URL deployment Google Apps Script berubah, cukup perbarui `apiUrl` pada file `config.js`.
