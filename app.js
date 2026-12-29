let currentUser = null;
  let gpSessionToken = '';
  let woRows = [];
  let woBelumRows = [];
  let woSedangRows = [];
  let woSudahRows = [];
  let woFsoNoFotoRows = [];
  let activeWoBucket = 'FSO_BELUM_PROSES';
  let masterCache = {};
  let selectedWoRows = new Set();
  const appCache_ = {
    ownerKey: '',
    loadedAt: '',
    dataVersion: '',
    wo: null,
    dashboard: null,
    petugasList: null,
    adminData: null,
    dirty: { wo: false, dashboard: false, petugas: false, admin: false }
  };
  let appBootstrapPromise_ = null;
  let versionCheckRunning_ = false;
  let lastVersionCheckMs_ = 0;
  // Polling adaptif: 30 dtk -> 60 dtk -> 120 dtk setelah 10x cek berturut-turut tanpa perubahan.
  // Ditambah jitter acak agar perangkat tidak memanggil server pada detik yang sama.
  const GP_VERSION_POLL_STEPS_MS_ = [30000, 60000, 120000];
  const GP_VERSION_POLL_STREAK_PER_STEP_ = 10;
  const GP_VERSION_POLL_JITTER_MS_ = 5000;
  const GP_CHART_JS_URL_ = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
  const GP_LEAFLET_CSS_URL_ = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css';
  const GP_LEAFLET_JS_URL_ = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
  let versionNoChangeStreak_ = 0;
  function getAppOwnerKey_() {
    return currentUser ? (String(currentUser.username || '') + '|' + String(currentUser.role || '')) : '';
  }
  function clearAppCache_() {
    appCache_.ownerKey = '';
    appCache_.loadedAt = '';
    appCache_.dataVersion = '';
    appCache_.wo = null;
    appCache_.dashboard = null;
    appCache_.petugasList = null;
    appCache_.adminData = null;
    appCache_.dirty = { wo: false, dashboard: false, petugas: false, admin: false };
    appBootstrapPromise_ = null;
    versionCheckRunning_ = false;
    lastVersionCheckMs_ = 0;
    versionNoChangeStreak_ = 0;
    woRows = [];
    woBelumRows = [];
    woSedangRows = [];
    woSudahRows = [];
    woFsoNoFotoRows = [];
    dash = null;
  }
  function markAppCacheDirty_(parts) {
    (parts || ['wo', 'dashboard']).forEach(function(k) {
      if (Object.prototype.hasOwnProperty.call(appCache_.dirty, k)) appCache_.dirty[k] = true;
    });
  }
  function showLoader(text) {
    document.getElementById('loader-text').innerText = text || 'Memproses...';
    document.getElementById('loader').classList.remove('hidden');
  }
  function hideLoader() {
    document.getElementById('loader').classList.add('hidden');
  }
  function escapeJsStr(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, ' ');
  }
  function escapeHtmlAttr_(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  function getTimeGreeting(userName) {
    const hour = new Date().getHours();
    let salam = 'Selamat malam';
    if (hour >= 4 && hour < 11) {
      salam = 'Selamat pagi';
    } else if (hour >= 11 && hour < 15) {
      salam = 'Selamat siang';
    } else if (hour >= 15 && hour < 18) {
      salam = 'Selamat sore';
    }
    return salam + ', ' + (userName || 'Pengguna');
  }
  function updateGreetingBanner() {
    const greeting = currentUser ? getTimeGreeting(currentUser.nama) : 'Selamat datang';
    const el = document.getElementById('greeting-banner');
    if (el && currentUser) el.innerText = greeting;
    const ptEl = document.getElementById('pt-greeting-banner');
    if (ptEl && currentUser) ptEl.innerText = greeting;
  }
  // ================= POPVIEW STATUS FSO (MENGIKUTI LETAK ICON) =================
  function openPopoverFromElement(btnEl, event) {
    if (!btnEl) return;
    const title = btnEl.getAttribute('data-pop-title') || 'Status FSO';
    const desc = btnEl.getAttribute('data-pop-desc') || '-';
    showStatusPopover(event, title, desc, btnEl);
  }
  function showStatusPopover(event, title, desc, explicitAnchor) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    const pop = document.getElementById('status-popover');
    if (!pop) return;
    document.getElementById('popover-title').innerText = title || 'Status FSO';
    document.getElementById('popover-desc').innerText = desc || '-';
    pop.classList.remove('hidden');
    const popRect = pop.getBoundingClientRect();
    const popW = popRect.width || 290;
    const popH = popRect.height || 105;
    let leftPos = 16;
    let topPos = 80;
    const anchorEl = explicitAnchor || (
      (event && event.currentTarget && event.currentTarget.closest)
        ? (event.currentTarget.closest('.status-icon-btn') || event.currentTarget)
        : null
    );
    if (anchorEl && anchorEl.getBoundingClientRect) {
      const r = anchorEl.getBoundingClientRect();
      // Tempatkan tepat di samping kiri ikon; jika mepet kiri, tempatkan di kanan/bawah/atas ikon
      if (r.left - popW - 10 >= 10) {
        leftPos = r.left - popW - 10;
      } else if (r.right + 10 + popW <= window.innerWidth - 10) {
        leftPos = r.right + 10;
      } else {
        leftPos = Math.min(window.innerWidth - popW - 10, Math.max(10, r.left + (r.width / 2) - (popW / 2)));
      }
      topPos = r.top + (r.height / 2) - (popH / 2);
      if (topPos + popH > window.innerHeight - 10) {
        topPos = window.innerHeight - popH - 10;
      }
      if (topPos < 10) {
        topPos = 10;
      }
    }
    pop.style.left = Math.round(leftPos) + 'px';
    pop.style.top = Math.round(topPos) + 'px';
  }
  let popoverHideTimer_ = null;
  function cancelPopoverHide_() {
    if (popoverHideTimer_) {
      clearTimeout(popoverHideTimer_);
      popoverHideTimer_ = null;
    }
  }
  function schedulePopoverHide_(delayMs) {
    cancelPopoverHide_();
    popoverHideTimer_ = setTimeout(function() {
      popoverHideTimer_ = null;
      closeStatusPopover();
    }, delayMs == null ? 130 : delayMs);
  }
  function closeStatusPopover() {
    cancelPopoverHide_();
    const pop = document.getElementById('status-popover');
    if (pop) pop.classList.add('hidden');
  }
  document.addEventListener('click', function(e) {
    const btn = e.target.closest ? e.target.closest('.status-icon-btn') : null;
    if (btn && btn.hasAttribute('data-pop-title') && !btn.hasAttribute('onclick')) {
      openPopoverFromElement(btn, e);
      return;
    }
    const pop = document.getElementById('status-popover');
    if (!pop || pop.classList.contains('hidden')) return;
    if (!pop.contains(e.target)) {
      closeStatusPopover();
    }
  });
  // Hover popupview untuk semua ikon STATUS & AKSI di desktop (tanpa terpotong batas tabel)
  const canHoverPointer_ = !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (canHoverPointer_) {
    document.addEventListener('mouseover', function(e) {
      const pop = document.getElementById('status-popover');
      if (pop && pop.contains(e.target)) {
        cancelPopoverHide_();
        return;
      }
      const trigger = e.target.closest ? e.target.closest('[data-pop-title]') : null;
      if (trigger) {
        cancelPopoverHide_();
        openPopoverFromElement(trigger, null);
      }
    });
    document.addEventListener('mouseout', function(e) {
      const fromTrigger = e.target.closest ? e.target.closest('[data-pop-title], #status-popover') : null;
      if (!fromTrigger) return;
      const toEl = e.relatedTarget;
      if (toEl && toEl.closest && toEl.closest('[data-pop-title], #status-popover')) return;
      schedulePopoverHide_(130);
    });
  }
  window.addEventListener('scroll', closeStatusPopover, true);
  window.addEventListener('resize', closeStatusPopover);
  function renderFsoIcon(w) {
    const rawStatus = String((w && w.fsoStatus) ? w.fsoStatus : 'Belum ada di FSO').trim();
    const idpelText = (w && w.idpel) ? 'IDPEL: ' + w.idpel : '';
    const agendaText = (w && w.nomorAgenda && w.nomorAgenda !== '-') ? 'Agenda: ' + w.nomorAgenda : '';
    const metaParts = [idpelText, agendaText].filter(Boolean).join(' | ');
    const ketTrim = (w && w.fsoKeterangan) ? String(w.fsoKeterangan).trim() : '';
    const ketDisplay = (ketTrim && ketTrim !== '-') ? ketTrim : '-';
    const popTitle = 'STATUS FSO: ' + rawStatus;
    const popDesc =
      (metaParts ? metaParts + '\n' : '') +
      'STATUS: ' + rawStatus + '\n' +
      'Keterangan: ' + ketDisplay;
    let iconClass = 'fas fa-lock';
    let btnClass = 'icon-lock';
    if (w && w.fsoSelesai) {
      iconClass = 'fas fa-check-circle';
      btnClass = 'icon-done';
    } else if (w && w.fsoCat === 'proses') {
      iconClass = 'fas fa-hourglass-half';
      btnClass = 'icon-wait';
    } else if (w && w.fsoHasRecord) {
      iconClass = 'fas fa-info-circle';
      btnClass = 'icon-info';
    }
    return (
      '<button type="button" class="status-icon-btn ' + btnClass + '" ' +
        'aria-label="' + escapeHtmlAttr_(popTitle) + '" aria-haspopup="dialog" ' +
        'data-pop-title="' + escapeHtmlAttr_(popTitle) + '" ' +
        'data-pop-desc="' + escapeHtmlAttr_(popDesc) + '">' +
        '<i class="' + iconClass + '" aria-hidden="true"></i>' +
      '</button>'
    );
  }
  // ================= 1. LOGIN & NAVIGASI =================
  document.getElementById('login-form').addEventListener('submit', function(e) {
    e.preventDefault();
    const u = document.getElementById('login-username').value.trim();
    const p = document.getElementById('login-password').value;
    // Simpan username untuk kenyamanan; password tidak disimpan oleh aplikasi.
    try { sessionStorage.setItem('gp-login-username', u); } catch(e) {}
    showLoader('Memverifikasi akun...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        if (res && res.success) {
          currentUser = res.user;
          gpSessionToken = res.sessionToken || '';
          try { sessionStorage.setItem('gp-session-token', gpSessionToken); } catch(e) {}
          initSessionUI();
        } else {
          alert((res && res.message) || 'Username atau Password salah!');
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        alert('Gagal terhubung ke server: ' + err.message);
      })
      .loginUser(u, p);
  });
  function preloadMasterCache() {
    google.script.run
      .withSuccessHandler(function(res) {
        if (res && res.success && res.masterMap) {
          masterCache = res.masterMap;
        }
      })
      .getMasterCache();
  }
  function initSessionUI() {
    document.getElementById('login-view').classList.add('hidden');
    document.getElementById('app-view').classList.remove('hidden');
    updateGreetingBanner();
    document.getElementById('display-nama').innerText = currentUser.nama;
    document.getElementById('display-role').innerText = currentUser.role;
    const isAdmin = currentUser.role === 'Administrator';
    document.body.classList.toggle('is-petugas', !isAdmin);
    document.getElementById('menu-dashboard').classList.toggle('hidden', !isAdmin);
    document.getElementById('menu-planning').classList.toggle('hidden', !isAdmin);
    document.getElementById('menu-admin').classList.toggle('hidden', !isAdmin);
    document.getElementById('menu-petugas-home').classList.toggle('hidden', isAdmin);
    const ptProfilMenu = document.getElementById('menu-petugas-profil');
    if (ptProfilMenu) ptProfilMenu.classList.toggle('hidden', isAdmin);
    const ptUploadMenu = document.getElementById('menu-petugas-upload');
    if (ptUploadMenu) ptUploadMenu.classList.add('hidden');
    const ptDoneMenu = document.getElementById('menu-petugas-done');
    if (ptDoneMenu) ptDoneMenu.classList.add('hidden');
    const woMenu = document.getElementById('menu-wo');
    if (woMenu) {
      const woLabel = isAdmin ? 'Work Order (WO)' : 'Tugas';
      woMenu.setAttribute('aria-label', woLabel);
      const woSpan = woMenu.querySelector('.nav-label');
      if (woSpan) woSpan.textContent = woLabel;
    }
    document.getElementById('th-wo-check').classList.toggle('hidden', !isAdmin);
    try { window.scrollTo(0, 0); } catch (e) {}
    clearAppCache_();
    appCache_.ownerKey = getAppOwnerKey_();
    activeWoBucket = 'PROSES';
    closePeriodPicker_();
    periodState = { from: '', to: '', preset: '' };
    syncPeriodControls_();
    startDashTimer();
    updateDraftCount_();
    if (isAdmin) {
      switchTab('dashboard', document.getElementById('menu-dashboard'));
    } else {
      switchTab('petugas-home', document.getElementById('menu-petugas-home'));
    }
  }
  function logout() {
    stopVersionPolling_();
    try { if (gpSessionToken) google.script.run.revokeSession(gpSessionToken); } catch(e) {}
    try { sessionStorage.removeItem('gp-session-token'); sessionStorage.removeItem('gp-last-tab'); } catch(e) {}
    gpSessionToken = '';
    closeStatusPopover();
    currentUser = null;
    masterCache = {};
    clearAppCache_();
    selectedWoRows.clear();
    closePeriodPicker_();
    periodState = { from: '', to: '', preset: '' };
    syncPeriodControls_();
    document.body.classList.remove('is-petugas', 'is-petugas-home', 'is-petugas-profil');
    document.getElementById('login-form').reset();
    document.getElementById('app-view').classList.add('hidden');
    document.getElementById('login-view').classList.remove('hidden');
  }
  function switchTab(tabName, el) {
    const isAdmin = Boolean(currentUser && currentUser.role === 'Administrator');
    if (!isAdmin && (tabName === 'dashboard' || tabName === 'planning' || tabName === 'admin')) {
      tabName = 'petugas-home';
    }
    if (isAdmin && (tabName === 'petugas-home' || tabName === 'petugas-profil')) {
      tabName = 'dashboard';
    }
    try { sessionStorage.setItem('gp-last-tab', tabName); } catch(e) {}
    closeStatusPopover();
    document.body.classList.toggle('is-petugas-home', tabName === 'petugas-home');
    document.body.classList.toggle('is-petugas-profil', tabName === 'petugas-profil');
    document.body.classList.toggle('is-tab-wo', tabName === 'wo');
    document.querySelectorAll('.nav-item').forEach(function(n) { n.classList.remove('active'); });
    const navEl = el || document.querySelector('.nav-item[data-tab="' + tabName + '"]');
    if (navEl) navEl.classList.add('active');
    document.querySelectorAll('.tab-content').forEach(function(t) { t.classList.add('hidden'); });
    const target = document.getElementById('tab-' + tabName);
    if (target) target.classList.remove('hidden');
    const mc = document.getElementById('main-content');
    if (mc) mc.scrollTop = 0;
    try { window.scrollTo(0, 0); } catch (e) {}
    if (tabName === 'petugas-home') {
      updateGreetingBanner();
      loadPetugasHomeData(false, false);
    } else if (tabName === 'dashboard' && isAdmin) {
      updateGreetingBanner();
      loadDashboardAndGamet(false, false);
    } else if (tabName === 'planning' && isAdmin) {
      loadPetugasOptions('wo-petugas', null, false);
    } else if (tabName === 'wo') {
      updateWoRekapUI();
      loadWoOnly(false, false);
      checkRemoteDataVersion_(true);
    } else if (tabName === 'admin' && isAdmin) {
      loadAdminLists(false);
    } else if (tabName === 'petugas-profil') {
      renderPetugasProfil_();
      loadPetugasHomeData(false);
    }
    syncPetugasBottomNav_(tabName);
  }
  // ================= MENU BAWAH PETUGAS (3 MENU: BERANDA, TUGAS, PROFIL PETUGAS) =================
  function syncPetugasBottomNav_(tabName) {
    const nav = document.getElementById('petugas-bnav');
    if (!nav) return;
    const isPetugas = Boolean(currentUser && currentUser.role !== 'Administrator');
    nav.classList.toggle('hidden', !isPetugas);
    let active = 'home';
    if (tabName === 'wo') active = 'tugas';
    else if (tabName === 'petugas-profil') active = 'profil';
    const items = nav.querySelectorAll('.pt-bnav-item');
    for (let i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].getAttribute('data-ptnav') === active);
    }
  }
  function handleWoMenuClick(el) {
    const isAdmin = Boolean(currentUser && currentUser.role === 'Administrator');
    if (!isAdmin) {
      openPetugasTugas();
    } else {
      switchTab('wo', el);
    }
  }
  function openPetugasHome() {
    switchTab('petugas-home', document.getElementById('menu-petugas-home'));
  }
  function openPetugasTugas() {
    openWoTabWithView('ALL');
  }
  function openPetugasProfil() {
    switchTab('petugas-profil', document.getElementById('menu-petugas-profil'));
  }
  function renderPetugasProfilCounts_() {
    setTxt('pt-prof-total', fmtNum(woRows.length));
    setTxt('pt-prof-belum', fmtNum(woBelumRows.length));
    setTxt('pt-prof-sedang', fmtNum(woSedangRows.length));
    const draftEl = document.getElementById('pt-cnt-draft');
    if (draftEl) setTxt('pt-prof-draft', draftEl.innerText || draftEl.textContent || '0');
  }
  function renderPetugasProfil_() {
    const u = currentUser || {};
    const nama = String(u.nama || '-').trim() || '-';
    setTxt('pt-prof-avatar', nama.charAt(0).toUpperCase());
    setTxt('pt-prof-nama', nama);
    setTxt('pt-prof-username', '@' + String(u.username || '-'));
    setTxt('pt-prof-role', String(u.role || 'Petugas'));
    renderPetugasProfilCounts_();
    updateGreetingBanner();
  }
  function isWoSelesai_(w) {
    // "Selesai" = foto lengkap (3/3) DAN status FSO selesai.
    return Boolean(w && w.fsoSelesai && Number(w.fotoCount || 0) >= 3);
  }
  function isPetugasUser_() {
    return Boolean(currentUser && currentUser.role !== 'Administrator');
  }
  function openWoTabWithView(bucket) {
    const isPetugas = isPetugasUser_();
    if (isPetugas && (bucket === 'SUDAH' || bucket === 'SELESAI')) bucket = 'PROSES';
    if (bucket === 'ALL' || bucket === 'PROSES' || bucket === 'SELESAI' || bucket === 'BELUM' || bucket === 'SEDANG' || bucket === 'FSO_NO_FOTO') {
      activeWoBucket = bucket;
    } else {
      activeWoBucket = 'PROSES';
    }
    setWoView('TABLE');
    switchTab('wo', document.getElementById('menu-wo'));
  }
  function openWoBoardView() {
    activeWoBucket = 'ALL';
    switchTab('wo', document.getElementById('menu-wo'));
    setWoView('BOARD');
  }
  function applyWoPayload_(woRes) {
    if (!woRes || !woRes.success) return;
    appCache_.wo = woRes;
    appCache_.dirty.wo = false;
    const isPetugas = Boolean(currentUser && currentUser.role === 'Petugas');
    // Petugas hanya melihat WO yang belum selesai / belum dikerjakan.
    // Filter ini juga menjaga kompatibilitas bila cache lama masih menyimpan WO selesai.
    const rows = (woRes.rows || []).filter(function(x) {
      return !isPetugas || (x.woStage !== 'SUDAH' && !x.isDitangani);
    });
    woRows = rows;
    // Server mengirim `rows` (hemat payload). Bucket diturunkan di browser.
    if (isPetugas) {
      woBelumRows = rows.filter(function(x) { return x.woStage === 'BELUM'; });
      woSedangRows = rows.filter(function(x) { return x.woStage === 'SEDANG'; });
      woSudahRows = [];
      woFsoNoFotoRows = rows.filter(function(x) { return x.woStage === 'FSO_NO_FOTO'; });
    } else {
      woBelumRows = Array.isArray(woRes.woBelumDitangani)
        ? woRes.woBelumDitangani
        : rows.filter(function(x) { return x.woStage === 'BELUM'; });
      woSedangRows = Array.isArray(woRes.woSedangDitangani)
        ? woRes.woSedangDitangani
        : rows.filter(function(x) { return x.woStage === 'SEDANG'; });
      woSudahRows = Array.isArray(woRes.woSudahDitangani)
        ? woRes.woSudahDitangani
        : rows.filter(function(x) { return x.woStage === 'SUDAH'; });
      woFsoNoFotoRows = Array.isArray(woRes.woFsoBelumFoto)
        ? woRes.woFsoBelumFoto
        : rows.filter(function(x) { return x.woStage === 'FSO_NO_FOTO'; });
    }
    refreshWoCounts_();
    if (isWoTabActive_()) {
      updateWoRekapUI();
      renderActiveWoTable();
    }
  }
  function ensureAppDataLoaded_(forceRefresh) {
    if (!currentUser) return Promise.reject(new Error('Belum login'));
    const ownerKey = getAppOwnerKey_();
    const isAdmin = currentUser.role === 'Administrator';
    const hasCleanCache =
      appCache_.ownerKey === ownerKey &&
      Boolean(appCache_.wo) &&
      !appCache_.dirty.wo &&
      (!isAdmin || (Boolean(appCache_.dashboard) && !appCache_.dirty.dashboard));
    if (!forceRefresh && hasCleanCache) {
      return Promise.resolve({
        success: true,
        fromCache: true,
        loadedAt: appCache_.loadedAt,
        wo: appCache_.wo,
        dashboard: appCache_.dashboard,
        petugasList: appCache_.petugasList
      });
    }
    if (appBootstrapPromise_ && !forceRefresh) {
      return appBootstrapPromise_;
    }
    const reqPromise = new Promise(function(resolve, reject) {
      google.script.run
        .withSuccessHandler(function(res) {
          if (appBootstrapPromise_ === reqPromise) appBootstrapPromise_ = null;
          if (!res || !res.success) {
            reject(new Error((res && res.message) || 'Gagal memuat data aplikasi'));
            return;
          }
          appCache_.ownerKey = ownerKey;
          appCache_.loadedAt = res.loadedAt || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
          if (res.dataVersion) appCache_.dataVersion = String(res.dataVersion);
          if (res.wo && res.wo.success) applyWoPayload_(res.wo);
          if (isAdmin && res.dashboard && res.dashboard.success) {
            appCache_.dashboard = res.dashboard;
            appCache_.dirty.dashboard = false;
            dash = res.dashboard;
          }
          if (isAdmin && Array.isArray(res.petugasList)) {
            appCache_.petugasList = res.petugasList;
            appCache_.dirty.petugas = false;
          }
          if (isAdmin && res.woMigration && res.woMigration.message) {
            const mig = res.woMigration;
            setTimeout(function() {
              toast(mig.message, mig.error ? 'err' : 'ok');
            }, 250);
          }
          if (isAdmin && res.fsoMigration && res.fsoMigration.message) {
            const fmig = res.fsoMigration;
            setTimeout(function() {
              toast(fmig.message, fmig.error ? 'err' : 'ok');
            }, 500);
          }
          resolve(res);
        })
        .withFailureHandler(function(err) {
          if (appBootstrapPromise_ === reqPromise) appBootstrapPromise_ = null;
          reject(err);
        })
        .getAppBootstrapData(currentUser, forceRefresh === true);
    });
    appBootstrapPromise_ = reqPromise;
    return reqPromise;
  }
  function updatePetugasSummaryCards() {
    const total = periodFiltered_(woRows).length;
    const selesai = periodFiltered_(woSudahRows).length;
    const sedang = periodFiltered_(woSedangRows).length;
    const belum = periodFiltered_(woBelumRows).length;
    const fsoNoFoto = periodFiltered_(woFsoNoFotoRows).length;
    setTxt('pt-cnt-belum', fmtNum(belum));
    setTxt('pt-cnt-sedang', fmtNum(sedang));
    setTxt('pt-cnt-fso-nofoto', fmtNum(fsoNoFoto));
    setTxt('pt-cnt-sudah', fmtNum(selesai));
    setTxt('pt-cnt-total', fmtNum(total));
    renderPetugasProfilCounts_();
  }
  function loadPetugasHomeData(silent, forceRefresh) {
    if (!currentUser || currentUser.role === 'Administrator') return;
    updateGreetingBanner();
    updateDraftCount_();
    const shouldForce = forceRefresh === true || (forceRefresh === undefined && silent !== true);
    const btn = document.getElementById('pt-sync-btn');
    const st = document.getElementById('pt-load-status');
    if (!shouldForce && appCache_.wo && !appCache_.dirty.wo && appCache_.ownerKey === getAppOwnerKey_()) {
      applyWoPayload_(appCache_.wo);
      if (st) st.textContent = 'Cache aktif (' + (appCache_.loadedAt || '-') + ')';
      return;
    }
    if (btn) btn.classList.add('is-syncing');
    if (st) st.textContent = 'Menyinkronkan data...';
    ensureAppDataLoaded_(shouldForce).then(function(res) {
      if (btn) btn.classList.remove('is-syncing');
      if (res && res.wo) applyWoPayload_(res.wo);
      if (st) st.textContent = 'Sinkron ' + (appCache_.loadedAt || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }).catch(function(err) {
      if (btn) btn.classList.remove('is-syncing');
      if (st) st.textContent = 'Koneksi bermasalah';
      if (silent !== true) alert('Gagal memuat ringkasan WO: ' + (err && err.message ? err.message : err));
    });
  }
  function handlePetugasDraftCard() {
    draftDbAction_('getAll').then(function(items) {
      const mine = (items || []).filter(function(x) { return !x.petugas || !currentUser || x.petugas === currentUser.nama; });
      if (mine.length > 0) {
        uploadAllSavedDrafts();
      } else {
        toast('Belum ada draft offline tersimpan. Gunakan Upload Foto WO untuk membuat dokumentasi.', 'ok');
      }
    }).catch(function() { openFormModal(); });
  }
  function toggleSidebar() {
    const sb = document.getElementById('sidebar');
    const icon = document.getElementById('collapse-icon');
    sb.classList.toggle('collapsed');
    const collapsed = sb.classList.contains('collapsed');
    icon.className = collapsed ? 'fas fa-angle-right' : 'fas fa-angle-left';
    const btn = sb.querySelector('.collapse-btn');
    if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
  // ================= 2. DASHBOARD ANALITIK (REVISI) =================
  let dash = null;
  let dashCharts = {};
  let dashTrendDays = 30;
  let dashTimer = null;
  const CAT_COLOR = { selesai: '#16a34a', proses: '#2563eb', bermasalah: '#dc2626', belum: '#94a3b8' };
  const CAT_LABEL = { selesai: 'Selesai', proses: 'Dalam Proses', bermasalah: 'Tunda / Ditolak', belum: 'Belum ada di FSO' };
  // ================= FILTER PERIODE PLANNING WO (DASHBOARD & MENU WO) =================
  // Gaya date-range picker: tombol rentang tanggal + popup kalender 2 bulan dengan preset.
  let periodState = { from: '', to: '', preset: '' };
  const PERIOD_MONTH_SHORT_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const PERIOD_DAY_SHORT_ = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  let periodPickerFor_ = '';
  let periodPickerAnchor_ = null;
  let periodViewYear_ = 0;
  let periodViewMonth_ = 0;
  let periodDraftFrom_ = '';
  let periodDraftTo_ = '';

  function pad2_(n) { return (n < 10 ? '0' : '') + n; }
  function isoFromLocalDate_(d) {
    return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
  }
  function localDateFromIso_(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
    const d = new Date(y, mo - 1, da);
    if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
    return d;
  }
  function todayIso_() { return isoFromLocalDate_(new Date()); }
  function getPeriodPresetRange_(key) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (key === 'today') {
      const t = isoFromLocalDate_(new Date(y, m, d));
      return { from: t, to: t };
    }
    if (key === '7d') {
      return { from: isoFromLocalDate_(new Date(y, m, d - 6)), to: isoFromLocalDate_(new Date(y, m, d)) };
    }
    if (key === 'month') {
      return { from: isoFromLocalDate_(new Date(y, m, 1)), to: isoFromLocalDate_(new Date(y, m + 1, 0)) };
    }
    return { from: '', to: '' };
  }
  function isPeriodActive_() {
    return Boolean(periodState.from || periodState.to);
  }
  function woPlanDate_(w) {
    const d = String((w && w.tanggalPlanning) || '').trim().slice(0, 10);
    if (d) return d;
    return String((w && w.updatedAt) || '').trim().slice(0, 10);
  }
  function matchPeriod_(w) {
    if (!isPeriodActive_()) return true;
    const d = woPlanDate_(w);
    if (!d) return false;
    if (periodState.from && d < periodState.from) return false;
    if (periodState.to && d > periodState.to) return false;
    return true;
  }
  function periodFiltered_(arr) {
    if (!Array.isArray(arr)) return [];
    return isPeriodActive_() ? arr.filter(matchPeriod_) : arr;
  }
  function fmtDateId_(iso) {
    return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '-';
  }
  function periodRangeText_() {
    if (periodState.from && periodState.to) {
      if (periodState.from === periodState.to) return fmtDateId_(periodState.from);
      return fmtDateId_(periodState.from) + ' \u2192 ' + fmtDateId_(periodState.to);
    }
    if (periodState.from) return 'Sejak ' + fmtDateId_(periodState.from);
    if (periodState.to) return 'Sampai ' + fmtDateId_(periodState.to);
    return 'Pilih tanggal / rentang';
  }
  function periodLabel_() {
    if (periodState.from && periodState.to) {
      if (periodState.from === periodState.to) return fmtDateId_(periodState.from);
      return fmtDateId_(periodState.from) + ' s/d ' + fmtDateId_(periodState.to);
    }
    if (periodState.from) return 'Sejak ' + fmtDateId_(periodState.from);
    if (periodState.to) return 'Sampai ' + fmtDateId_(periodState.to);
    return 'Semua periode';
  }
  function syncPeriodControls_() {
    const active = isPeriodActive_();
    const rangeText = periodRangeText_();
    ['dash', 'wo'].forEach(function(k) {
      const trigger = document.getElementById('pf-' + k + '-trigger');
      const textEl = document.getElementById('pf-' + k + '-trigger-text');
      const info = document.getElementById('pf-' + k + '-info');
      if (textEl) {
        textEl.textContent = rangeText;
        textEl.classList.toggle('is-placeholder', !active);
      }
      if (trigger) {
        trigger.classList.toggle('is-active', active);
        trigger.setAttribute('aria-expanded', periodPickerFor_ === k ? 'true' : 'false');
      }
      if (info) info.textContent = 'Periode: ' + periodLabel_() + (active ? ' \u2022 ' + periodFiltered_(woRows).length + ' WO' : '');
    });
  }
  function applyPeriodRange_(from, to, preset) {
    if (from && to && from > to) { const tmp = from; from = to; to = tmp; }
    periodState = { from: from || '', to: to || '', preset: preset || '' };
    syncPeriodControls_();
    applyPeriodViews_();
  }
  function resetPeriodFilter() {
    closePeriodPicker_();
    periodState = { from: '', to: '', preset: '' };
    syncPeriodControls_();
    applyPeriodViews_();
  }
  function detectActivePreset_() {
    if (!periodState.from || !periodState.to) return '';
    const keys = ['today', '7d', 'month'];
    for (let i = 0; i < keys.length; i++) {
      const r = getPeriodPresetRange_(keys[i]);
      if (r.from === periodState.from && r.to === periodState.to) return keys[i];
    }
    return '';
  }
  function renderPeriodPicker_() {
    const popup = document.getElementById('period-picker');
    if (!popup) return;
    const today = todayIso_();
    const activePreset = detectActivePreset_();
    const presetBtn = function(key, label) {
      return '<button type="button" class="drp-preset' + (activePreset === key ? ' is-active' : '') +
        '" onclick="selectPeriodPreset(\'' + key + '\')">' + label + '</button>';
    };
    const right = new Date(periodViewYear_, periodViewMonth_ + 1, 1);
    popup.innerHTML =
      '<div class="drp-panel">' +
        '<div class="drp-side">' +
          presetBtn('today', 'Hari Ini') +
          presetBtn('7d', '7 Hari Terakhir') +
          presetBtn('month', 'Bulan Ini') +
        '</div>' +
        '<div class="drp-main"><div class="drp-months">' +
          buildPeriodMonthHtml_(periodViewYear_, periodViewMonth_, 'left', today) +
          buildPeriodMonthHtml_(right.getFullYear(), right.getMonth(), 'right', today) +
        '</div></div>' +
      '</div>';
  }
  function buildPeriodMonthHtml_(year, month, side, today) {
    const lo = periodDraftFrom_ && periodDraftTo_ ? (periodDraftFrom_ <= periodDraftTo_ ? periodDraftFrom_ : periodDraftTo_) : '';
    const hi = periodDraftFrom_ && periodDraftTo_ ? (periodDraftFrom_ <= periodDraftTo_ ? periodDraftTo_ : periodDraftFrom_) : '';
    const firstDow = new Date(year, month, 1).getDay();
    const start = new Date(year, month, 1 - firstDow);
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = isoFromLocalDate_(d);
      const cls = ['drp-day'];
      if (d.getMonth() !== month || d.getFullYear() !== year) cls.push('is-outside');
      if (iso === today) cls.push('is-today');
      if (lo && hi) {
        if (iso === lo) cls.push('is-start');
        if (iso === hi) cls.push('is-end');
        if (iso >= lo && iso <= hi) cls.push('in-range');
      } else if (periodDraftFrom_ && iso === periodDraftFrom_) {
        cls.push('is-start', 'is-end');
      }
      cells += '<button type="button" class="' + cls.join(' ') + '" onclick="pickPeriodDate(\'' + iso + '\')">' + d.getDate() + '</button>';
    }
    const navLeft = '<div class="drp-nav drp-nav-left">' + (side === 'left'
      ? '<button type="button" onclick="shiftPeriodPickerMonth(-12)" aria-label="Tahun sebelumnya" title="Tahun sebelumnya"><i class="fas fa-angles-left"></i></button>' +
        '<button type="button" onclick="shiftPeriodPickerMonth(-1)" aria-label="Bulan sebelumnya" title="Bulan sebelumnya"><i class="fas fa-angle-left"></i></button>'
      : '') + '</div>';
    const navRight = '<div class="drp-nav drp-nav-right">' + (side === 'right'
      ? '<button type="button" onclick="shiftPeriodPickerMonth(1)" aria-label="Bulan berikutnya" title="Bulan berikutnya"><i class="fas fa-angle-right"></i></button>' +
        '<button type="button" onclick="shiftPeriodPickerMonth(12)" aria-label="Tahun berikutnya" title="Tahun berikutnya"><i class="fas fa-angles-right"></i></button>'
      : '') + '</div>';
    return '<div class="drp-month">' +
      '<div class="drp-month-head">' + navLeft +
        '<span class="drp-month-title">' + PERIOD_MONTH_SHORT_[month] + ' ' + year + '</span>' +
      navRight + '</div>' +
      '<div class="drp-grid drp-weekdays">' + PERIOD_DAY_SHORT_.map(function(x) { return '<span>' + x + '</span>'; }).join('') + '</div>' +
      '<div class="drp-grid drp-days">' + cells + '</div>' +
    '</div>';
  }
  function positionPeriodPicker_() {
    if (!periodPickerFor_) return;
    const popup = document.getElementById('period-picker');
    const anchor = periodPickerAnchor_;
    if (!popup || !anchor || popup.classList.contains('hidden')) return;
    const rect = anchor.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const pw = popup.offsetWidth || 700;
    const ph = popup.offsetHeight || 360;
    let left = rect.left;
    if (left + pw > vw - 12) left = vw - pw - 12;
    if (left < 12) left = 12;
    let top = rect.bottom + 8;
    if (top + ph > vh - 12) {
      const above = rect.top - 8 - ph;
      top = above >= 12 ? above : Math.max(12, vh - ph - 12);
    }
    if (top < 12) top = 12;
    popup.style.left = Math.round(left) + 'px';
    popup.style.top = Math.round(top) + 'px';
  }
  function openPeriodPicker(which, triggerEl) {
    const target = which === 'wo' ? 'wo' : 'dash';
    if (periodPickerFor_ === target) {
      closePeriodPicker_();
      return;
    }
    closePeriodPicker_();
    periodPickerFor_ = target;
    periodPickerAnchor_ = triggerEl || document.getElementById('pf-' + target + '-trigger');
    periodDraftFrom_ = periodState.from || '';
    periodDraftTo_ = periodState.to || '';
    const base = localDateFromIso_(periodDraftFrom_) || localDateFromIso_(periodDraftTo_) || new Date();
    periodViewYear_ = base.getFullYear();
    periodViewMonth_ = base.getMonth();
    const popup = document.getElementById('period-picker');
    if (!popup) return;
    renderPeriodPicker_();
    popup.classList.remove('hidden');
    positionPeriodPicker_();
    syncPeriodControls_();
    window.addEventListener('resize', positionPeriodPicker_);
    window.addEventListener('scroll', positionPeriodPicker_, true);
    document.addEventListener('keydown', onPeriodPickerKeydown_);
  }
  function onPeriodPickerKeydown_(e) {
    if (e && e.key === 'Escape') closePeriodPicker_();
  }
  function closePeriodPicker_() {
    if (!periodPickerFor_) return;
    periodPickerFor_ = '';
    periodPickerAnchor_ = null;
    periodDraftFrom_ = '';
    periodDraftTo_ = '';
    const popup = document.getElementById('period-picker');
    if (popup) popup.classList.add('hidden');
    window.removeEventListener('resize', positionPeriodPicker_);
    window.removeEventListener('scroll', positionPeriodPicker_, true);
    document.removeEventListener('keydown', onPeriodPickerKeydown_);
    syncPeriodControls_();
  }
  function shiftPeriodPickerMonth(delta) {
    const d = new Date(periodViewYear_, periodViewMonth_ + delta, 1);
    periodViewYear_ = d.getFullYear();
    periodViewMonth_ = d.getMonth();
    renderPeriodPicker_();
    positionPeriodPicker_();
  }
  function pickPeriodDate(iso) {
    const d = localDateFromIso_(iso);
    if (!d) return;
    const val = isoFromLocalDate_(d);
    if (!periodDraftFrom_ || periodDraftTo_) {
      periodDraftFrom_ = val;
      periodDraftTo_ = '';
      renderPeriodPicker_();
      positionPeriodPicker_();
      return;
    }
    let from = periodDraftFrom_;
    let to = val;
    if (val < from) {
      to = from;
      from = val;
    }
    closePeriodPicker_();
    applyPeriodRange_(from, to, '');
  }
  function selectPeriodPreset(key) {
    const range = getPeriodPresetRange_(key);
    if (!range.from) return;
    closePeriodPicker_();
    applyPeriodRange_(range.from, range.to, key);
  }
  document.addEventListener('click', function(e) {
    if (!periodPickerFor_) return;
    const popup = document.getElementById('period-picker');
    if (popup && popup.contains(e.target)) return;
    // Klik tanggal / navigasi bulan mengganti isi popup sehingga target bisa sudah
    // terlepas dari DOM saat event sampai ke document; cek juga jalur event aslinya.
    if (popup && e.composedPath && e.composedPath().indexOf(popup) >= 0) return;
    if (e.target && e.target.closest && e.target.closest('.drp-trigger')) return;
    closePeriodPicker_();
  });
  function applyPeriodViews_() {
    selectedWoRows.clear();
    updateSelectedWoUI();
    refreshWoCounts_();
    if (isWoTabActive_()) {
      updateWoRekapUI();
      renderActiveWoTable();
    }
    if (currentUser && currentUser.role === 'Administrator') {
      const tab = document.getElementById('tab-dashboard');
      if (tab && !tab.classList.contains('hidden')) renderDashboardWithPeriod_();
    }
  }
  function refreshWoCounts_() {
    const rows = periodFiltered_(woRows);
    const total = rows.length;
    const selesai = rows.filter(isWoSelesai_).length;
    const fsoBelum = rows.filter(function(w) { return !isWoSelesai_(w) && !w.fsoSelesai; }).length;
    const fsoSudah = rows.filter(function(w) { return !isWoSelesai_(w) && Boolean(w.fsoSelesai); }).length;
    setTxt('wo-count-fso-belum', fmtNum(fsoBelum));
    setTxt('wo-count-fso-sudah', fmtNum(fsoSudah));
    setTxt('wo-count-selesai', fmtNum(selesai));
    setTxt('wo-count-total', fmtNum(total));
    const pctBar = function(id, n) {
      const bar = document.getElementById(id);
      if (bar) bar.style.width = (total ? Math.round((n / total) * 100) : 0) + '%';
    };
    pctBar('wo-bar-fso-belum', fsoBelum);
    pctBar('wo-bar-fso-sudah', fsoSudah);
    pctBar('wo-bar-sudah', selesai);
    updatePetugasSummaryCards();
    syncPeriodControls_();
  }
  // Dashboard diturunkan dari daftar WO yang sudah dimuat (Load Once, Reuse Data)
  // saat filter periode aktif, tanpa memanggil ulang server.
  function buildDashFromRows_(rows, updatedAt) {
    const cat = { selesai: 0, proses: 0, bermasalah: 0, belum: 0 };
    const pet = {};
    const agendaSeen = {};
    const points = [];
    const byDay = {};
    const uploads = [];
    let totalWo = 0, fotoLengkapWo = 0, tanpaPetugas = 0, tanpaFso = 0, tanpaKoordinat = 0;
    let bulanIni = 0, bulanLalu = 0, hariIni = 0;
    const now = new Date();
    const pad2 = function(n) { return ('0' + n).slice(-2); };
    const todayStr = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    const thisMonth = todayStr.slice(0, 7);
    const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonth = lm.getFullYear() + '-' + pad2(lm.getMonth() + 1);
    (rows || []).forEach(function(g) {
      const agenda = String(g.nomorAgenda || '').trim();
      const petRaw = String(g.petugas || '').trim();
      const pn = (petRaw && petRaw !== '-' && petRaw !== 'Belum Ditentukan') ? petRaw : 'Belum Ditentukan';
      const c = g.fsoCat || 'belum';
      const fotos = Number(g.fotoCount || 0);
      totalWo++;
      cat[c] = (cat[c] || 0) + 1;
      if (agenda && agenda !== '-') agendaSeen[agenda.toUpperCase()] = (agendaSeen[agenda.toUpperCase()] || 0) + 1;
      if (pn === 'Belum Ditentukan') tanpaPetugas++;
      if (!g.fsoHasRecord) tanpaFso++;
      const p = pet[pn] || (pet[pn] = { petugas: pn, totalWo: 0, selesai: 0, proses: 0, bermasalah: 0, fotoLengkap: 0, perluFoto: 0, upload: 0 });
      p.totalWo++;
      if (c === 'selesai') p.selesai++; else if (c === 'bermasalah') p.bermasalah++; else p.proses++;
      if (fotos === 3) { fotoLengkapWo++; p.fotoLengkap++; } else { p.perluFoto++; }
      if (g.lat != null && g.lng != null && isFinite(Number(g.lat)) && isFinite(Number(g.lng))) {
        points.push({ a: Math.round(Number(g.lat) * 1e6) / 1e6, o: Math.round(Number(g.lng) * 1e6) / 1e6, n: g.nama || '-', c: c, p: pn, f: fotos });
      } else {
        tanpaKoordinat++;
      }
      const tg = String(g.tanggalGanti || '').trim().slice(0, 10);
      if (fotos > 0 && tg) {
        p.upload++;
        byDay[tg] = (byDay[tg] || 0) + 1;
        if (tg.slice(0, 7) === thisMonth) bulanIni++;
        if (tg.slice(0, 7) === lastMonth) bulanLalu++;
        if (tg === todayStr) hariIni++;
        uploads.push({ n: g.nama || g.idpel, p: pn, t: tg, f: fotos });
      }
    });
    const duplikat = Object.keys(agendaSeen).filter(function(k) { return agendaSeen[k] > 1; }).length;
    const trend = [];
    for (let i = 89; i >= 0; i--) {
      const dd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dd.getFullYear() + '-' + pad2(dd.getMonth() + 1) + '-' + pad2(dd.getDate());
      trend.push({ d: key, n: byDay[key] || 0 });
    }
    const petugas = Object.keys(pet).map(function(k) {
      const p = pet[k];
      p.pct = p.totalWo ? Math.round((p.selesai / p.totalWo) * 100) : 0;
      return p;
    }).sort(function(a, b) { return b.selesai - a.selesai || b.upload - a.upload; });
    return {
      success: true,
      updatedAt: updatedAt || '-',
      kpi: {
        totalWo: totalWo,
        woSelesai: cat.selesai,
        pct: totalWo ? Math.round((cat.selesai / totalWo) * 100) : 0,
        proses: cat.proses + cat.belum,
        bermasalah: cat.bermasalah,
        fotoLengkap: fotoLengkapWo,
        fotoPct: totalWo ? Math.round((fotoLengkapWo / totalWo) * 100) : 0,
        perluFoto: totalWo - fotoLengkapWo,
        bulanIni: bulanIni, bulanLalu: bulanLalu, hariIni: hariIni
      },
      alerts: { tanpaPetugas: tanpaPetugas, tanpaFso: tanpaFso, duplikat: duplikat, tanpaKoordinat: tanpaKoordinat },
      trend: trend,
      petugas: petugas,
      cat: cat,
      points: points.slice(0, 4000),
      recent: uploads.slice(-8).reverse()
    };
  }
  function getEffectiveDash_() {
    const base = (appCache_.dashboard && appCache_.dashboard.success) ? appCache_.dashboard : dash;
    if (!base) return dash;
    if (!isPeriodActive_() || !appCache_.wo) return base;
    const filtered = buildDashFromRows_(periodFiltered_(woRows), base.updatedAt || '-');
    filtered.fsoSyncInfo = base.fsoSyncInfo || null;
    return filtered;
  }
  function renderDashboardWithPeriod_() {
    const prev = dash;
    const eff = getEffectiveDash_();
    if (!eff) return;
    dash = eff;
    try { renderDashboard(); } finally { dash = prev; }
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function(c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function isAnyEditModalOpen_() {
    // Jangan cek/refresh saat ada modal terbuka, proses simpan/unggah (loader), atau upload latar.
    if (document.querySelector('.modal:not(.hidden)')) return true;
    const loader = document.getElementById('loader');
    return Boolean(loader && !loader.classList.contains('hidden'));
  }
  function getNextVersionPollDelay_(ms) {
    if (typeof ms === 'number') return ms;
    const step = Math.min(
      GP_VERSION_POLL_STEPS_MS_.length - 1,
      Math.floor(versionNoChangeStreak_ / GP_VERSION_POLL_STREAK_PER_STEP_)
    );
    const base = GP_VERSION_POLL_STEPS_MS_[Math.max(0, step)] || GP_VERSION_POLL_STEPS_MS_[0];
    // Jitter acak 0..5 dtk agar banyak perangkat tidak mengecek pada waktu yang sama.
    return base + Math.floor(Math.random() * GP_VERSION_POLL_JITTER_MS_);
  }
  function armNextVersionPoll_(ms) {
    if (dashTimer) { clearTimeout(dashTimer); dashTimer = null; }
    if (!currentUser || !gpSessionToken || document.hidden) return;
    dashTimer = setTimeout(function() {
      dashTimer = null;
      runScheduledVersionCheck_();
    }, getNextVersionPollDelay_(ms));
  }
  function runScheduledVersionCheck_() {
    if (!currentUser || !gpSessionToken || document.hidden) return;
    checkRemoteDataVersion_(false).then(function(outcome) {
      if (!currentUser || !gpSessionToken || document.hidden) return;
      if (outcome === 'nochange') versionNoChangeStreak_++;
      else if (outcome === 'changed') versionNoChangeStreak_ = 0;
      // Jika tertunda karena modal/loader/upload, coba lagi 10 dtk lagi (tanpa memanggil server).
      armNextVersionPoll_(outcome === 'skipped' ? 10000 : undefined);
    });
  }
  function checkRemoteDataVersion_(forceNow) {
    // Hanya berjalan saat tab aktif; tidak ada panggilan ke server saat tab diminimize.
    if (!currentUser || !gpSessionToken || document.hidden) return Promise.resolve('skipped');
    // Anti-tumpuk: jangan mulai cek baru sebelum cek/proses refresh sebelumnya selesai.
    if (versionCheckRunning_ || appBootstrapPromise_ || bgUploadRunning_) return Promise.resolve('skipped');
    // Jeda saat pengguna sedang mengisi modal atau proses upload/simpan berlangsung.
    if (isAnyEditModalOpen_()) return Promise.resolve('skipped');
    const now = Date.now();
    if (!forceNow && now - lastVersionCheckMs_ < 5000) return Promise.resolve('skipped');
    lastVersionCheckMs_ = now;
    versionCheckRunning_ = true;
    return new Promise(function(resolve) {
      google.script.run
        .withSuccessHandler(function(res) {
          if (document.hidden || !currentUser) {
            versionCheckRunning_ = false;
            resolve('skipped');
            return;
          }
          if (!res || !res.success || !res.version) {
            versionCheckRunning_ = false;
            resolve('error');
            return;
          }
          const remoteVer = String(res.version);
          if (!appCache_.dataVersion) {
            appCache_.dataVersion = remoteVer;
            versionCheckRunning_ = false;
            resolve('nochange');
            return;
          }
          if (remoteVer === appCache_.dataVersion) {
            versionCheckRunning_ = false;
            resolve('nochange');
            return;
          }
          // Bisa saja pengecekan dimulai sebelum modal dibuka / upload dimulai.
          // Tunda refresh sampai proses tersebut selesai; pengecekan berikutnya akan mengambil alih.
          if (appBootstrapPromise_ || bgUploadRunning_ || isAnyEditModalOpen_()) {
            versionCheckRunning_ = false;
            resolve('skipped');
            return;
          }
          markAppCacheDirty_(['wo', 'dashboard', 'admin', 'petugas']);
          refreshUnifiedAfterMutation_(true).then(function() {
            const adminTab = document.getElementById('tab-admin');
            if (currentUser && currentUser.role === 'Administrator' && adminTab && !adminTab.classList.contains('hidden')) {
              loadAdminLists(true);
            }
            toast('Pembaruan data disinkronkan otomatis', 'ok');
            versionCheckRunning_ = false;
            resolve('changed');
          }, function() {
            versionCheckRunning_ = false;
            resolve('error');
          });
        })
        .withFailureHandler(function() {
          versionCheckRunning_ = false;
          resolve('error');
        })
        .getAppDataVersion(gpSessionToken);
    });
  }
  function stopVersionPolling_() {
    if (dashTimer) { clearTimeout(dashTimer); dashTimer = null; }
  }
  function startDashTimer() {
    stopVersionPolling_();
    versionNoChangeStreak_ = 0;
    if (!currentUser || !gpSessionToken || document.hidden) return;
    armNextVersionPoll_();
  }
  document.addEventListener('visibilitychange', function() {
    if (document.hidden) {
      // Tab diminimize / pindah aplikasi: hentikan polling otomatis.
      stopVersionPolling_();
      return;
    }
    if (!currentUser || !gpSessionToken) return;
    // Tab dibuka kembali: langsung sinkron tanpa menunggu interval, lalu jadwalkan polling baru.
    startDashTimer();
    checkRemoteDataVersion_(true);
  });
  // Aset dashboard (Chart.js & Leaflet) dimuat on-demand hanya saat dashboard admin dibuka,
  // sehingga halaman login dan tampilan petugas tidak mengunduh aset yang tidak terpakai.
  const gpLoadedAssets_ = {};
  function loadScriptOnce_(url) {
    if (gpLoadedAssets_[url]) return gpLoadedAssets_[url];
    gpLoadedAssets_[url] = new Promise(function(resolve, reject) {
      const script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.onload = function() { resolve(); };
      script.onerror = function() {
        delete gpLoadedAssets_[url];
        reject(new Error('Gagal memuat skrip: ' + url));
      };
      document.head.appendChild(script);
    });
    return gpLoadedAssets_[url];
  }
  function loadStylesheetOnce_(href) {
    if (gpLoadedAssets_[href]) return gpLoadedAssets_[href];
    gpLoadedAssets_[href] = new Promise(function(resolve, reject) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = function() { resolve(); };
      link.onerror = function() {
        delete gpLoadedAssets_[href];
        reject(new Error('Gagal memuat stylesheet: ' + href));
      };
      document.head.appendChild(link);
    });
    return gpLoadedAssets_[href];
  }
  function ensureChartJs_() {
    if (typeof Chart !== 'undefined') return Promise.resolve();
    return loadScriptOnce_(GP_CHART_JS_URL_);
  }
  function ensureLeaflet_() {
    if (typeof L !== 'undefined') return Promise.resolve();
    return Promise.all([
      loadStylesheetOnce_(GP_LEAFLET_CSS_URL_),
      loadScriptOnce_(GP_LEAFLET_JS_URL_)
    ]);
  }
  function loadDashboardAndGamet(silent, forceRefresh) {
    if (!currentUser || currentUser.role !== 'Administrator') return;
    updateGreetingBanner();
    closeStatusPopover();
    const shouldForce = forceRefresh === true || (forceRefresh === undefined && silent !== true);
    const statusEl = document.getElementById('dashboard-load-status');
    const dashboardEl = document.getElementById('tab-dashboard');
    if (!shouldForce && appCache_.dashboard && !appCache_.dirty.dashboard && appCache_.ownerKey === getAppOwnerKey_()) {
      dash = appCache_.dashboard;
      renderDashboardWithPeriod_();
      if (statusEl) statusEl.innerHTML = '<i class="fas fa-check-circle"></i> Cache siap (' + (appCache_.loadedAt || '-') + ')';
      return;
    }
    if (statusEl) statusEl.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Memuat data dashboard...';
    if (dashboardEl) dashboardEl.classList.add('dashboard-is-loading');
    ensureAppDataLoaded_(shouldForce).then(function(res) {
      if (dashboardEl) dashboardEl.classList.remove('dashboard-is-loading');
      if (res && res.dashboard && res.dashboard.success) {
        dash = res.dashboard;
        renderDashboardWithPeriod_();
        if (statusEl) statusEl.innerHTML = '<i class="fas fa-check-circle"></i> Data diperbarui ' + (appCache_.loadedAt || new Date().toLocaleTimeString('id-ID', {hour:'2-digit', minute:'2-digit'}));
      } else {
        if (statusEl) statusEl.innerHTML = '<i class="fas fa-triangle-exclamation"></i> Dashboard gagal dimuat';
      }
    }).catch(function(err) {
      if (dashboardEl) dashboardEl.classList.remove('dashboard-is-loading');
      if (statusEl) statusEl.innerHTML = '<i class="fas fa-triangle-exclamation"></i> Koneksi dashboard bermasalah';
      if (silent !== true) alert('Gagal memuat dashboard: ' + (err && err.message ? err.message : err));
    });
  }

  function setTrendRange(n) {
    dashTrendDays = n;
    document.querySelectorAll('#trend-seg button').forEach(function(b) {
      b.classList.toggle('on', b.innerText === n + 'H');
    });
    renderTrendChart();
  }
  function mkChart(id, cfg) {
    const el = document.getElementById(id);
    if (!el || typeof Chart === 'undefined') return;
    if (dashCharts[id]) dashCharts[id].destroy();
    dashCharts[id] = new Chart(el, cfg);
  }
  function renderTrendChart() {
    const src = getEffectiveDash_() || dash;
    if (!src) return;
    const pts = src.trend.slice(-dashTrendDays);
    mkChart('ch-trend', {
      type: 'line',
      data: {
        labels: pts.map(function(p) { return p.d.slice(8) + '/' + p.d.slice(5, 7); }),
        datasets: [{
          label: 'GAMET', data: pts.map(function(p) { return p.n; }),
          borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,.12)',
          fill: true, tension: .35, pointRadius: dashTrendDays > 30 ? 0 : 3, borderWidth: 2.5
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } },
          y: { beginAtZero: true, ticks: { precision: 0 } }
        }
      }
    });
  }
  let dashMap = null, dashMapLayer = null, dashMapFitted = false;
  function fmtTgl(iso) { return iso ? iso.slice(8) + '/' + iso.slice(5, 7) : '-'; }
  function setTxt(id, v) { const el = document.getElementById(id); if (el) el.innerText = v; }
  let dashMapDragUnlocked_ = false;
  function syncDashMapDragUi_() {
    const el = document.getElementById('wo-map');
    const btn = document.getElementById('btn-toggle-map-drag');
    const isMobileLike = (typeof L !== 'undefined' && L.Browser && L.Browser.mobile) || window.innerWidth <= 768;
    if (btn) btn.classList.toggle('hidden', !isMobileLike);
    const allowDrag = !isMobileLike || dashMapDragUnlocked_;
    if (el) el.classList.toggle('is-scroll-locked', !allowDrag);
    if (dashMap && dashMap.dragging) {
      if (allowDrag) dashMap.dragging.enable();
      else dashMap.dragging.disable();
    }
    if (btn) {
      btn.innerHTML = allowDrag
        ? '<i class="fas fa-lock" aria-hidden="true"></i> Kunci Peta'
        : '<i class="fas fa-hand" aria-hidden="true"></i> Geser Peta';
    }
  }
  function toggleDashMapDrag() {
    dashMapDragUnlocked_ = !dashMapDragUnlocked_;
    syncDashMapDragUi_();
  }
  window.toggleDashMapDrag = toggleDashMapDrag;
  function renderMap() {
    const el = document.getElementById('wo-map');
    if (!el) return;
    if (typeof L === 'undefined') {
      el.innerHTML = '<p class="subtitle" style="padding:1rem">Memuat peta...</p>';
      ensureLeaflet_().then(function() {
        renderMap();
      }, function() {
        el.innerHTML = '<p class="subtitle" style="padding:1rem">Peta tidak dapat dimuat.</p>';
      });
      return;
    }
    if (!dashMap) {
      const isMobileLike = (L.Browser && L.Browser.mobile) || window.innerWidth <= 768;
      dashMap = L.map(el, { scrollWheelZoom: false, dragging: !isMobileLike, tap: !isMobileLike }).setView([-8.28, 113.38], 11);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(dashMap);
      dashMapLayer = L.layerGroup().addTo(dashMap);
    }
    syncDashMapDragUi_();
    dashMapLayer.clearLayers();
    const pts = ((getEffectiveDash_() || dash || {}).points) || [];
    pts.forEach(function(p) {
      L.circleMarker([p.a, p.o], { radius: 6, color: '#fff', weight: 1.5, fillColor: CAT_COLOR[p.c], fillOpacity: .92 })
        .bindPopup('<b>' + esc(p.n) + '</b><br>' + esc(p.p) + '<br>' + CAT_LABEL[p.c] + ' &bull; foto ' + p.f + '/3')
        .addTo(dashMapLayer);
    });
    if (pts.length && !dashMapFitted) {
      dashMap.fitBounds(pts.map(function(p) { return [p.a, p.o]; }), { padding: [30, 30], maxZoom: 15 });
      dashMapFitted = true;
    }
    setTimeout(function() { dashMap.invalidateSize(); }, 250);
    document.getElementById('map-legend').innerHTML = ['selesai', 'proses', 'bermasalah', 'belum'].map(function(c) {
      return '<span><i style="background:' + CAT_COLOR[c] + '"></i>' + CAT_LABEL[c] + '</span>';
    }).join('') + '<span>' + pts.length + ' titik</span>';
  }
  function formatFsoClock_(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      const s = d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false });
      return String(s || '').replace('.', ':');
    } catch (e) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return hh + ':' + mm;
    }
  }
  function formatFsoScheduleClock_(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const clock = formatFsoClock_(iso);
    if (!clock) return '';
    try {
      const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' });
      if (fmt.format(new Date()) === fmt.format(d)) return clock;
      return clock + ' (' + d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short' }) + ')';
    } catch (e) {
      return clock;
    }
  }
  function formatFsoClockSec_(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      const s = d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      return String(s || '').replace(/\./g, ':');
    } catch (e) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      return hh + ':' + mm + ':' + ss;
    }
  }
  function formatFsoSyncSummaryText_(cfg) {
    if (!cfg) return '';
    const sum = cfg.syncSummary || { synced: 0, totalActive: 0, totalWo: 0, pct: 0 };
    const totalWo = sum.totalWo != null ? sum.totalWo : (cfg.totalWo || sum.totalActive || 0);
    const activePart = sum.totalActive > 0
      ? ('WO aktif tersinkron: ' + (sum.synced || 0) + '/' + sum.totalActive + ' (' + (sum.pct || 0) + '%)')
      : ('WO aktif tersinkron: 0/0 (semua selesai/retur)');
    const summaryText = activePart + ' • Total WO: ' + totalWo + '.';
    const poller = cfg.localPoller || null;
    if (!cfg.enabled) {
      return summaryText + ' Integrasi FSO sedang nonaktif.';
    }
    if (!poller) return summaryText;
    if (!poller.eventEnabled) {
      return summaryText + ' Event poller lokal dinonaktifkan di server.';
    }
    if (!poller.online) {
      const lastHb = poller.heartbeatAt ? (' (heartbeat terakhir ' + formatDraftTime_(poller.heartbeatAt) + ')') : '';
      return 'Sinkronisasi FSO ditunda karena PC lokal sedang mati/offline' + lastHb + '. ' + summaryText;
    }
    const cmd = poller.command;
    if (cmd && (cmd.status === 'pending' || cmd.status === 'running')) {
      const pMsg = (cmd.progress && cmd.progress.message) ? cmd.progress.message : 'Menunggu PC lokal memproses sinkronisasi manual...';
      return 'PC online (' + (poller.pollerId || 'pc-lokal') + ') — ' + pMsg + ' • ' + summaryText;
    }
    const lastSyncClock = formatFsoClock_(poller.lastSyncAt) || formatFsoClock_(poller.heartbeatAt);
    const nextClock = formatFsoScheduleClock_(poller.nextScheduleAt);
    const parts = ['terakhir sync ' + (lastSyncClock || 'belum ada')];
    if (nextClock) parts.push('jadwal berikutnya ' + nextClock);
    if (poller.lastSyncOk === false) parts.push('sync terakhir bermasalah (antrian diulang otomatis)');
    const winNote = cfg.workWindowOpen === false
      ? ' • di luar jam kerja ' + (cfg.workWindow || '05:00-22:00 WIB') + ' (sinkronisasi terjadwal dijeda; cek live per agenda tetap aktif)'
      : '';
    return 'PC online (' + (poller.pollerId || 'pc-lokal') + ') — ' + parts.join(', ') + winNote + '. ' + summaryText;
  }
  function renderDashboardFsoBanner_(cfg) {
    const bar = document.getElementById('dash-fso-sync-bar');
    const txt = document.getElementById('dash-fso-text');
    const dot = document.getElementById('dash-fso-dot');
    if (!bar || !txt) return;
    const isAdmin = Boolean(currentUser && currentUser.role === 'Administrator');
    if (!isAdmin || !cfg) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    const poller = cfg.localPoller || {};
    if (dot) dot.classList.toggle('is-active', Boolean(cfg.enabled && poller.active));
    txt.textContent = formatFsoSyncSummaryText_(cfg);
  }
  function renderDashboard() {
    if (!dash) return;
    renderDashboardFsoBanner_(dash.fsoSyncInfo || (appCache_.adminData && appCache_.adminData.fsoSettings) || null);
    const k = dash.kpi;
    setTxt('d-pct', k.pct + '%');
    document.getElementById('d-ring').style.setProperty('--p', k.pct);
    document.getElementById('d-bar').style.width = k.pct + '%';
    setTxt('d-selesai', fmtNum(k.woSelesai));
    setTxt('d-total', fmtNum(k.totalWo));
    setTxt('d-updated', 'Sinkron FSO ' + dash.updatedAt);
    setTxt('k-foto', k.fotoPct + '%');
    setTxt('k-foto-sub', k.fotoLengkap + ' dari ' + k.totalWo + ' WO sudah 3/3 foto');
    setTxt('k-perlu', fmtNum(k.perluFoto));
    setTxt('k-perlu-sub', 'Upload hari ini: ' + k.hariIni);
    setTxt('k-proses', fmtNum(k.proses));
    setTxt('k-masalah', fmtNum(k.bermasalah));
    const diff = k.bulanIni - k.bulanLalu;
    document.getElementById('k-delta').innerHTML = 'Bulan ini <b>' + k.bulanIni + '</b> WO terdokumentasi &bull; <span class="' + (diff >= 0 ? 'dx-up' : 'dx-down') + '">' + (diff >= 0 ? '▲ +' : '▼ ') + diff + '</span> vs bulan lalu';
    renderTrendChart();
    const cats = ['selesai', 'proses', 'bermasalah', 'belum'];
    if (typeof Chart !== 'undefined') {
      mkChart('ch-cat', {
        type: 'doughnut',
        data: {
          labels: cats.map(function(c) { return CAT_LABEL[c]; }),
          datasets: [{ data: cats.map(function(c) { return dash.cat[c]; }), backgroundColor: cats.map(function(c) { return CAT_COLOR[c]; }), borderWidth: 2 }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '64%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } } } }
      });
    } else {
      ensureChartJs_().then(function() { renderDashboardWithPeriod_(); }, function(err) {
        console.warn('Chart.js gagal dimuat; grafik dashboard dilewati.', err && err.message ? err.message : err);
      });
    }
    renderMap();
    document.getElementById('dx-feed').innerHTML = (dash.recent && dash.recent.length)
      ? dash.recent.map(function(r) {
          return '<div class="dx-feed-i"><span class="dot ' + (r.f === 3 ? 'ok' : '') + '"></span><div><b>' + esc(r.n) + '</b><small>' + esc(r.p) + ' &bull; ' + fmtTgl(r.t) + '</small></div>' +
            '<span class="status-pill ' + (r.f === 3 ? 'status-done' : '') + '">' + r.f + '/3</span></div>';
        }).join('')
      : '<p class="subtitle">Belum ada foto yang diunggah.</p>';
    document.getElementById('dx-petugas-body').innerHTML = dash.petugas.length
      ? dash.petugas.map(function(p, i) {
          return '<tr><td><span class="dx-rank r' + (i + 1) + '">' + (i + 1) + '</span></td>' +
            '<td><b>' + esc(p.petugas) + '</b></td><td>' + p.totalWo + '</td>' +
            '<td><span class="status-pill status-done">' + p.selesai + '</span></td>' +
            '<td>' + p.proses + '</td><td>' + (p.bermasalah ? '<b class="dx-down">' + p.bermasalah + '</b>' : 0) + '</td>' +
            '<td>' + p.fotoLengkap + '/' + p.totalWo + '</td>' +
            '<td class="dx-mini"><div class="progress-track"><div class="progress-fill" style="width:' + p.pct + '%"></div></div><small>' + p.pct + '%</small></td></tr>';
        }).join('')
      : '<tr><td colspan="8" class="text-center">Belum ada data petugas.</td></tr>';
    const a = dash.alerts;
    const items = [
      { n: k.perluFoto, c: '#0ea5e9', i: 'fa-camera', t: 'WO <b>belum lengkap foto dokumentasinya</b>' },
      { n: k.proses, c: '#3b5bfd', i: 'fa-spinner', t: 'WO <b>dalam tindak lanjut</b> di FSO' },
      { n: k.bermasalah, c: '#dc2626', i: 'fa-triangle-exclamation', t: 'WO berstatus <b>tunda / ditolak / retur</b>' },
      { n: a.tanpaFso, c: '#dc2626', i: 'fa-circle-question', t: 'WO <b>tidak ditemukan status FSO-nya</b>' },
      { n: a.tanpaKoordinat, c: '#ea580c', i: 'fa-location-crosshairs', t: 'WO <b>tanpa titik GPS</b> di MASTER_PELANGGAN' },
      { n: a.tanpaPetugas, c: '#dc2626', i: 'fa-user-slash', t: 'WO <b>belum punya petugas</b>' },
      { n: a.duplikat, c: '#ea580c', i: 'fa-clone', t: 'Nomor Agenda <b>ganda</b> di GAMET' }
    ].filter(function(x) { return x.n > 0; });
    document.getElementById('dx-alerts').innerHTML = items.length
      ? items.map(function(x) {
          return '<div class="dx-alert" style="--c:' + x.c + '"><span class="ic"><i class="fas ' + x.i + '"></i></span><div><b>' + fmtNum(x.n) + '</b> ' + x.t + '</div></div>';
        }).join('')
      : '<div class="dx-alert" style="--c:#16a34a"><span class="ic"><i class="fas fa-check"></i></span><div>Semua data bersih. Tidak ada yang perlu ditindaklanjuti.</div></div>';
  }
  // ================= 3. WORK ORDER (REKAPAN PEMISAH BELUM VS SUDAH DITANGANI) =================
  function loadPetugasOptions(selectId, selectedNama, forceRefresh) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const renderOpts = function(list) {
      const items = Array.isArray(list) ? list : [];
      sel.innerHTML = items.length
        ? items.map(function(p) {
            const selAttr = (selectedNama && p.nama === selectedNama) ? ' selected' : '';
            return '<option value="' + esc(p.nama) + '"' + selAttr + '>' + esc(p.nama) + ' (' + esc(p.username) + ')</option>';
          }).join('')
        : '<option value="">Belum ada akun Petugas</option>';
    };
    if (!forceRefresh && Array.isArray(appCache_.petugasList) && !appCache_.dirty.petugas && appCache_.ownerKey === getAppOwnerKey_()) {
      renderOpts(appCache_.petugasList);
      return;
    }
    google.script.run
      .withSuccessHandler(function(list) {
        appCache_.petugasList = Array.isArray(list) ? list : [];
        appCache_.dirty.petugas = false;
        renderOpts(appCache_.petugasList);
      })
      .getPetugasList();
  }
  function refreshUnifiedAfterMutation_(silent) {
    versionNoChangeStreak_ = 0;
    markAppCacheDirty_(['wo', 'dashboard']);
    return ensureAppDataLoaded_(true).then(function(res) {
      if (res && res.wo) applyWoPayload_(res.wo);
      if (currentUser && currentUser.role === 'Administrator' && res && res.dashboard && res.dashboard.success) {
        dash = res.dashboard;
        const dashTab = document.getElementById('tab-dashboard');
        if (dashTab && !dashTab.classList.contains('hidden')) renderDashboardWithPeriod_();
      }
      if (isWoTabActive_()) setWoLoadStatus_('Diperbarui ' + (appCache_.loadedAt || '-'), 'ready');
      const ptHomeTab = document.getElementById('tab-petugas-home');
      if (ptHomeTab && !ptHomeTab.classList.contains('hidden')) renderMyTasks();
      const ptSt = document.getElementById('pt-load-status');
      if (ptSt) ptSt.textContent = 'Sinkron ' + (appCache_.loadedAt || '-');
      const dashSt = document.getElementById('dashboard-load-status');
      if (dashSt && currentUser && currentUser.role === 'Administrator') {
        dashSt.innerHTML = '<i class="fas fa-check-circle"></i> Data diperbarui ' + (appCache_.loadedAt || '-');
      }
    }).catch(function(err) {
      if (silent !== true) alert('Gagal memperbarui cache data: ' + (err && err.message ? err.message : err));
    });
  }
  function syncWoSheetNow() {
    setWoLoadStatus_('Memeriksa staging sheet WO → GAMET...', 'loading');
    google.script.run
      .withSuccessHandler(function(res) {
        if (res && res.success) {
          setWoLoadStatus_((res.message || 'Sinkronisasi selesai') + ' • Menyegarkan cache...', 'ready');
          refreshUnifiedAfterMutation_(true);
        } else {
          setWoLoadStatus_((res && res.message) || 'Sinkronisasi gagal', 'error');
        }
      })
      .withFailureHandler(function(err) {
        setWoLoadStatus_('Sinkronisasi gagal: ' + (err.message || String(err)), 'error');
      })
      .syncWoFromSheet(currentUser);
  }
  function updateWoRekapUI() {
    const isBelum = activeWoBucket === 'BELUM';
    const isSedang = activeWoBucket === 'SEDANG';
    const isFsoBelumProses = activeWoBucket === 'FSO_BELUM_PROSES' || isBelum || isSedang;
    const isFsoNoFoto = activeWoBucket === 'FSO_NO_FOTO';
    const isProses = activeWoBucket === 'PROSES';
    const isSelesai = activeWoBucket === 'SELESAI' || activeWoBucket === 'SUDAH';
    const isAll = activeWoBucket === 'ALL';
    const setActiveCard = function(id, active) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('active-rekap', active);
    };
    setActiveCard('rekap-wo-fso-belum', isFsoBelumProses || isProses);
    setActiveCard('rekap-wo-fso-sudah', isFsoNoFoto);
    setActiveCard('rekap-wo-sudah', isSelesai);
    setActiveCard('rekap-wo-semua', isAll);
    const heading = document.getElementById('wo-active-heading');
    const desc = document.getElementById('wo-active-desc');
    if (!heading || !desc) return;
    if (isBelum) {
      heading.innerHTML = '<i class="fas fa-image" style="color:#dc2626;"></i> Belum Upload Foto &amp; Belum FSO';
      desc.innerText = 'Menampilkan Work Order yang belum memiliki foto dokumentasi dan belum selesai di FSO';
    } else if (isSedang) {
      heading.innerHTML = '<i class="fas fa-camera" style="color:#d97706;"></i> Sudah Upload Foto, Belum FSO';
      desc.innerText = 'Menampilkan Work Order yang sudah upload foto tetapi belum selesai di FSO';
    } else if (isFsoBelumProses) {
      heading.innerHTML = '<i class="fas fa-hourglass-half" style="color:#d97706;"></i> Proses — FSO Belum Selesai';
      desc.innerText = 'Menampilkan Work Order dalam proses yang status FSO-nya belum selesai';
    } else if (isFsoNoFoto) {
      heading.innerHTML = '<i class="fas fa-file-circle-check" style="color:#2563eb;"></i> Proses — FSO Sudah Selesai (Belum Foto Lengkap)';
      desc.innerText = 'Menampilkan Work Order yang sudah selesai di FSO dan siap/perlu kelengkapan foto (3/3)';
    } else if (isSelesai) {
      heading.innerHTML = '<i class="fas fa-circle-check" style="color:#16a34a;"></i> Selesai (Foto Lengkap &amp; FSO Selesai)';
      desc.innerText = 'Menampilkan Work Order yang foto dokumentasinya sudah lengkap (3/3) dan sudah selesai di FSO';
    } else if (isProses) {
      heading.innerHTML = '<i class="fas fa-hourglass-half" style="color:#d97706;"></i> Work Order dalam Proses';
      desc.innerText = 'Menampilkan Work Order yang belum selesai: foto dokumentasi belum lengkap (3/3) atau FSO belum selesai';
    } else {
      heading.innerHTML = '<i class="fas fa-layer-group" style="color:#2563eb;"></i> Keseluruhan Work Order';
      desc.innerText = 'Menampilkan seluruh Work Order beserta progres foto dan FSO';
    }
  }
  function setActiveWoBucket(bucket) {
    if (isPetugasUser_() && (bucket === 'SUDAH' || bucket === 'SELESAI')) {
      bucket = 'FSO_BELUM_PROSES';
    }
    if (bucket === 'ALL' || bucket === 'PROSES' || bucket === 'FSO_BELUM_PROSES' || bucket === 'SELESAI' || bucket === 'BELUM' || bucket === 'SEDANG' || bucket === 'FSO_NO_FOTO') {
      activeWoBucket = bucket;
    } else {
      activeWoBucket = 'FSO_BELUM_PROSES';
    }
    selectedWoRows.clear();
    updateSelectedWoUI();
    updateWoRekapUI();
    renderActiveWoTable();
  }
  let woLoadRequestId_ = 0;
  function setWoLoadStatus_(message, state) {
    const el = document.getElementById('wo-load-status');
    if (!el) return;
    el.className = 'wo-load-status' + (state ? ' is-' + state : '');
    el.innerHTML = (state === 'loading' ? '<i class="fas fa-circle-notch fa-spin"></i> ' :
      state === 'error' ? '<i class="fas fa-triangle-exclamation"></i> ' : '<i class="fas fa-circle-check"></i> ') + esc(message || 'Data siap');
  }
  function isWoTabActive_() {
    const tabWo = document.getElementById('tab-wo');
    return Boolean(tabWo && !tabWo.classList.contains('hidden') && currentUser);
  }
  function loadWoOnly(silent, forceRefresh) {
    if (!isWoTabActive_()) return;
    closeStatusPopover();
    const shouldForce = forceRefresh === true || (forceRefresh === undefined && silent !== true);
    if (!shouldForce && appCache_.wo && !appCache_.dirty.wo && appCache_.ownerKey === getAppOwnerKey_()) {
      applyWoPayload_(appCache_.wo);
      setWoLoadStatus_('Cache aktif (' + (appCache_.loadedAt || '-') + ')', 'ready');
      return;
    }
    const requestId = ++woLoadRequestId_;
    setWoLoadStatus_('Memuat Work Order...', 'loading');
    ensureAppDataLoaded_(shouldForce).then(function(res) {
      if (requestId !== woLoadRequestId_ || !isWoTabActive_()) return;
      if (res && res.wo) applyWoPayload_(res.wo);
      setWoLoadStatus_('Diperbarui ' + (appCache_.loadedAt || new Date().toLocaleTimeString('id-ID', {hour:'2-digit',minute:'2-digit'})), 'ready');
    }).catch(function(err) {
      if (requestId !== woLoadRequestId_ || !isWoTabActive_()) return;
      setWoLoadStatus_('Gagal memuat WO', 'error');
      if (silent !== true) alert('Gagal memuat data WO: ' + (err && err.message ? err.message : err));
    });
  }
  function renderFotoDocIcon_(w, encodedWo) {
    const f1 = Boolean(String(w.fotoSebelum || '').trim());
    const f2 = Boolean(String(w.fotoSesudah || '').trim());
    const f3 = Boolean(String(w.fotoPersil || '').trim());
    const cnt = (f1 ? 1 : 0) + (f2 ? 1 : 0) + (f3 ? 1 : 0);
    const meta = [w.idpel ? 'IDPEL: ' + w.idpel : '', (w.nomorAgenda && w.nomorAgenda !== '-') ? 'Agenda: ' + w.nomorAgenda : ''].filter(Boolean).join(' | ');
    const detailText =
      (meta ? meta + '\n' : '') +
      'Foto Sebelum: ' + (f1 ? 'Sudah diunggah' : 'Belum') + '\n' +
      'Foto Sesudah: ' + (f2 ? 'Sudah diunggah' : 'Belum') + '\n' +
      'Foto Persil: ' + (f3 ? 'Sudah diunggah' : 'Belum');
    if (cnt === 0) {
      return '<button type="button" class="status-icon-btn icon-photo-empty" data-pop-title="' +
        escapeHtmlAttr_('FOTO DOKUMENTASI: Belum Ada Foto (0/3)') + '" data-pop-desc="' +
        escapeHtmlAttr_(detailText) + '" aria-label="Status foto belum ada"><i class="fas fa-image"></i></button>';
    }
    const cls = cnt === 3 ? 'icon-done' : 'icon-wait';
    const popTitle = cnt === 3
      ? 'FOTO DOKUMENTASI: Lengkap (3/3)'
      : 'FOTO DOKUMENTASI: Sebagian (' + cnt + '/3)';
    return '<button type="button" class="status-icon-btn ' + cls + '" ' +
      'data-pop-title="' + escapeHtmlAttr_(popTitle) + '" ' +
      'data-pop-desc="' + escapeHtmlAttr_(detailText + '\nKlik ikon untuk melihat & zoom foto') + '" ' +
      'aria-label="' + escapeHtmlAttr_(popTitle) + '" onclick="openWoPhotos(\'' + encodedWo + '\')"><i class="fas fa-images"></i></button>';
  }
  function toggleWoFilterDrawer() {
    const drawer = document.getElementById('wo-filter-drawer');
    const btn = document.getElementById('btn-wo-filter-toggle');
    if (!drawer) return;
    const isHidden = drawer.classList.toggle('hidden');
    if (btn) btn.setAttribute('aria-expanded', String(!isHidden));
  }
  window.toggleWoFilterDrawer = toggleWoFilterDrawer;
  function hasActiveWoFilters_() {
    const kw = (document.getElementById('wo-search-input')?.value || '').trim();
    const flt = document.getElementById('wo-fso-filter')?.value || 'ALL';
    const srt = document.getElementById('wo-sort-select')?.value || 'NEWEST';
    return Boolean(kw) || flt !== 'ALL' || srt !== 'NEWEST' || isPeriodActive_();
  }
  function syncWoFilterBadge_() {
    const btn = document.getElementById('btn-wo-filter-toggle');
    if (!btn) return;
    const flt = document.getElementById('wo-fso-filter')?.value || 'ALL';
    const srt = document.getElementById('wo-sort-select')?.value || 'NEWEST';
    const active = isPeriodActive_() || flt !== 'ALL' || srt !== 'NEWEST';
    btn.classList.toggle('has-active', active);
    const clearBtn = document.getElementById('btn-wo-clear-filter');
    if (clearBtn) clearBtn.classList.toggle('hidden', !hasActiveWoFilters_());
  }
  function clearWoFilters() {
    closePeriodPicker_();
    const searchEl = document.getElementById('wo-search-input');
    if (searchEl) searchEl.value = '';
    const fltEl = document.getElementById('wo-fso-filter');
    if (fltEl) fltEl.value = 'ALL';
    const sortEl = document.getElementById('wo-sort-select');
    if (sortEl) sortEl.value = 'NEWEST';
    periodState = { from: '', to: '', preset: '' };
    syncPeriodControls_();
    const drawer = document.getElementById('wo-filter-drawer');
    if (drawer) drawer.classList.add('hidden');
    const toggleBtn = document.getElementById('btn-wo-filter-toggle');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    selectedWoRows.clear();
    updateSelectedWoUI();
    refreshWoCounts_();
    updateWoRekapUI();
    renderActiveWoTable();
    if (currentUser && currentUser.role === 'Administrator') {
      const tab = document.getElementById('tab-dashboard');
      if (tab && !tab.classList.contains('hidden')) renderDashboardWithPeriod_();
    }
  }
  window.clearWoFilters = clearWoFilters;
  function renderActiveWoTable() {
    syncWoFilterBadge_();
    const isAdmin = Boolean(currentUser && currentUser.role === 'Administrator');
    const colCount = isAdmin ? 7 : 5;
    const isSedangView = activeWoBucket === 'SEDANG';
    const isSelesaiView = activeWoBucket === 'SELESAI' || activeWoBucket === 'SUDAH';
    const isFsoBelumView = activeWoBucket === 'FSO_BELUM_PROSES';
    const isFsoNoFotoView = activeWoBucket === 'FSO_NO_FOTO';
    const isBelumView = activeWoBucket === 'BELUM';
    const isProsesView = activeWoBucket === 'PROSES';
    const isAllView = activeWoBucket === 'ALL';
    let rawBase;
    if (isAllView) rawBase = woRows;
    else if (isSelesaiView) rawBase = woRows.filter(isWoSelesai_);
    else if (isFsoBelumView) rawBase = woRows.filter(function(w) { return !isWoSelesai_(w) && !w.fsoSelesai; });
    else if (isFsoNoFotoView) rawBase = woRows.filter(function(w) { return !isWoSelesai_(w) && Boolean(w.fsoSelesai); });
    else if (isProsesView) rawBase = woRows.filter(function(w) { return !isWoSelesai_(w); });
    else if (isSedangView) rawBase = woSedangRows;
    else rawBase = woBelumRows;
    const baseRows = periodFiltered_(rawBase);
    const cbAll = document.getElementById('wo-check-all');
    if (cbAll) cbAll.checked = false;
    const kw = (document.getElementById('wo-search-input')?.value || '').toLowerCase().trim();
    const flt = isAdmin ? (document.getElementById('wo-fso-filter')?.value || 'ALL') : 'ALL';
    const srt = document.getElementById('wo-sort-select')?.value || 'NEWEST';
    const filtered = baseRows.filter(function(w) {
      if (kw) {
        const match =
          (w.nomorAgenda || '').toLowerCase().includes(kw) ||
          (w.idpel || '').toLowerCase().includes(kw) ||
          (w.nama || '').toLowerCase().includes(kw) ||
          (w.nomorMeter || '').toLowerCase().includes(kw) ||
          (w.nomorMeterBaru || '').toLowerCase().includes(kw) ||
          (w.tarif || '').toLowerCase().includes(kw) ||
          (w.daya || '').toLowerCase().includes(kw) ||
          (w.alamat || '').toLowerCase().includes(kw) ||
          (w.petugas || '').toLowerCase().includes(kw) ||
          (w.fsoStatus || '').toLowerCase().includes(kw) ||
          (w.fsoKeterangan || '').toLowerCase().includes(kw);
        if (!match) return false;
      }
      if (flt === 'FSO_SELESAI') return Boolean(w.fsoSelesai);
      if (flt === 'FSO_MENUNGGU') return Boolean(w.fsoMenunggu);
      if (flt === 'FSO_BELUM') return !w.fsoSelesai;
      return true;
    });
    const sorted = filtered.slice();
    sorted.sort(function(a, b) {
      if (srt === 'AGENDA_ASC') return (a.nomorAgenda || '').localeCompare(b.nomorAgenda || '');
      if (srt === 'IDPEL_ASC') return (a.idpel || '').localeCompare(b.idpel || '');
      if (srt === 'PETUGAS_ASC') return (a.petugas || '').localeCompare(b.petugas || '');
      if (srt === 'FSO_STATUS') return (a.fsoStatus || '').localeCompare(b.fsoStatus || '');
      return b.rowIndex - a.rowIndex;
    });
    const tbody = document.getElementById('wo-tbody');
    const mList = document.getElementById('wo-mobile-list');
    if (!sorted.length) {
      const emptyText = isAllView
        ? 'Tidak ada data Work Order.'
        : (isSelesaiView
            ? 'Tidak ada Work Order yang sudah foto lengkap (3/3) & FSO selesai.'
            : (isProsesView
                ? 'Tidak ada Work Order dalam proses.'
                : (isSedangView
                    ? 'Tidak ada Work Order yang sudah foto tetapi belum FSO.'
                    : (isFsoNoFotoView
                        ? 'Tidak ada Work Order yang sudah FSO tetapi belum foto.'
                        : 'Tidak ada Work Order yang belum foto dan belum FSO.'))));
      const fullEmpty = emptyText + (isPeriodActive_() ? ' (periode: ' + esc(periodLabel_()) + ')' : '');
      tbody.innerHTML = '<tr><td colspan="' + colCount + '" class="text-center">' + fullEmpty + '</td></tr>';
      if (mList) mList.innerHTML = '<div class="card text-center"><p class="subtitle">' + fullEmpty + '</p></div>';
      return;
    }
    tbody.innerHTML = sorted.map(function(w) {
      const encodedWo = encodeURIComponent(JSON.stringify(w)).replace(/'/g, '%27');
      const isChecked = selectedWoRows.has(w.rowIndex) ? ' checked' : '';
      const rowLabel = (w.nomorAgenda && w.nomorAgenda !== '-') ? w.nomorAgenda : (w.idpel || 'WO');
      const checkCell = isAdmin
        ? '<td class="text-center"><input type="checkbox" class="wo-row-checkbox" value="' + w.rowIndex + '"' + isChecked + ' onchange="toggleWoRowCheckbox(' + w.rowIndex + ', this.checked)" style="width:16px; height:16px; cursor:pointer;" aria-label="Pilih WO ' + escapeHtmlAttr_(rowLabel) + '"></td>'
        : '';
      const petugasCell = isAdmin ? '<td>' + esc(w.petugas || '-') + '</td>' : '';
      const photoHtml = renderFotoDocIcon_(w, encodedWo);
      const meterBaruTxt = (w.nomorMeterBaru && w.nomorMeterBaru !== '-') ? (' → ' + esc(w.nomorMeterBaru)) : '';
      const tarifDayaTxt = esc(w.tarif || '-') + ' / ' + (w.daya ? esc(w.daya) + ' VA' : '-');
      let actionHtml = '<div class="wo-action-cell">' + syncWoBtn(w) + uploadBtn(w);
      if (isAdmin) {
        actionHtml += '<button type="button" class="wo-icon-action" onclick="openWoEditModal(\'' + encodedWo + '\')" aria-label="Edit WO" data-pop-title="Edit Work Order" data-pop-desc="Ubah petugas, nomor meter, atau detail WO ' + escapeHtmlAttr_(rowLabel) + '"><i class="fas fa-edit"></i></button>';
        actionHtml += '<button type="button" class="wo-icon-action is-danger" onclick="hapusWoPermanenSatu(' + w.rowIndex + ')" aria-label="Hapus WO permanen" data-pop-title="Hapus WO Permanen" data-pop-desc="Menghapus baris WO ' + escapeHtmlAttr_(rowLabel) + ' dari sheet GAMET secara permanen"><i class="fas fa-trash"></i></button>';
      }
      actionHtml += '</div>';
      return (
        '<tr>' +
          checkCell +
          '<td><span class="wo-cell-main">' + esc(w.nomorAgenda || '-') + '</span><span class="wo-cell-sub">IDPEL ' + esc(w.idpel || '-') + '</span></td>' +
          '<td class="wo-cell-addr"><span class="wo-cell-main">' + esc(w.nama || '-') + '</span><span class="wo-cell-sub">' + esc(w.alamat || '-') + gpsLine(w) + '</span></td>' +
          '<td><span class="wo-cell-main">' + esc(w.nomorMeter || '-') + meterBaruTxt + '</span><span class="wo-cell-sub">' + tarifDayaTxt + '</span></td>' +
          petugasCell +
          '<td class="text-center"><div class="wo-status-cell">' + renderFsoIcon(w) + photoHtml + fotoPill(w) + '</div></td>' +
          '<td>' + actionHtml + '</td>' +
        '</tr>'
      );
    }).join('');
    if (mList) {
      mList.innerHTML = sorted.map(function(w) {
        const encodedWo = encodeURIComponent(JSON.stringify(w)).replace(/'/g, '%27');
        const ag = String((w && w.nomorAgenda) || '').trim();
        const verified = ag && ag !== '-' ? getFreshVerifiedFso_(w.idpel, ag) : null;
        const isOk = verified ? Boolean(verified.selesai) : Boolean(w && w.fsoSelesai);
        const full = (w.fotoCount || 0) === 3;
        const mapBtn = (w.lat != null && w.lng != null)
          ? '<a class="wo-mcard-map" href="https://www.google.com/maps?q=' + encodeURIComponent(w.lat + ',' + w.lng) + '" target="_blank" rel="noopener"><i class="fas fa-location-dot" aria-hidden="true"></i> Peta</a>'
          : '';
        const tarifDaya = esc(w.tarif || '-') + (w.daya ? '/' + esc(w.daya) + 'VA' : '');
        const meterTxt = (w.nomorMeterBaru && w.nomorMeterBaru !== '-')
          ? '<span>Meter: <b>' + esc(w.nomorMeter || '-') + ' → ' + esc(w.nomorMeterBaru) + '</b></span>'
          : (w.nomorMeter && w.nomorMeter !== '-' ? '<span>Meter: <b>' + esc(w.nomorMeter) + '</b></span>' : '');
        const adminBtns = isAdmin
          ? '<button type="button" class="wo-mcard-btn" onclick="openWoEditModal(\'' + encodedWo + '\')" aria-label="Edit WO"><i class="fas fa-edit"></i></button>'
          : '';
        return (
          '<article class="wo-mcard">' +
            '<div class="wo-mcard-top">' +
              '<div class="wo-mcard-name">' + esc(w.nama || '-') + '</div>' +
              renderFsoIcon(w) +
            '</div>' +
            '<div class="wo-mcard-meta">' +
              '<span><b>' + esc(w.nomorAgenda || '-') + '</b></span>' +
              '<span>IDPEL ' + esc(w.idpel || '-') + '</span>' +
              '<span>' + tarifDaya + '</span>' +
              meterTxt +
            '</div>' +
            '<div class="wo-mcard-addr">' +
              '<span>' + esc(w.alamat || '-') + '</span>' +
              mapBtn +
            '</div>' +
            '<div class="wo-mcard-foot">' +
              '<div class="wo-mcard-left">' + renderFotoDocIcon_(w, encodedWo) + fotoPill(w) + '</div>' +
              '<div class="wo-mcard-btns">' +
                adminBtns +
                '<button type="button" class="wo-mcard-btn is-sync' + (isOk ? ' is-verified' : '') + '" onclick="syncFsoForWoRow(\'' + encodedWo + '\', this)">' +
                  '<i class="fas ' + (isOk ? 'fa-check' : 'fa-rotate') + '" aria-hidden="true"></i> ' + (isOk ? 'OK' : 'Sync') +
                '</button>' +
                '<button type="button" class="wo-mcard-btn is-upload" onclick="openFormModalFromWo(\'' + encodedWo + '\')">' +
                  '<i class="fas ' + (full ? 'fa-camera-rotate' : 'fa-camera') + '" aria-hidden="true"></i> ' + (full ? 'Ubah' : 'Upload') +
                '</button>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('');
    }
  }
  function updateSelectedWoUI() {
    const btn = document.getElementById('btn-delete-selected-wo');
    const countEl = document.getElementById('selected-wo-count');
    const btnHapus = document.getElementById('btn-hapus-selected-wo');
    const countHapusEl = document.getElementById('selected-wo-hapus-count');
    const count = selectedWoRows.size;
    if (btn && countEl) {
      countEl.innerText = count;
      btn.classList.toggle('hidden', count === 0);
    }
    if (btnHapus && countHapusEl) {
      countHapusEl.innerText = count;
      btnHapus.classList.toggle('hidden', count === 0 || !currentUser || currentUser.role !== 'Administrator');
    }
  }
  function toggleWoRowCheckbox(rowIndex, isChecked) {
    const num = Number(rowIndex);
    if (isChecked) {
      selectedWoRows.add(num);
    } else {
      selectedWoRows.delete(num);
    }
    updateSelectedWoUI();
  }
  function toggleSelectAllWo(masterCheckbox) {
    const checkboxes = document.querySelectorAll('#wo-tbody .wo-row-checkbox');
    checkboxes.forEach(function(cb) {
      cb.checked = masterCheckbox.checked;
      const rowNum = Number(cb.value);
      if (masterCheckbox.checked) {
        selectedWoRows.add(rowNum);
      } else {
        selectedWoRows.delete(rowNum);
      }
    });
    updateSelectedWoUI();
  }
  function handleDeleteSelectedWo() {
    const rowsToDelete = Array.from(selectedWoRows);
    if (rowsToDelete.length === 0) {
      alert('Centang minimal satu WO yang ingin dibatalkan.');
      return;
    }
    if (!confirm('Batalkan ' + rowsToDelete.length + ' WO yang dipilih?\n\nStatus WO akan menjadi DIBATALKAN dan barisnya disalin ke sheet WO_ARSIP. Data tetap tersimpan di GAMET untuk audit.')) return;
    showLoader('Membatalkan ' + rowsToDelete.length + ' WO terpilih...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        alert(res.message);
        if (res.success) {
          selectedWoRows.clear();
          updateSelectedWoUI();
          refreshUnifiedAfterMutation_(true);
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        alert('Error: ' + err.message);
      })
      .deleteSelectedWoRows(rowsToDelete, currentUser);
  }
  // ===== HAPUS WO PERMANEN (KHUSUS ADMIN) =====
  function jalankanHapusWoPermanen_(rows) {
    if (!currentUser || currentUser.role !== 'Administrator') {
      alert('Hanya Administrator yang dapat menghapus WO.');
      return;
    }
    showLoader('Menghapus ' + rows.length + ' WO...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        alert((res && res.message) || 'Selesai.');
        if (res && res.success) {
          selectedWoRows.clear();
          updateSelectedWoUI();
          refreshUnifiedAfterMutation_(true);
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        alert('Gagal menghapus WO: ' + (err && err.message ? err.message : err));
      })
      .hapusWoPermanen(rows, currentUser);
  }
  function hapusWoPermanenSatu(rowIndex) {
    const num = Number(rowIndex);
    const w = (woRows || []).find(function(x) { return Number(x.rowIndex) === num; });
    const label = w ? ((w.nomorAgenda && w.nomorAgenda !== '-') ? w.nomorAgenda : (w.idpel || '')) : '';
    if (!confirm('HAPUS PERMANEN WO ' + label + '?\n\nBaris WO akan dihapus dari sheet GAMET (salinan dicatat di WO_ARSIP). Tindakan ini tidak dapat dibatalkan.')) return;
    jalankanHapusWoPermanen_([num]);
  }
  function handleHapusWoSelected() {
    const rows = Array.from(selectedWoRows);
    if (!rows.length) {
      alert('Centang minimal satu WO yang ingin dihapus.');
      return;
    }
    if (!confirm('HAPUS PERMANEN ' + rows.length + ' WO yang dipilih?\n\nBaris WO akan dihapus dari sheet GAMET (salinan dicatat di WO_ARSIP). Tindakan ini tidak dapat dibatalkan.')) return;
    jalankanHapusWoPermanen_(rows);
  }
  function openWoEditModal(encodedWo) {
    const w = JSON.parse(decodeURIComponent(encodedWo));
    document.getElementById('edit-wo-row-index').value = w.rowIndex;
    document.getElementById('edit-wo-agenda').value = w.nomorAgenda === '-' ? '' : w.nomorAgenda;
    document.getElementById('edit-wo-idpel').value = w.idpel;
    document.getElementById('edit-wo-meter').value = w.nomorMeter === '-' ? '' : w.nomorMeter;
    document.getElementById('edit-wo-meter-baru').value = w.nomorMeterBaru || '';
    document.getElementById('edit-wo-tarif').value = w.tarif === '-' ? '' : w.tarif;
    document.getElementById('edit-wo-daya').value = w.daya === '-' ? '' : w.daya;
    document.getElementById('edit-wo-alamat').value = w.alamat === '-' ? '' : w.alamat;
    loadPetugasOptions('edit-wo-petugas', w.petugas, false);
    document.getElementById('wo-edit-modal').classList.remove('hidden');
  }
  function closeWoEditModal() {
    document.getElementById('wo-edit-modal').classList.add('hidden');
  }
  document.getElementById('wo-edit-form').addEventListener('submit', function(e) {
    e.preventDefault();
    showLoader('Menyimpan perubahan WO...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        alert(res.message);
        if (res.success) {
          closeWoEditModal();
          refreshUnifiedAfterMutation_(true);
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        alert('Error: ' + err.message);
      })
      .updateWoData({
        rowIndex: document.getElementById('edit-wo-row-index').value,
        nomorAgenda: document.getElementById('edit-wo-agenda').value,
        idpel: document.getElementById('edit-wo-idpel').value,
        nomorMeter: document.getElementById('edit-wo-meter').value,
        nomorMeterBaru: document.getElementById('edit-wo-meter-baru').value,
        tarif: document.getElementById('edit-wo-tarif').value,
        daya: document.getElementById('edit-wo-daya').value,
        alamat: document.getElementById('edit-wo-alamat').value,
        petugas: document.getElementById('edit-wo-petugas').value
      }, currentUser);
  });
  document.getElementById('form-wo-manual').addEventListener('submit', function(e) {
    e.preventDefault();
    const idpel = document.getElementById('wo-idpel').value.trim();
    const petugas = document.getElementById('wo-petugas').value;
    const agenda = document.getElementById('wo-agenda').value.trim();
    if (!petugas) {
      alert('Pilih petugas pelaksana terlebih dahulu.');
      return;
    }
    showLoader('Menyimpan Planning WO...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        alert(res.message);
        if (res.success) {
          document.getElementById('wo-idpel').value = '';
          document.getElementById('wo-agenda').value = '';
          refreshUnifiedAfterMutation_(true);
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        alert('Error: ' + err.message);
      })
      .addWoManual(idpel, petugas, agenda, currentUser);
  });
  function downloadWoTemplateCsv() {
    const csvContent = 'nomor_agenda,idpel,nomor_meter,tarif,daya,alamat,petugas,nomor_meter_baru\nAGD-202612-001,512345678901,86012345678,R1T,1300,JL. MERDEKA NO. 10 LUMAJANG,Budi Santoso,86099887766\n';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_wo_simpel.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
  function detectCsvSeparator_(line) {
    const commas = (line.match(/,/g) || []).length;
    const semis = (line.match(/;/g) || []).length;
    return semis > commas ? ';' : ',';
  }
  document.getElementById('form-wo-csv').addEventListener('submit', function(e) {
    e.preventDefault();
    const formEl = this;
    const file = document.getElementById('wo-csv-file').files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(evt) {
      const text = String(evt.target.result || '').replace(/^\uFEFF/, '');
      const lines = text.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(Boolean);
      if (lines.length < 2) {
        alert('File CSV tidak berisi data.');
        return;
      }
      const sep = detectCsvSeparator_(lines[0]);
      const items = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(sep).map(function(c) { return c.replace(/^"|"$/g, '').trim(); });
        items.push({
          nomorAgenda: cols[0] || '',
          idpel: cols[1] || '',
          nomorMeter: cols[2] || '',
          tarif: cols[3] || '',
          daya: cols[4] || '',
          alamat: cols[5] || '',
          petugas: cols[6] || '',
          nomorMeterBaru: cols[7] || ''
        });
      }
      const CHUNK_SIZE = 250;
      let totalAdded = 0;
      let totalSkipped = 0;
      const skippedSamples = [];
      function processChunk(offset) {
        if (offset >= items.length) {
          hideLoader();
          alert('Impor CSV selesai! Total Planning WO masuk ke GAMET: ' + totalAdded + ' dari ' + items.length + ' baris.' +
            (totalSkipped ? ' ' + totalSkipped + ' baris dilewati.' + (skippedSamples.length ? '\nContoh: ' + skippedSamples.join('; ') : '') : ''));
          formEl.reset();
          refreshUnifiedAfterMutation_(true);
          return;
        }
        const slice = items.slice(offset, offset + CHUNK_SIZE);
        const endIdx = Math.min(offset + CHUNK_SIZE, items.length);
        showLoader('Mengimpor Planning WO baris ' + (offset + 1) + ' - ' + endIdx + ' dari ' + items.length + '...');
        google.script.run
          .withSuccessHandler(function(res) {
            if (!res || res.success === false) {
              hideLoader();
              alert((res && res.message) || 'Terjadi kesalahan saat impor CSV.');
              return;
            }
            totalAdded += Number(res.addedCount || 0);
            totalSkipped += Number(res.skippedCount || 0);
            if (Array.isArray(res.skipped)) {
              res.skipped.forEach(function(s) {
                if (skippedSamples.length < 8) skippedSamples.push(s);
              });
            }
            processChunk(offset + CHUNK_SIZE);
          })
          .withFailureHandler(function(err) {
            hideLoader();
            alert('Error impor CSV: ' + err.message);
          })
          .addWoBatchCsv(slice, offset + 2, currentUser);
      }
      processChunk(0);
    };
    reader.readAsText(file);
  });
  // ================= 4. PENCARIAN IDPEL & MODAL GAMET =================
  // ---- Info tambahan: GPS, KD Gardu, NO JTR ----
  function gpsLine(w) {
    if (!w || (!w.kdGardu && !w.noJtr && w.lat == null)) return '';
    return '<span class="gps-line">Gardu ' + esc(w.kdGardu || '-') + ' &bull; JTR ' + esc(w.noJtr || '-') +
      (w.lat != null ? ' &bull; <a href="https://www.google.com/maps?q=' + w.lat + ',' + w.lng + '" target="_blank" rel="noopener"><i class="fas fa-location-dot"></i> GPS</a>' : '') + '</span>';
  }
  // ---- Form upload foto (petugas hanya mengunggah foto) ----
  let upWo = null;
  // Status verifikasi FSO untuk WO yang sedang dipilih di modal upload (hasil tombol Sync).
  // { idpel, agenda, selesai, status, keterangan, at } — null berarti belum/tidak valid.
  let uploadFsoSync_ = null;
  const verifiedFsoByAgenda_ = {};
  const FSO_VERIFY_FRESH_MS_ = 5 * 60 * 1000;
  function uploadAgendaKey_() {
    if (!upWo) return '';
    const ag = String(upWo.nomorAgenda == null ? '' : upWo.nomorAgenda).trim();
    return (ag && ag !== '-') ? ag : '';
  }
  function getFreshVerifiedFso_(idpel, agenda) {
    const key = String(agenda || '').trim().toUpperCase();
    if (!key) return null;
    const rec = verifiedFsoByAgenda_[key];
    if (!rec) return null;
    if (String(rec.idpel || '') !== String(idpel || '')) return null;
    if (Date.now() - (rec.at || 0) > FSO_VERIFY_FRESH_MS_) return null;
    return rec;
  }
  function applyFsoSyncToLocalRows_(agenda, idpel, res) {
    if (!res || !res.success) return;
    const agKey = String(agenda || '').trim().toUpperCase();
    const idStr = String(idpel || '').trim();
    const statusText = String(res.status || '-');
    const selesai = Boolean(res.selesai);
    const fsoCat = res.fsoCat || (selesai ? 'selesai' : (res.status ? 'proses' : 'belum'));
    const ket = res.keterangan || '-';
    let touched = false;
    woRows.forEach(function(item) {
      const itemAg = String(item.nomorAgenda || '').trim().toUpperCase();
      if ((agKey && itemAg === agKey) || (!agKey && idStr && String(item.idpel || '').trim() === idStr)) {
        item.fsoStatus = statusText;
        item.fsoSelesai = selesai;
        item.fsoCat = fsoCat;
        item.fsoMenunggu = fsoCat === 'proses';
        item.fsoHasRecord = fsoCat !== 'belum';
        item.fsoKeterangan = ket;
        const hasFoto = Number(item.fotoCount || 0) > 0;
        item.woStage = selesai
          ? (hasFoto ? 'SUDAH' : 'FSO_NO_FOTO')
          : (hasFoto ? 'SEDANG' : 'BELUM');
        touched = true;
      }
    });
    if (touched) {
      const isPetugas = Boolean(currentUser && currentUser.role === 'Petugas');
      woBelumRows = woRows.filter(function(x) { return x.woStage === 'BELUM'; });
      woSedangRows = woRows.filter(function(x) { return x.woStage === 'SEDANG'; });
      woFsoNoFotoRows = woRows.filter(function(x) { return x.woStage === 'FSO_NO_FOTO'; });
      woSudahRows = isPetugas ? [] : woRows.filter(function(x) { return x.woStage === 'SUDAH'; });
      updateWoRekapUI();
      renderActiveWoTable();
    }
  }
  function setUploadStepState_(state) {
    const step1 = document.getElementById('fso-step-card');
    const step2 = document.getElementById('f-upload-step');
    const badge = document.getElementById('f-step2-badge');
    if (step1) {
      step1.classList.toggle('is-ok', state === 'ok');
      step1.classList.toggle('is-warn', state === 'warn');
    }
    const unlocked = state === 'ok';
    if (step2) step2.classList.toggle('is-locked', !unlocked);
    if (badge) {
      badge.classList.toggle('is-open', unlocked);
      badge.innerHTML = unlocked
        ? '<i class="fas fa-unlock" aria-hidden="true"></i> Siap diisi'
        : '<i class="fas fa-lock" aria-hidden="true"></i> Sync dulu';
    }
  }
  function setFsoSyncNote_(text, state) {
    const el = document.getElementById('i-fso-note');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('is-ok', state === 'ok');
    el.classList.toggle('is-warn', state === 'warn');
    setUploadStepState_(state);
  }
  function resetUploadFsoSyncUi_(noteText) {
    uploadFsoSync_ = null;
    const btn = document.getElementById('btn-sync-fso');
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('is-verified');
      btn.innerHTML = '<i class="fas fa-rotate" aria-hidden="true"></i> Sync Status FSO';
    }
    setFsoSyncNote_(noteText || 'Tekan Sync untuk mengecek apakah FSO Nomor Agenda ini sudah selesai.', '');
  }
  function setPv(k, url) {
    const el = document.getElementById('pv-' + k);
    const tile = document.getElementById('tile-' + k);
    if (tile) tile.classList.toggle('has-photo', Boolean(url));
    el.innerHTML = url
      ? '<img src="' + esc(url) + '" alt="" onerror="this.parentNode.textContent=\'Tersimpan\'">'
      : '<i class="fas fa-camera"></i>';
  }
  function previewFoto(input, k) {
    if (input.files && input.files[0]) setPv(k, URL.createObjectURL(input.files[0]));
  }
  function fillInfo(w) {
    document.getElementById('f-info').classList.toggle('hidden', !w);
    const step1 = document.getElementById('fso-step-card');
    if (step1) step1.classList.toggle('hidden', !w);
    const det = document.getElementById('f-wo-details');
    if (det) det.open = false;
    if (!w) return;
    const t = function(id, v) { document.getElementById(id).innerText = (v == null || v === '') ? '-' : v; };
    t('i-nama', w.nama);
    t('i-sub', (w.nomorAgenda || '-') + ' • IDPEL ' + w.idpel);
    document.getElementById('i-alamat').innerText = w.alamat || '';
    t('i-meter', w.nomorMeter);
    t('i-meter-baru', w.nomorMeterBaru || '-');
    t('i-tarif', (w.tarif || '-') + ' / ' + (w.daya ? w.daya + ' VA' : '-'));
    t('i-gardu', w.kdGardu);
    t('i-jtr', w.noJtr);
    const fs = document.getElementById('i-fso');
    fs.innerText = w.fsoStatus || '-';
    fs.className = 'status-pill ' + (w.fsoCat === 'selesai' ? 'status-done' : '');
    const mapHref = (w.lat != null && w.lng != null)
      ? 'https://www.google.com/maps?q=' + encodeURIComponent(w.lat + ',' + w.lng)
      : '';
    const gpsInline = document.getElementById('i-gps-inline');
    if (gpsInline) {
      gpsInline.innerHTML = mapHref
        ? '<a class="wo-mcard-map" href="' + mapHref + '" target="_blank" rel="noopener"><i class="fas fa-location-dot" aria-hidden="true"></i> Peta</a>'
        : '';
    }
    document.getElementById('i-gps').innerHTML = mapHref
      ? Number(w.lat).toFixed(6) + ', ' + Number(w.lng).toFixed(6) +
        ' <a href="' + mapHref + '" target="_blank" rel="noopener"><i class="fas fa-location-arrow"></i> Buka Peta</a>'
      : '-';
    document.getElementById('i-ket').innerText = (w.fsoKeterangan && w.fsoKeterangan !== '-') ? 'Keterangan FSO: ' + w.fsoKeterangan : '';
  }
  function selectUploadWo(w) {
    upWo = w;
    resetUploadFsoSyncUi_();
    document.getElementById('f-idpel').value = w.idpel;
    document.getElementById('f-stand-cabut').value = (w.standCabut != null && w.standCabut !== '') ? w.standCabut : '';
    fillInfo(w);
    setPv('sebelum', w.fotoSebelum); setPv('sesudah', w.fotoSesudah); setPv('persil', w.fotoPersil);
    const ag = uploadAgendaKey_();
    const cached = getFreshVerifiedFso_(w.idpel, ag);
    if (cached && cached.selesai) {
      uploadFsoSync_ = cached;
      const btn = document.getElementById('btn-sync-fso');
      if (btn) {
        btn.classList.add('is-verified');
        btn.innerHTML = '<i class="fas fa-check-circle" aria-hidden="true"></i> Terverifikasi Selesai (Sync Ulang)';
      }
      setFsoSyncNote_('Terverifikasi selesai: ' + cached.status + '. Silakan lanjut upload foto atau simpan draft.', 'ok');
    } else if (w && w.fsoSelesai && ag) {
      // Status FSO di data GAMET sudah selesai -> otomatis terverifikasi tanpa menekan Sync.
      const autoRec = {
        idpel: String(w.idpel || ''),
        agenda: ag,
        selesai: true,
        status: String(w.fsoStatus || 'Selesai'),
        keterangan: w.fsoKeterangan || '',
        at: Date.now(),
        auto: true
      };
      uploadFsoSync_ = autoRec;
      verifiedFsoByAgenda_[ag.toUpperCase()] = autoRec;
      const btn = document.getElementById('btn-sync-fso');
      if (btn) {
        btn.classList.add('is-verified');
        btn.innerHTML = '<i class="fas fa-check-circle" aria-hidden="true"></i> Terverifikasi Selesai (Sync Ulang)';
      }
      setFsoSyncNote_('Terverifikasi selesai: ' + autoRec.status + '. Silakan lanjut upload foto atau simpan draft.', 'ok');
    }
    // Prefetch cek live status FSO di latar belakang agar tombol Sync terasa instan saat ditekan.
    if (ag && !uploadFsoSync_) prefetchFsoAgendaCheck_(ag);
  }
  function onWoSearch() {
    const raw = String(document.getElementById('f-wo-search').value || '').trim();
    const key = raw.split(/\s+[\u2014\u2013-]\s+/)[0].trim();
    const w = woRows.find(function(x) {
      return x.idpel === key || x.nomorAgenda === key || (x.idpel + ' — ' + x.nama) === raw;
    });
    if (w) selectUploadWo(w);
  }
  // ===== Cek live status FSO per nomor agenda (PC lokal via Cloudflare tunnel, fallback status tersimpan) =====
  const FSO_LIVE_FETCH_TIMEOUT_MS_ = 3500;
  const FSO_PREFETCH_FRESH_MS_ = 45000;
  let fsoPrefetchByAgenda_ = {};
  function fsoStoredSuffix_(res) {
    if (!res || !res.fromStored) return '';
    return res.lastSyncLabel ? (' (data terakhir jam ' + res.lastSyncLabel + ')') : ' (data tersimpan GAMET)';
  }
  function fsoFetchLiveCheck_(checkUrl, token, agenda) {
    return new Promise(function(resolve, reject) {
      const sep = checkUrl.indexOf('?') >= 0 ? '&' : '?';
      const url = checkUrl + sep + 'agenda=' + encodeURIComponent(agenda) + '&token=' + encodeURIComponent(token) + '&_=' + Date.now();
      const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      let finished = false;
      const timer = setTimeout(function() {
        if (finished) return;
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
        finished = true;
        reject(new Error('Cek live timeout'));
      }, FSO_LIVE_FETCH_TIMEOUT_MS_);
      fetch(url, { method: 'GET', cache: 'no-store', mode: 'cors', signal: ctrl ? ctrl.signal : undefined })
        .then(function(r) {
          return r.text().then(function(t) {
            let j = null;
            try { j = JSON.parse(t); } catch (e) {}
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            if (!j || typeof j !== 'object') { reject(new Error('Respon cek live tidak valid (HTTP ' + r.status + ')')); return; }
            resolve(j);
          });
        })
        .catch(function(err) {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          reject(err && err.name === 'AbortError' ? new Error('Cek live timeout') : err);
        });
    });
  }
  function fsoStoredStatusCall_(agenda) {
    return new Promise(function(resolve) {
      google.script.run
        .withSuccessHandler(function(st) { resolve(st || null); })
        .withFailureHandler(function() { resolve(null); })
        .getFsoAgendaStoredStatus(agenda, currentUser);
    });
  }
  function fsoFallbackStored_(agenda, prep, liveErr) {
    const pre = prep && prep.stored;
    if (pre && pre.success) {
      const quick = Object.assign({}, pre, { fromStored: true, liveError: liveErr || '' });
      return Promise.resolve(quick);
    }
    return fsoStoredStatusCall_(agenda).then(function(st) {
      if (st && st.success) {
        st.fromStored = true;
        st.liveError = liveErr || '';
        return st;
      }
      return {
        success: false,
        code: (st && st.code) || 'LIVE_FAILED',
        pcOnline: prep ? prep.pcOnline : null,
        message: (liveErr ? (liveErr + ' ') : '') + ((st && st.message) || 'Belum ada data FSO tersimpan untuk agenda ini.')
      };
    });
  }
  // Selalu resolve dengan objek hasil (tidak pernah reject).
  function checkFsoAgendaLive_(agenda) {
    const ag = String(agenda || '').trim();
    return new Promise(function(resolve) {
      if (!ag) { resolve({ success: false, code: 'EMPTY_AGENDA', message: 'Nomor Agenda WO kosong.' }); return; }
      google.script.run
        .withSuccessHandler(function(prep) {
          if (!prep) { resolve({ success: false, message: 'Tidak ada respon server.' }); return; }
          if (prep.success && prep.mode === 'live' && prep.checkUrl && prep.token) {
            fsoFetchLiveCheck_(prep.checkUrl, prep.token, ag).then(function(live) {
              if (live && live.success) {
                live.fromLive = true;
                resolve(live);
                return;
              }
              const liveErr = (live && live.message) ? live.message : 'Cek live gagal.';
              fsoFallbackStored_(ag, prep, liveErr).then(resolve);
            }, function(err) {
              const liveErr = 'Cek live gagal: ' + ((err && err.message) ? err.message : String(err));
              fsoFallbackStored_(ag, prep, liveErr).then(resolve);
            });
            return;
          }
          if (prep.success) { resolve(prep); return; }
          if (prep.code === 'PC_OFFLINE') { resolve(prep); return; }
          if (prep.fallback && prep.fallback.success) {
            const fb = Object.assign({}, prep.fallback, { fromStored: true, liveUnavailable: true });
            if (prep.code) fb.liveError = prep.message || '';
            resolve(fb);
            return;
          }
          resolve(prep);
        })
        .withFailureHandler(function(err) {
          resolve({ success: false, message: 'Gagal menghubungi server: ' + ((err && err.message) ? err.message : String(err)) });
        })
        .syncFsoAgendaForWo(ag, currentUser);
    });
  }
  function prefetchFsoAgendaCheck_(agenda) {
    const ag = String(agenda || '').trim();
    if (!ag) return null;
    const key = ag.toUpperCase();
    const now = Date.now();
    const existing = fsoPrefetchByAgenda_[key];
    if (existing && existing.promise && (now - existing.at) < FSO_PREFETCH_FRESH_MS_) return existing;
    const entry = { agenda: ag, at: now, promise: null };
    entry.promise = checkFsoAgendaLive_(ag);
    fsoPrefetchByAgenda_[key] = entry;
    return entry;
  }
  function consumeFsoPrefetch_(agenda) {
    const key = String(agenda || '').trim().toUpperCase();
    const entry = fsoPrefetchByAgenda_[key];
    if (!entry) return null;
    delete fsoPrefetchByAgenda_[key];
    if (!entry.promise || (Date.now() - entry.at) > FSO_PREFETCH_FRESH_MS_) return null;
    return entry.promise;
  }
  // Tombol Sync: cek live status FSO Nomor Agenda WO yang dipilih sebelum upload/simpan draft.
  function syncFsoForUpload() {
    if (!upWo) { alert('Pilih Work Order terlebih dahulu.'); return; }
    const agenda = uploadAgendaKey_();
    if (!agenda) {
      alert('Nomor Agenda WO ini kosong. Tidak dapat memverifikasi status FSO.');
      return;
    }
    const btn = document.getElementById('btn-sync-fso');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> Memeriksa via tunnel...'; }
    setFsoSyncNote_('Mengambil status FSO langsung melalui tunnel PC lokal...', '');
    uploadFsoSync_ = null;
    // Selalu panggil langsung melalui tunnel saat tombol Sync ditekan (tanpa pakai prefetch lama)
    delete fsoPrefetchByAgenda_[agenda.toUpperCase()];
    const pending = checkFsoAgendaLive_(agenda);
    pending.then(function(res) {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-rotate" aria-hidden="true"></i> Sync Status FSO'; }
      if (!res || !res.success) {
        const msg = (res && res.message) ? res.message : 'Gagal sinkronisasi FSO.';
        uploadFsoSync_ = null;
        setFsoSyncNote_(msg, 'warn');
        alert(msg);
        return;
      }
      const statusText = String(res.status || '-');
      const storedSuffix = res.fromLive ? ' (live via tunnel PC lokal)' : fsoStoredSuffix_(res);
      uploadFsoSync_ = {
        idpel: upWo ? String(upWo.idpel) : '',
        agenda: agenda,
        selesai: Boolean(res.selesai),
        status: statusText,
        keterangan: res.keterangan || '',
        at: Date.now()
      };
      verifiedFsoByAgenda_[agenda.toUpperCase()] = uploadFsoSync_;
      if (upWo) {
        upWo.fsoStatus = statusText;
        upWo.fsoSelesai = Boolean(res.selesai);
        upWo.fsoCat = res.fsoCat || (res.selesai ? 'selesai' : (res.status ? 'proses' : 'belum'));
        upWo.fsoKeterangan = res.keterangan || '';
        fillInfo(upWo);
      }
      applyFsoSyncToLocalRows_(agenda, upWo ? upWo.idpel : '', res);
      if (res.selesai) {
        if (btn) {
          btn.classList.add('is-verified');
          btn.innerHTML = '<i class="fas fa-check-circle" aria-hidden="true"></i> Terverifikasi Selesai (Sync Ulang)';
        }
        setFsoSyncNote_('Terverifikasi selesai: ' + statusText + (storedSuffix || ' (live PC lokal)') + '. Silakan lanjut upload foto atau simpan draft.', 'ok');
        toast('Status FSO sudah selesai (' + statusText + ')' + storedSuffix + '.', 'ok');
        if (res.liveError) toast('Cek live gagal, memakai status tersimpan.', 'warn');
      } else {
        if (btn) btn.classList.remove('is-verified');
        setFsoSyncNote_('Selesaikan dulu FSOnya. Status saat ini: ' + statusText + storedSuffix + '.', 'warn');
        alert('Selesaikan dulu FSOnya.\nStatus FSO Nomor Agenda ' + agenda + ' saat ini: ' + statusText + storedSuffix + '.');
      }
    });
  }
  window.syncFsoForUpload = syncFsoForUpload;
  function requireUploadFsoDone_() {
    if (!upWo) { alert('Pilih Work Order terlebih dahulu.'); return false; }
    const agenda = uploadAgendaKey_();
    if (!agenda) {
      alert('Nomor Agenda WO ini kosong. Tidak dapat memverifikasi status FSO.');
      return false;
    }
    if (!uploadFsoSync_ || uploadFsoSync_.idpel !== String(upWo.idpel) || uploadFsoSync_.agenda !== agenda) {
      alert('Tekan tombol Sync terlebih dahulu untuk memverifikasi status FSO Nomor Agenda ini.');
      return false;
    }
    if (!uploadFsoSync_.selesai) {
      alert('Selesaikan dulu FSOnya.\nStatus FSO Nomor Agenda ' + (agenda || '-') + ' saat ini: ' + (uploadFsoSync_.status || '-') + '.');
      return false;
    }
    return true;
  }
  function openUploadModal(w) {
    document.getElementById('gamet-form').reset();
    upWo = null; fillInfo(null);
    resetUploadFsoSyncUi_();
    ['sebelum', 'sesudah', 'persil'].forEach(function(k) { setPv(k, ''); });
    document.getElementById('f-wo-list').innerHTML = woRows.slice()
      .sort(function(a, b) { return (a.fotoCount || 0) - (b.fotoCount || 0); })
      .map(function(x) { return '<option value="' + esc(x.idpel + ' — ' + x.nama) + '">' + esc((x.nomorAgenda || '') + ' • ' + (x.fotoCount || 0) + '/3 foto') + '</option>'; }).join('');
    document.getElementById('f-picker').classList.toggle('hidden', Boolean(w));
    if (w) selectUploadWo(w);
    document.getElementById('gamet-modal').classList.remove('hidden');
  }
  function openFormModal() { openUploadModal(null); }
  function openFormModalFromWo(encodedWo) { openUploadModal(JSON.parse(decodeURIComponent(encodedWo))); }
  function closeFormModal() {
    document.getElementById('gamet-modal').classList.add('hidden');
  }
  function compressImageBase64_(inputId) {
    return new Promise(function(resolve, reject) {
      const el = document.getElementById(inputId);
      const file = el && el.files ? el.files[0] : null;
      if (!file) {
        resolve({ base64: '', name: '' });
        return;
      }
      const reader = new FileReader();
      reader.onload = function(evt) {
        const img = new Image();
        img.onload = function() {
          const maxDim = 960;
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.65);
          const cleanFileName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          resolve({ base64: compressedDataUrl, name: cleanFileName });
        };
        img.onerror = function() {
          reject(new Error('Foto tidak dapat dibaca. Silakan pilih atau ambil ulang foto.'));
        };
        img.src = evt.target.result;
      };
      reader.onerror = function() {
        reject(new Error('Gagal membaca file foto. Silakan coba lagi.'));
      };
      reader.readAsDataURL(file);
    });
  }
  // Draft foto disimpan di IndexedDB (lebih sesuai untuk foto/base64 dibanding localStorage).
  const GAMET_DRAFT_DB = 'GAMET_PRO_DRAFTS_V1';
  function openDraftDb_() {
    return new Promise(function(resolve, reject) {
      if (!window.indexedDB) return reject(new Error('Browser tidak mendukung penyimpanan draft lokal.'));
      const req = indexedDB.open(GAMET_DRAFT_DB, 1);
      req.onupgradeneeded = function() {
        const db = req.result;
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' });
      };
      req.onsuccess = function() { resolve(req.result); };
      req.onerror = function() { reject(req.error || new Error('Gagal membuka penyimpanan draft.')); };
    });
  }
  function draftDbAction_(mode, value) {
    return openDraftDb_().then(function(db) {
      return new Promise(function(resolve, reject) {
        const tx = db.transaction('drafts', mode === 'getAll' ? 'readonly' : 'readwrite');
        const store = tx.objectStore('drafts');
        let req = mode === 'getAll' ? store.getAll() : (mode === 'put' ? store.put(value) : store.delete(value));
        req.onsuccess = function() { resolve(req.result); };
        req.onerror = function() { reject(req.error); };
        tx.oncomplete = function() { db.close(); };
        tx.onerror = function() { db.close(); reject(tx.error); };
      });
    });
  }
  function getCurrentGps_() {
    return new Promise(function(resolve, reject) {
      if (!navigator.geolocation) return reject(new Error('Browser tidak mendukung GPS.'));
      navigator.geolocation.getCurrentPosition(function(pos) {
        resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy, timestamp: pos.timestamp });
      }, function(err) { reject(new Error('Lokasi GPS wajib aktif. ' + (err.message || 'Izin lokasi ditolak.'))); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  function calcDistanceMetersClient_(a, b) {
    if (!a || !b || a.lat == null || a.lng == null) return null;
    const rad = Math.PI / 180, R = 6371000;
    const dLat = (Number(b.latitude) - Number(a.lat)) * rad;
    const dLng = (Number(b.longitude) - Number(a.lng)) * rad;
    const q = Math.sin(dLat/2)**2 + Math.cos(Number(a.lat)*rad)*Math.cos(Number(b.latitude)*rad)*Math.sin(dLng/2)**2;
    return Math.round(2 * R * Math.atan2(Math.sqrt(q), Math.sqrt(1-q)));
  }
  function readStandCabut_() {
    const raw = String(document.getElementById('f-stand-cabut').value || '').trim().replace(',', '.');
    if (!raw) return { ok: false, message: 'Stand cabut wajib diisi.' };
    const num = Number(raw);
    if (!isFinite(num) || num < 0) return { ok: false, message: 'Stand cabut harus berupa angka yang valid (minimal 0).' };
    return { ok: true, value: raw };
  }
  function collectWoPayload_() {
    if (!upWo) return Promise.reject(new Error('Pilih Work Order terlebih dahulu.'));
    const stand = readStandCabut_();
    if (!stand.ok) return Promise.reject(new Error(stand.message));
    const ids = ['f-foto-sebelum', 'f-foto-sesudah', 'f-foto-persil'];
    if (!ids.some(function(i) { return document.getElementById(i).files.length; }))
      return Promise.reject(new Error('Pilih minimal satu foto.'));
    return Promise.all([getCurrentGps_(), Promise.all(ids.map(compressImageBase64_))]).then(function(result) {
      const gps = result[0], f = result[1];
      // Jarak hanya informasi. Tidak pernah memblokir penyimpanan draft atau upload.
      const distance = calcDistanceMetersClient_(upWo, gps);
      return { id: String(upWo.idpel) + '_' + Date.now(), idpel: upWo.idpel,
        nomorAgenda: (upWo.nomorAgenda && upWo.nomorAgenda !== '-') ? upWo.nomorAgenda : '', nama: upWo.nama, standCabut: stand.value, gps: gps, distanceMasterMeters: distance,
        fotoSebelumBase64: f[0].base64, fotoSebelumName: f[0].name,
        fotoSesudahBase64: f[1].base64, fotoSesudahName: f[1].name,
        fotoPersilBase64: f[2].base64, fotoPersilName: f[2].name,
        petugas: currentUser && currentUser.nama, savedAt: new Date().toISOString() };
    });
  }
  function updateDraftCount_() {
    draftDbAction_('getAll').then(function(items) {
      const mine = (items || []).filter(function(x) { return !x.petugas || !currentUser || x.petugas === currentUser.nama; });
      const el = document.getElementById('draft-count'); if (el) el.innerText = mine.length;
      const ptEl = document.getElementById('pt-cnt-draft'); if (ptEl) ptEl.innerText = mine.length;
      const btn = document.getElementById('btn-upload-drafts');
      if (btn) {
        btn.disabled = mine.length === 0;
        btn.classList.toggle('hidden', mine.length === 0);
      }
      const btnMgr = document.getElementById('btn-manage-drafts');
      if (btnMgr) btnMgr.classList.toggle('hidden', (items || []).length === 0);
      setTxt('pt-prof-draft', fmtNum(mine.length));
      setTxt('pt-prof-draft-btn', fmtNum(mine.length));
    }).catch(function() {});
  }
  // ================= KELOLA / HAPUS DRAFT TERSIMPAN DI BROWSER =================
  function formatDraftTime_(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return d.toLocaleString(); }
  }
  function draftPhotoCount_(d) {
    return ['fotoSebelumBase64', 'fotoSesudahBase64', 'fotoPersilBase64'].filter(function(k) { return d && d[k]; }).length;
  }
  function renderDraftManagerList_(items) {
    const list = document.getElementById('draft-mgr-list');
    const info = document.getElementById('draft-mgr-info');
    const btnAll = document.getElementById('btn-draft-delete-all');
    if (!list) return;
    const all = (items || []).slice().sort(function(a, b) {
      return String((b && b.savedAt) || '').localeCompare(String((a && a.savedAt) || ''));
    });
    const mine = all.filter(function(x) { return !x.petugas || !currentUser || x.petugas === currentUser.nama; });
    const others = all.length - mine.length;
    if (btnAll) btnAll.disabled = all.length === 0;
    if (info) {
      if (!all.length) {
        info.textContent = 'Tidak ada draft tersimpan di browser ini.';
      } else {
        info.innerHTML = '<b>' + all.length + '</b> draft tersimpan di browser ini' +
          (others > 0 ? ' (<b>' + mine.length + '</b> milik Anda, <b>' + others + '</b> milik petugas lain di perangkat ini).' : ' (semua milik Anda).') +
          ' Draft yang dihapus tidak dapat dikembalikan.';
      }
    }
    if (!all.length) {
      list.innerHTML = '<div class="draft-mgr-empty"><i class="fas fa-inbox"></i><span>Belum ada draft offline tersimpan.</span></div>';
      return;
    }
    list.innerHTML = all.map(function(x) {
      const isMine = !x.petugas || !currentUser || x.petugas === currentUser.nama;
      const id = String(x.id == null ? '' : x.id);
      const title = esc(x.nama || '(Tanpa nama)');
      const sub = 'IDPEL ' + esc(x.idpel || '-') + (x.nomorAgenda ? ' &bull; Agenda ' + esc(x.nomorAgenda) : '');
      const stand = (x.standCabut != null && String(x.standCabut) !== '') ? ' &bull; Stand ' + esc(String(x.standCabut)) : '';
      const owner = esc(x.petugas || 'Tanpa petugas');
      const when = esc(formatDraftTime_(x.savedAt));
      const photos = draftPhotoCount_(x);
      return '<div class="draft-mgr-item' + (isMine ? '' : ' is-other') + '">' +
        '<div class="draft-mgr-main">' +
          '<div class="draft-mgr-title">' + title + '</div>' +
          '<div class="draft-mgr-meta">' + sub + stand + '</div>' +
          '<div class="draft-mgr-tags">' +
            '<span class="draft-tag"><i class="fas fa-camera"></i> ' + photos + ' foto</span>' +
            '<span class="draft-tag"><i class="fas fa-clock"></i> ' + when + '</span>' +
            '<span class="draft-tag' + (isMine ? '' : ' draft-tag-warn') + '"><i class="fas fa-user"></i> ' + owner + (isMine ? '' : ' (petugas lain)') + '</span>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-danger btn-sm draft-mgr-del" data-draft-id="' + esc(id) + '" onclick="deleteDraftById(this.dataset.draftId)" aria-label="Hapus draft ' + title + '">' +
          '<i class="fas fa-trash-can"></i> Hapus' +
        '</button>' +
      '</div>';
    }).join('');
  }
  function refreshDraftManager_() {
    const list = document.getElementById('draft-mgr-list');
    if (list) list.innerHTML = '<div class="draft-mgr-loading"><i class="fas fa-circle-notch fa-spin"></i><span>Memuat draft...</span></div>';
    return draftDbAction_('getAll').then(function(items) {
      renderDraftManagerList_(items || []);
      return items || [];
    }).catch(function(err) {
      const msg = (err && err.message) ? err.message : String(err || '');
      if (list) list.innerHTML = '<div class="draft-mgr-empty"><i class="fas fa-triangle-exclamation"></i><span>Tidak dapat membaca penyimpanan draft: ' + esc(msg) + '</span></div>';
      const btnAll = document.getElementById('btn-draft-delete-all');
      if (btnAll) btnAll.disabled = true;
      return [];
    });
  }
  function openDraftManager() {
    const modal = document.getElementById('draft-mgr-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    refreshDraftManager_();
  }
  function closeDraftManager() {
    const modal = document.getElementById('draft-mgr-modal');
    if (modal) modal.classList.add('hidden');
  }
  function afterDraftsChanged_(msg) {
    updateDraftCount_();
    refreshDraftManager_();
    if (msg && typeof toast === 'function') toast(msg, 'ok');
  }
  function deleteDraftById(id) {
    if (!id) return;
    if (bgUploadRunning_) {
      if (typeof toast === 'function') toast('Upload draft sedang berjalan. Tunggu selesai sebelum menghapus draft.', 'err');
      return;
    }
    if (!confirm('Hapus draft ini dari browser? Tindakan ini tidak dapat dibatalkan.')) return;
    draftDbAction_('delete', String(id)).then(function() {
      afterDraftsChanged_('Draft berhasil dihapus dari browser.');
    }).catch(function(err) {
      if (typeof toast === 'function') toast('Gagal menghapus draft: ' + ((err && err.message) ? err.message : String(err)), 'err');
    });
  }
  function deleteAllSavedDrafts() {
    if (bgUploadRunning_) {
      if (typeof toast === 'function') toast('Upload draft sedang berjalan. Tunggu selesai sebelum menghapus draft.', 'err');
      return;
    }
    draftDbAction_('getAll').then(function(items) {
      const all = items || [];
      if (!all.length) {
        if (typeof toast === 'function') toast('Belum ada draft tersimpan di browser ini.', 'ok');
        refreshDraftManager_();
        return;
      }
      const msg = 'Hapus SEMUA ' + all.length + ' draft yang tersimpan di browser perangkat ini?\n\nSemua foto draft akan hilang dan tidak dapat dikembalikan. Draft yang sudah terunggah ke server tidak terpengaruh.';
      if (!confirm(msg)) return;
      showLoader('Menghapus draft tersimpan...');
      return Promise.all(all.map(function(x) { return draftDbAction_('delete', x.id); })).then(function() {
        hideLoader();
        afterDraftsChanged_('Semua ' + all.length + ' draft di browser berhasil dihapus.');
      }).catch(function(err) {
        hideLoader();
        const em = (err && err.message) ? err.message : String(err);
        if (typeof toast === 'function') toast('Sebagian draft gagal dihapus: ' + em, 'err');
        updateDraftCount_();
        refreshDraftManager_();
      });
    }).catch(function(err) {
      if (typeof toast === 'function') toast('Tidak dapat membaca draft: ' + ((err && err.message) ? err.message : String(err)), 'err');
    });
  }
  window.openDraftManager = openDraftManager;
  window.closeDraftManager = closeDraftManager;
  window.deleteDraftById = deleteDraftById;
  window.deleteAllSavedDrafts = deleteAllSavedDrafts;
  window.refreshDraftManager_ = refreshDraftManager_;
  function saveCurrentWoDraft() {
    if (!upWo) { alert('Pilih Work Order terlebih dahulu.'); return; }
    if (!requireUploadFsoDone_()) return;
    showLoader('Mengambil GPS dan menyimpan draft foto...');
    collectWoPayload_().then(function(payload) {
      // store.put() mengembalikan key draft, bukan payload; kembalikan payload agar info jarak tetap terbaca.
      return draftDbAction_('put', payload).then(function() { return payload; });
    }).then(function(payload) {
      hideLoader(); closeFormModal(); updateDraftCount_();
      const savedMsg = 'Draft WO tersimpan di perangkat. Draft dapat diunggah bersama-sama saat jaringan tersedia.';
      if (payload.distanceMasterMeters !== null && payload.distanceMasterMeters > 1000) {
        alert('INFORMASI JARAK\nJarak GPS HP ke titik MASTER_PELANGGAN: ' + payload.distanceMasterMeters + ' meter (lebih dari 1.000 meter).\nDraft tetap berhasil disimpan.');
      }
      toast(savedMsg, 'ok');
    }).catch(function(err) {
      hideLoader(); alert('Draft gagal disimpan: ' + err.message);
    });
  }
  function uploadDraftOne_(draft) {
    return new Promise(function(resolve, reject) {
      function run_(allowRetry) {
        google.script.run.withSuccessHandler(function(res) {
          if (res && res.code === 'FSO_NOT_DONE' && allowRetry) {
            setTimeout(function() { run_(false); }, 3000);
            return;
          }
          if (res && res.success) resolve(res); else reject(new Error((res && res.message) || 'Upload draft gagal.'));
        }).withFailureHandler(function(err) { reject(new Error(err.message || String(err))); })
          .saveWoFoto(draft, currentUser);
      }
      run_(true);
    });
  }
  let bgUploadRunning_ = false;
  let bgUploadDismissed_ = false;
  function paintUploadProgress_(done, total, success, failed, current, finished) {
    const panel = document.getElementById('bg-upload-panel');
    if (!panel) return;
    panel.classList.remove('hidden');
    if (!finished) panel.classList.remove('collapsed');
    const pct = total ? Math.round((done / total) * 100) : 0;
    const fill = document.getElementById('bg-upload-fill');
    if (fill) fill.style.width = pct + '%';
    const state = document.getElementById('bg-upload-state');
    if (state) state.textContent = finished ? 'Selesai' : 'Berjalan di latar aplikasi';
    const detail = document.getElementById('bg-upload-detail');
    if (detail) detail.textContent = (current ? current + ' • ' : '') + done + '/' + total + ' WO (' + pct + '%)';
    const result = document.getElementById('bg-upload-result');
    if (result) result.textContent = 'Berhasil ' + success + ' • Gagal ' + failed;
    const title = panel.querySelector('.bg-upload-head b');
    if (title) {
      title.innerHTML = finished
        ? '<i class="fas fa-circle-check" aria-hidden="true"></i> Upload Draft Selesai'
        : '<i class="fas fa-cloud-arrow-up" aria-hidden="true"></i> Upload Draft WO';
    }
  }
  function dismissUploadProgress() {
    const panel = document.getElementById('bg-upload-panel');
    if (panel && !bgUploadRunning_) panel.classList.add('hidden');
    else if (panel) panel.classList.add('collapsed');
  }
  function uploadAllSavedDrafts() {
    if (bgUploadRunning_) { switchTab('wo', document.querySelector('.nav-item[data-tab="wo"]')); return; }
    draftDbAction_('getAll').then(function(items) {
      const mine = (items || []).filter(function(x) { return !x.petugas || !currentUser || x.petugas === currentUser.nama; });
      if (!mine.length) { alert('Belum ada draft WO tersimpan di perangkat ini.'); return; }
      if (!confirm('Mulai upload ' + mine.length + ' draft WO secara berurutan? Anda tetap dapat berpindah menu selama proses berlangsung.')) return;
      bgUploadRunning_ = true;
      bgUploadDismissed_ = false;
      let done = 0, success = 0, failed = 0;
      const failedItems = [];
      paintUploadProgress_(0, mine.length, 0, 0, 'Menyiapkan antrean', false);
      const runNext = function(index) {
        if (index >= mine.length) {
          bgUploadRunning_ = false;
          paintUploadProgress_(done, mine.length, success, failed, '', true);
          updateDraftCount_();
          refreshUnifiedAfterMutation_(true);
          const summary = 'Upload kolektif selesai. Berhasil: ' + success + '. Gagal: ' + failed +
            (failedItems.length ? '\n\nDraft gagal tetap tersimpan:\n' + failedItems.join('\n') : '');
          toast(summary.replace(/\n/g, ' '), failed > 0 ? 'err' : 'ok');
          return;
        }
        const item = mine[index];
        paintUploadProgress_(done, mine.length, success, failed, 'Mengunggah ' + (item.nama || item.idpel), false);
        uploadDraftOne_(item).then(function(res) {
          success++;
          return draftDbAction_('delete', item.id);
        }).catch(function(err) {
          failed++;
          failedItems.push((item.idpel || item.nomorAgenda || 'WO') + ': ' + (err.message || 'Gagal'));
        }).then(function() {
          done++;
          paintUploadProgress_(done, mine.length, success, failed, '', false);
          // Yield to the browser between WO uploads; navigation remains available.
          window.setTimeout(function() { runNext(index + 1); }, 80);
        });
      };
      runNext(0);
    }).catch(function(err) { alert('Tidak dapat membaca draft: ' + err.message); });
  }
  const woPhotoCache_ = new Map();
  let woPhotoOpenSeq_ = 0;
  function setWoPhotoCache_(fileId, src) {
    if (!fileId || !src) return;
    if (woPhotoCache_.size >= 80) {
      const oldestKey = woPhotoCache_.keys().next().value;
      if (oldestKey) woPhotoCache_.delete(oldestKey);
    }
    woPhotoCache_.set(fileId, src);
  }
  function getDriveFileId_(rawUrl) {
    const url = String(rawUrl || '').trim();
    if (!url) return '';
    const match = url.match(/[?&]id=([a-zA-Z0-9_-]+)/) || url.match(/\/d\/([a-zA-Z0-9_-]+)/) || url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    return match && match[1] ? match[1] : '';
  }
  function attachWoPhotoCursorZoom_(previewEl, img, label) {
    if (!previewEl || !img || previewEl.dataset.zoomBound === '1') return;
    previewEl.dataset.zoomBound = '1';
    let zoom = 2.2;
    let hovering = false;
    const badge = previewEl.querySelector('.wo-photo-zoom-badge');
    const applyZoom = function(clientX, clientY) {
      const rect = previewEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
      img.style.transformOrigin = xPct.toFixed(2) + '% ' + yPct.toFixed(2) + '%';
      img.style.transform = 'scale(' + zoom.toFixed(2) + ')';
      if (badge) badge.textContent = zoom.toFixed(1) + 'x • Scroll / Klik';
    };
    const resetZoom = function() {
      hovering = false;
      previewEl.classList.remove('is-zooming');
      img.style.transform = '';
      img.style.transformOrigin = '50% 50%';
      if (badge) badge.textContent = 'Zoom';
    };
    previewEl.addEventListener('mouseenter', function(e) {
      if (!previewEl.classList.contains('is-loaded')) return;
      hovering = true;
      previewEl.classList.add('is-zooming');
      applyZoom(e.clientX, e.clientY);
    });
    previewEl.addEventListener('mousemove', function(e) {
      if (!hovering || !previewEl.classList.contains('is-loaded')) return;
      applyZoom(e.clientX, e.clientY);
    });
    previewEl.addEventListener('mouseleave', resetZoom);
    previewEl.addEventListener('wheel', function(e) {
      if (!previewEl.classList.contains('is-loaded')) return;
      e.preventDefault();
      zoom = Math.max(1.4, Math.min(4.5, zoom + (e.deltaY < 0 ? 0.35 : -0.35)));
      hovering = true;
      previewEl.classList.add('is-zooming');
      applyZoom(e.clientX, e.clientY);
    }, { passive: false });
    previewEl.addEventListener('click', function() {
      if (!previewEl.classList.contains('is-loaded') || !img.src) return;
      openLightbox(img.src, label);
    });
  }
  function openWoPhotos(encodedWo) {
    let w;
    try { w = JSON.parse(decodeURIComponent(encodedWo)); } catch (e) { alert('Data WO tidak valid.'); return; }
    const seq = ++woPhotoOpenSeq_;
    const gallery = document.getElementById('wo-photo-gallery');
    const subtitle = document.getElementById('wo-photo-subtitle');
    if (subtitle) subtitle.textContent = (w.nama || '-') + ' • IDPEL ' + (w.idpel || '-') + ' • Agenda ' + (w.nomorAgenda || '-');
    const photos = [
      { label: 'Foto Sebelum', url: w.fotoSebelum },
      { label: 'Foto Sesudah', url: w.fotoSesudah },
      { label: 'Foto Persil', url: w.fotoPersil }
    ];
    gallery.innerHTML = photos.map(function(p) {
      if (!String(p.url || '').trim()) {
        return '<figure class="wo-photo-item"><figcaption>' + esc(p.label) + '</figcaption><div class="wo-photo-empty">Belum ada foto</div></figure>';
      }
      return '<figure class="wo-photo-item"><figcaption>' + esc(p.label) + '</figcaption>' +
        '<div class="wo-photo-preview"><div class="wo-photo-loading"><i class="fas fa-circle-notch fa-spin"></i> Memuat foto...</div><img style="display:none" alt="' + esc(p.label) + '"><span class="wo-photo-zoom-badge">Zoom</span><span class="wo-photo-error" style="display:none"><i class="fas fa-image"></i> Foto tidak dapat dimuat</span></div></figure>';
    }).join('');
    document.getElementById('wo-photo-modal').classList.remove('hidden');

    const pendingSlots = [];
    const batchFallbackQueue = new Set();
    let batchTimer = null;
    let batchTriggered = false;

    const showLoaded = function(slot, src) {
      if (seq !== woPhotoOpenSeq_ || slot.done) return;
      slot.done = true;
      slot.img.onload = null;
      slot.img.onerror = null;
      if (slot.loadingEl) slot.loadingEl.style.display = 'none';
      slot.errorEl.style.display = 'none';
      slot.img.style.display = 'block';
      slot.previewEl.classList.add('is-loaded');
      attachWoPhotoCursorZoom_(slot.previewEl, slot.img, slot.label);
      setWoPhotoCache_(slot.fileId, src);
    };
    const showError = function(slot, msg) {
      if (seq !== woPhotoOpenSeq_ || slot.done) return;
      slot.done = true;
      if (slot.loadingEl) slot.loadingEl.style.display = 'none';
      slot.img.style.display = 'none';
      slot.errorEl.style.display = 'grid';
      slot.errorEl.textContent = msg || 'Foto tidak dapat dimuat';
    };
    const flushBatchFallback = function() {
      if (seq !== woPhotoOpenSeq_ || batchTriggered) return;
      const missing = pendingSlots.filter(function(s) { return !s.done && (batchFallbackQueue.size === 0 || batchFallbackQueue.has(s.fileId)); });
      const ids = Array.from(new Set(missing.map(function(s) { return s.fileId; })));
      if (!ids.length) return;
      batchTriggered = true;
      google.script.run
        .withSuccessHandler(function(res) {
          if (seq !== woPhotoOpenSeq_) return;
          const map = (res && res.success && res.photos) ? res.photos : {};
          missing.forEach(function(slot) {
            if (slot.done) return;
            const itemRes = map[slot.fileId];
            if (itemRes && itemRes.success && itemRes.dataUrl) {
              slot.img.onload = function() { showLoaded(slot, itemRes.dataUrl); };
              slot.img.onerror = function() { showError(slot, 'Foto gagal ditampilkan'); };
              slot.img.src = itemRes.dataUrl;
            } else {
              showError(slot, (itemRes && itemRes.message) || (res && res.message) || 'Foto tidak dapat dimuat');
            }
          });
        })
        .withFailureHandler(function(err) {
          if (seq !== woPhotoOpenSeq_) return;
          missing.forEach(function(slot) {
            showError(slot, 'Gagal mengambil foto: ' + (err.message || String(err)));
          });
        })
        .getWoPhotoPreviewsBatch(ids, gpSessionToken);
    };

    gallery.querySelectorAll('.wo-photo-item').forEach(function(item, index) {
      const img = item.querySelector('img');
      if (!img) return;
      const previewEl = item.querySelector('.wo-photo-preview');
      const errorEl = item.querySelector('.wo-photo-error');
      const loadingEl = item.querySelector('.wo-photo-loading');
      const fileId = getDriveFileId_(photos[index].url);
      const slot = { fileId: fileId, label: photos[index].label, img: img, previewEl: previewEl, errorEl: errorEl, loadingEl: loadingEl, done: false };
      if (!fileId) {
        showError(slot, 'Link foto tidak valid');
        return;
      }
      if (woPhotoCache_.has(fileId)) {
        const cachedSrc = woPhotoCache_.get(fileId);
        img.onload = function() { showLoaded(slot, cachedSrc); };
        img.onerror = function() { woPhotoCache_.delete(fileId); };
        img.src = cachedSrc;
        return;
      }
      pendingSlots.push(slot);
      const cdnUrl = 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(fileId) + '=w1600';
      img.referrerPolicy = 'no-referrer';
      img.onload = function() { showLoaded(slot, cdnUrl); };
      img.onerror = function() {
        if (slot.done) return;
        batchFallbackQueue.add(fileId);
        if (batchTimer) clearTimeout(batchTimer);
        batchTimer = window.setTimeout(flushBatchFallback, 50);
      };
      img.src = cdnUrl;
    });

    if (pendingSlots.length) {
      window.setTimeout(function() {
        if (seq !== woPhotoOpenSeq_ || batchTriggered) return;
        if (pendingSlots.some(function(s) { return !s.done; })) {
          batchFallbackQueue.clear();
          flushBatchFallback();
        }
      }, 1100);
    }
  }

  function closeWoPhotos() {
    woPhotoOpenSeq_++;
    document.getElementById('wo-photo-modal').classList.add('hidden');
  }
  window.openWoPhotos = openWoPhotos;
  window.closeWoPhotos = closeWoPhotos;
  window.dismissUploadProgress = dismissUploadProgress;
  window.uploadAllSavedDrafts = uploadAllSavedDrafts;
  window.addEventListener('online', updateDraftCount_);
  document.addEventListener('DOMContentLoaded', updateDraftCount_);
  setTimeout(updateDraftCount_, 500);

  document.getElementById('gamet-form').addEventListener('submit', function(e) {
    e.preventDefault();
    if (!upWo) { alert('Pilih Work Order terlebih dahulu.'); return; }
    if (!requireUploadFsoDone_()) return;
    const ids = ['f-foto-sebelum', 'f-foto-sesudah', 'f-foto-persil'];
    if (!ids.some(function(i) { return document.getElementById(i).files.length; })) {
      alert('Pilih minimal satu foto untuk diunggah.');
      return;
    }
    showLoader('Mengambil lokasi GPS & mengompresi foto...');
    collectWoPayload_().then(function(payload) {
      showLoader('Mengunggah foto & sinkronisasi status FSO...');
      function submitUploadOnce_(allowRetry) {
        google.script.run
          .withSuccessHandler(function(res) {
            if (!res.success && allowRetry && res.code === 'FSO_NOT_DONE' && uploadFsoSync_ && uploadFsoSync_.selesai && (Date.now() - uploadFsoSync_.at) < 90000) {
              // Cek live sudah menyatakan selesai; beri kesempatan event latar belakang poller menulis sheet GAMET lalu coba sekali lagi.
              setTimeout(function() { submitUploadOnce_(false); }, 3000);
              return;
            }
            hideLoader();
            if (res.success) {
              closeFormModal();
              toast(res.message, 'ok');
              refreshUnifiedAfterMutation_(true);
            } else {
              alert(res.message);
            }
          })
          .withFailureHandler(function(err) { hideLoader(); alert('Gagal mengunggah foto: ' + err.message); })
          .saveWoFoto(payload, currentUser);
      }
      submitUploadOnce_(true);
    }).catch(function(err) {
      hideLoader();
      alert('Gagal memproses foto: ' + (err && err.message ? err.message : err));
    });
  });
  // ================= 5. PANEL ADMINISTRATOR =================
  let adminUsersCache_ = [];
  let adminMastersCache_ = [];
  let adminUserRoleFilter_ = 'ALL';
  let adminActiveSubTab_ = 'fso';
  let fsoLastSettings_ = null;
  let fsoCurrentTunnelUrl_ = '';
  let fsoHbTickerTimer_ = null;
  let fsoHbMeta_ = { ms: 0, clock: '', online: false };

  function switchAdminSubTab(tabName) {
    const valid = ['fso', 'users', 'master'].indexOf(tabName) >= 0 ? tabName : 'fso';
    adminActiveSubTab_ = valid;
    document.querySelectorAll('#admin-subtabs .adm-subtab').forEach(function(btn) {
      const on = btn.getAttribute('data-admtab') === valid;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['fso', 'users', 'master'].forEach(function(name) {
      const pane = document.getElementById('adm-pane-' + name);
      if (pane) pane.classList.toggle('hidden', name !== valid);
    });
  }
  window.switchAdminSubTab = switchAdminSubTab;

  function openAdminModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.classList.remove('hidden');
    const firstInput = el.querySelector('input, select');
    if (firstInput) setTimeout(function() { try { firstInput.focus(); } catch (e) {} }, 60);
  }
  function closeAdminModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.add('hidden');
  }
  window.openAdminModal = openAdminModal;
  window.closeAdminModal = closeAdminModal;

  function setAdminUserRoleFilter_(role) {
    adminUserRoleFilter_ = role || 'ALL';
    document.querySelectorAll('#admin-user-role-chips .adm-chip').forEach(function(btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-role') === adminUserRoleFilter_);
    });
    renderFilteredAdminUsers_();
  }
  window.setAdminUserRoleFilter_ = setAdminUserRoleFilter_;

  function adminInitials_(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderFilteredAdminUsers_() {
    const listEl = document.getElementById('admin-user-list');
    const hintEl = document.getElementById('admin-user-hint');
    const searchEl = document.getElementById('admin-user-search');
    if (!listEl) return;
    const kw = String(searchEl ? searchEl.value : '').trim().toLowerCase();
    const filtered = adminUsersCache_.filter(function(u) {
      const role = String(u[3] || '');
      if (adminUserRoleFilter_ !== 'ALL' && role !== adminUserRoleFilter_) return false;
      if (!kw) return true;
      const hay = (String(u[0] || '') + ' ' + String(u[2] || '') + ' ' + role).toLowerCase();
      return hay.indexOf(kw) >= 0;
    });
    if (hintEl) {
      hintEl.textContent = filtered.length === adminUsersCache_.length
        ? ('Total ' + adminUsersCache_.length + ' akun terdaftar')
        : ('Menampilkan ' + filtered.length + ' dari ' + adminUsersCache_.length + ' akun');
    }
    if (!filtered.length) {
      listEl.innerHTML = '<li class="adm-empty-row">' + (adminUsersCache_.length ? 'Tidak ada akun yang cocok dengan filter.' : 'Belum ada akun terdaftar.') + '</li>';
      return;
    }
    listEl.innerHTML = filtered.map(function(u) {
      const username = String(u[0] || '-');
      const nama = String(u[2] || '-');
      const role = String(u[3] || 'Petugas');
      const isAdm = role === 'Administrator';
      return '<li class="adm-entity-item">' +
        '<div class="adm-entity-main">' +
          '<span class="adm-avatar' + (isAdm ? ' is-admin' : '') + '">' + esc(adminInitials_(nama)) + '</span>' +
          '<div class="adm-entity-text">' +
            '<div class="adm-entity-title">' + esc(nama) + '</div>' +
            '<div class="adm-entity-sub">@' + esc(username) + '</div>' +
          '</div>' +
        '</div>' +
        '<span class="adm-role-badge' + (isAdm ? ' is-admin' : '') + '">' + esc(role) + '</span>' +
      '</li>';
    }).join('');
  }
  window.renderFilteredAdminUsers_ = renderFilteredAdminUsers_;

  function renderFilteredAdminMasters_() {
    const listEl = document.getElementById('admin-master-list');
    const hintEl = document.getElementById('admin-master-hint');
    const searchEl = document.getElementById('admin-master-search');
    if (!listEl) return;
    const kw = String(searchEl ? searchEl.value : '').trim().toLowerCase();
    let items = [];
    let totalMatched = 0;
    if (!kw) {
      totalMatched = adminMastersCache_.length;
      items = adminMastersCache_.slice(-15).reverse();
    } else {
      const matched = [];
      for (let i = adminMastersCache_.length - 1; i >= 0; i--) {
        const m = adminMastersCache_[i];
        const hay = (String(m[0] || '') + ' ' + String(m[1] || '') + ' ' + String(m[2] || '') + ' ' + String(m[3] || '') + ' ' + String(m[4] || '') + ' ' + String(m[5] || '')).toLowerCase();
        if (hay.indexOf(kw) >= 0) matched.push(m);
      }
      totalMatched = matched.length;
      items = matched.slice(0, 40);
    }
    if (hintEl) {
      if (!adminMastersCache_.length) hintEl.textContent = 'Belum ada data master pelanggan.';
      else if (!kw) hintEl.textContent = 'Menampilkan ' + items.length + ' terbaru dari ' + adminMastersCache_.length + ' pelanggan — ketik di kotak pencarian untuk mencari IDPEL tertentu.';
      else hintEl.textContent = 'Ditemukan ' + totalMatched + ' dari ' + adminMastersCache_.length + ' pelanggan' + (totalMatched > items.length ? ' (menampilkan ' + items.length + ' teratas).' : '.');
    }
    if (!items.length) {
      listEl.innerHTML = '<li class="adm-empty-row">' + (kw ? 'IDPEL / pelanggan tidak ditemukan.' : 'Belum ada data master pelanggan.') + '</li>';
      return;
    }
    listEl.innerHTML = items.map(function(m) {
      const idpel = String(m[0] || '-');
      const nama = String(m[1] || '-');
      const meter = String(m[2] || '-');
      const tarif = String(m[3] || '-');
      const daya = String(m[4] || '-');
      const alamat = String(m[5] || '');
      return '<li class="adm-entity-item">' +
        '<div class="adm-entity-main">' +
          '<div class="adm-entity-text">' +
            '<div class="adm-entity-title">' + esc(idpel) + ' &mdash; ' + esc(nama) + '</div>' +
            '<div class="adm-entity-sub">Meter: ' + esc(meter) + (alamat ? ' &bull; ' + esc(alamat) : '') + '</div>' +
          '</div>' +
        '</div>' +
        '<span class="adm-role-badge">' + esc(tarif) + ' / ' + esc(daya) + ' VA</span>' +
      '</li>';
    }).join('');
  }
  window.renderFilteredAdminMasters_ = renderFilteredAdminMasters_;

  function renderAdminListsData_(res) {
    adminUsersCache_ = Array.isArray(res.users) ? res.users : [];
    adminMastersCache_ = Array.isArray(res.masters) ? res.masters : [];
    const uCountEl = document.getElementById('admin-user-count');
    const mCountEl = document.getElementById('admin-master-count');
    if (uCountEl) uCountEl.textContent = String(adminUsersCache_.length);
    if (mCountEl) mCountEl.textContent = String(adminMastersCache_.length);
    renderFilteredAdminUsers_();
    renderFilteredAdminMasters_();
    renderFsoSettings_(res.fsoSettings || null);
  }

  let fsoManualPollTimer_ = null;
  function stopFsoManualPoll_() {
    if (fsoManualPollTimer_) {
      clearTimeout(fsoManualPollTimer_);
      fsoManualPollTimer_ = null;
    }
  }
  function scheduleFsoManualPoll_() {
    stopFsoManualPoll_();
    fsoManualPollTimer_ = setTimeout(function() {
      fsoManualPollTimer_ = null;
      if (!currentUser || currentUser.role !== 'Administrator') return;
      google.script.run
        .withSuccessHandler(function(res) {
          if (!res || !res.success || !res.settings) return;
          renderFsoSettings_(res.settings);
          const poller = res.settings.localPoller || {};
          const cmd = poller.command;
          if (cmd && (cmd.status === 'pending' || cmd.status === 'running')) {
            scheduleFsoManualPoll_();
          } else if (cmd && cmd.status === 'done') {
            toast(cmd.message || 'Sinkronisasi manual via PC lokal selesai.', 'ok');
            if (cmd.result && cmd.result.changed > 0) refreshUnifiedAfterMutation_(true);
          } else if (cmd && cmd.status === 'failed') {
            toast(cmd.message || 'Sinkronisasi manual via PC lokal gagal.', 'err');
          }
        })
        .withFailureHandler(function() {})
        .getFsoSyncLiveStatus(currentUser);
    }, 4000);
  }

  function updateAdminHbAgeDisplay_() {
    const el = document.getElementById('fso-hb-age-live');
    if (!el) return;
    if (!fsoHbMeta_.ms) {
      el.textContent = '';
      el.className = 'adm-hb-age';
      return;
    }
    const ageSec = Math.max(0, Math.floor((Date.now() - fsoHbMeta_.ms) / 1000));
    const ageStr = ageSec < 120
      ? (ageSec + ' dtk lalu')
      : (ageSec < 3600 ? (Math.floor(ageSec / 60) + ' mnt lalu') : (Math.floor(ageSec / 3600) + ' jam lalu'));
    el.textContent = 'Heartbeat ' + (fsoHbMeta_.clock || '') + ' (' + ageStr + ')';
    el.className = 'adm-hb-age' + (ageSec > 120 || !fsoHbMeta_.online ? ' is-dead' : (ageSec > 60 ? ' is-stale' : ''));
  }
  function startAdminHbAgeTicker_() {
    if (fsoHbTickerTimer_) return;
    fsoHbTickerTimer_ = setInterval(function() {
      const tab = document.getElementById('tab-admin');
      if (!tab || tab.classList.contains('hidden') || document.hidden) return;
      updateAdminHbAgeDisplay_();
    }, 1000);
  }

  function copyFsoTunnelUrl_() {
    const url = String(fsoCurrentTunnelUrl_ || '').trim();
    if (!url) {
      toast('URL tunnel belum tersedia.', 'err');
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function() {
        toast('URL tunnel disalin ke clipboard.', 'ok');
      }).catch(function() {
        fallbackCopyText_(url);
      });
    } else {
      fallbackCopyText_(url);
    }
  }
  function fallbackCopyText_(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('URL tunnel disalin ke clipboard.', 'ok');
    } catch (e) {
      toast('Gagal menyalin URL: ' + text, 'err');
    }
  }
  window.copyFsoTunnelUrl_ = copyFsoTunnelUrl_;

  let fsoConnectivityCheckBusy_ = false;
  function setFsoConnectivityBtnBusy_(busy) {
    const btn = document.getElementById('btn-fso-check-conn');
    if (btn) {
      btn.disabled = Boolean(busy);
      btn.innerHTML = busy
        ? '<i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> <span>Mengecek...</span>'
        : '<i class="fas fa-stethoscope" aria-hidden="true"></i> <span>Cek Sambungan</span>';
    }
    const pipe = document.querySelector('#fso-connectivity-box .adm-pipeline');
    if (pipe) pipe.classList.toggle('is-checking', Boolean(busy));
  }

  function buildAdmPipeNode_(opts) {
    const cls = opts.state === 'ok' ? 'is-ok' : (opts.state === 'err' ? 'is-err' : (opts.state === 'warn' ? 'is-warn' : ''));
    return '<button type="button" class="adm-node ' + cls + '" data-pop-title="' + escapeHtmlAttr_(opts.popTitle) + '" data-pop-desc="' + escapeHtmlAttr_(opts.popDesc) + '" onclick="openPopoverFromElement(this, event)">' +
      '<span class="adm-node-ic"><i class="fas ' + opts.icon + '" aria-hidden="true"></i></span>' +
      '<span class="adm-node-body">' +
        '<div class="adm-node-title">' + esc(opts.title) + '</div>' +
        '<div class="adm-node-meta"><span class="adm-node-state">' + esc(opts.statusLabel) + '</span>' + (opts.sub ? '<span>&bull; ' + esc(opts.sub) + '</span>' : '') + '</div>' +
      '</span>' +
    '</button>';
  }
  function buildAdmPipeLink_(leftState, rightState) {
    const cls = (leftState === 'ok' && rightState === 'ok') ? 'is-ok' : ((leftState === 'err' || rightState === 'err') ? 'is-err' : '');
    return '<span class="adm-pipe-link ' + cls + '" aria-hidden="true"><i class="fas fa-arrow-right"></i></span>';
  }

  function renderFsoConnectivity_(cfg) {
    const box = document.getElementById('fso-connectivity-box');
    const card = document.getElementById('admin-connectivity-card');
    const pill = document.getElementById('fso-overall-pill');
    const pillText = document.getElementById('fso-overall-text');
    const urlWrap = document.getElementById('fso-url-chip-wrap');
    if (!box) return;
    setFsoConnectivityBtnBusy_(fsoConnectivityCheckBusy_);
    if (!cfg) {
      if (pill) pill.className = 'adm-status-pill is-unknown';
      if (pillText) pillText.textContent = 'Status belum dimuat';
      box.innerHTML = '<span class="subtitle">Status kesehatan sambungan belum dapat dimuat.</span>';
      return;
    }

    const prevDetails = box.querySelector('.adm-tech-details');
    const keepDetailsOpen = Boolean(prevDetails && prevDetails.open);

    const poller = cfg.localPoller || {};
    const h = poller.tunnelHealth || {};
    const last = cfg.lastConnectivityCheck || null;
    const online = Boolean(poller.online);
    const hStatus = String(h.status || 'unknown');
    const checked = Boolean(h.checkedAt) && ['ok', 'degraded', 'down', 'internet_down', 'restarting'].indexOf(hStatus) >= 0;
    const watchDisabled = hStatus === 'disabled';
    const adminFailAt = (last && last.ok === false && last.at) ? Number(last.at) : 0;
    const watchdogRecoveredAt = h.lastOkAt ? Date.parse(h.lastOkAt) : 0;
    const recentAdminFail = adminFailAt > 0 && (Date.now() - adminFailAt) < 5 * 60 * 1000 &&
      !(watchdogRecoveredAt && watchdogRecoveredAt > adminFailAt && hStatus === 'ok');
    const overallOk = online && hStatus === 'ok' && !recentAdminFail;

    let overallLabel = 'ADA GANGGUAN SAMBUNGAN';
    let overallCls = 'is-err';
    if (!online) { overallLabel = 'PC LOKAL OFFLINE'; overallCls = 'is-err'; }
    else if (overallOk) { overallLabel = 'SEMUA SAMBUNGAN NORMAL'; overallCls = 'is-ok'; }
    else if (watchDisabled) { overallLabel = 'WATCHDOG NONAKTIF'; overallCls = 'is-warn'; }
    else if (!checked) { overallLabel = 'MENUNGGU CEK WATCHDOG'; overallCls = 'is-warn'; }
    else if (hStatus === 'internet_down') { overallLabel = 'INTERNET PC TERPUTUS'; overallCls = 'is-err'; }
    else if (hStatus === 'restarting') { overallLabel = 'MEMULIHKAN TUNNEL'; overallCls = 'is-warn'; }

    if (pill) pill.className = 'adm-status-pill ' + overallCls;
    if (pillText) pillText.textContent = overallLabel;
    if (card) {
      card.classList.remove('is-ok', 'is-warn', 'is-err');
      card.classList.add(overallCls);
    }

    const hbClock = formatFsoClockSec_(poller.heartbeatAt) || '';
    const hbMs = poller.heartbeatAtMs ? Number(poller.heartbeatAtMs) : (poller.heartbeatAt ? Date.parse(poller.heartbeatAt) : 0);
    fsoHbMeta_ = { ms: isNaN(hbMs) ? 0 : hbMs, clock: hbClock, online: online };
    updateAdminHbAgeDisplay_();
    startAdminHbAgeTicker_();

    fsoCurrentTunnelUrl_ = String(poller.tunnelUrl || '').trim();
    if (urlWrap) {
      if (fsoCurrentTunnelUrl_) {
        const shortUrl = fsoCurrentTunnelUrl_.replace(/^https?:\/\//i, '');
        urlWrap.innerHTML =
          '<button type="button" class="adm-url-chip" onclick="copyFsoTunnelUrl_()" title="Klik untuk salin URL tunnel">' +
            '<i class="fas fa-link" aria-hidden="true"></i>' +
            '<span>' + esc(shortUrl) + '</span>' +
            '<i class="fas fa-copy" aria-hidden="true"></i>' +
          '</button>' +
          '<a class="adm-url-ext" href="' + esc(fsoCurrentTunnelUrl_.replace(/\/+$/, '') + '/health') + '" target="_blank" rel="noopener" title="Buka endpoint /health tunnel">' +
            '<i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>' +
          '</a>';
      } else {
        urlWrap.innerHTML = '<span class="adm-mini-pill is-warn">URL tunnel belum ada</span>';
      }
    }

    const tri = function(v) { return checked ? (v === true ? 'ok' : 'err') : 'warn'; };
    const portStr = String(poller.checkPort || '8787');
    const n1State = !online ? 'err' : (checked ? (h.pollerOk === true ? 'ok' : 'err') : 'ok');
    const n2State = !online ? 'err' : tri(h.caddyOk);
    const n3State = !online ? 'err' : (hStatus === 'internet_down' ? 'err' : tri(h.publicOk));
    const n4State = (last && last.at) ? (last.gasOk === true ? 'ok' : (recentAdminFail ? 'err' : 'warn')) : 'unknown';

    const n1Desc = 'Status PC: ' + (online ? 'ONLINE' : 'OFFLINE') +
      (hbClock ? '\nHeartbeat terakhir: ' + hbClock + ' (tiap ' + (poller.heartbeatSec || 30) + ' dtk)' : '\nBelum ada heartbeat.') +
      '\nLayanan cek live: 127.0.0.1:' + portStr + ' (' + (!online ? 'Offline' : (checked ? (h.pollerOk ? 'Sehat' : 'Gagal') : 'Belum dicek')) + ')' +
      (poller.pollerId ? '\nPoller ID: ' + poller.pollerId : '') +
      (n1State === 'err' ? '\nSaran: Pastikan PC lokal menyala dan task fso_puller berjalan.' : '');

    const n2Desc = 'Reverse proxy lokal (port 8080 -> 127.0.0.1:' + portStr + ')' +
      '\nStatus: ' + (n2State === 'ok' ? 'SEHAT' : (n2State === 'err' ? 'GAGAL / MATI' : 'BELUM DICEK')) +
      (n2State === 'err' ? '\nSaran: Jalankan C:\\gamet-tunnel\\start.bat di PC lokal.' : '');

    const cfLatency = (checked && h.publicOk && Number(h.latencyMs) > 0) ? (Number(h.latencyMs) + ' ms') : '';
    const inetTxt = (checked && hStatus !== 'starting') ? (h.internetOk !== false ? 'Terhubung' : 'Terputus') : 'Belum dicek';
    const n3Desc = 'Cloudflare Quick Tunnel publik' +
      '\nStatus tunnel: ' + (n3State === 'ok' ? 'SEHAT' : (n3State === 'err' ? 'GAGAL / TERPUTUS' : 'BELUM DICEK')) +
      (cfLatency ? '\nLatensi watchdog: ' + cfLatency : '') +
      '\nInternet PC -> Cloudflare: ' + inetTxt +
      (fsoCurrentTunnelUrl_ ? '\nURL: ' + fsoCurrentTunnelUrl_ : '\nURL belum terdeteksi.') +
      (n3State === 'err' ? '\nSaran: Cek internet PC atau jalankan ulang C:\\gamet-tunnel\\start.bat.' : '');

    const gasLatency = (last && last.gasOk === true && Number(last.gasElapsedMs) > 0) ? (Number(last.gasElapsedMs) + ' ms') : '';
    const n4Desc = (last && last.at)
      ? ('Uji jalur Server GAS -> Tunnel publik' +
        '\nStatus: ' + (last.gasOk === true ? 'TERJANGKAU' : 'GAGAL') +
        (gasLatency ? '\nLatensi GAS: ' + gasLatency : '') +
        (last.code ? '\nKode: ' + last.code : '') +
        '\nDicek: ' + (formatFsoClockSec_(last.atIso) || '-') + ' oleh ' + (last.by || '-') +
        (last.message ? '\nCatatan: ' + last.message : ''))
      : 'Belum pernah diuji dari Server GAS.\nKlik tombol "Cek Sambungan" di kanan atas untuk menguji jalur dari GAS ke PC lokal.';

    const pipeHtml =
      '<div class="adm-pipeline' + (fsoConnectivityCheckBusy_ ? ' is-checking' : '') + '">' +
        buildAdmPipeNode_({
          state: n1State,
          icon: 'fa-desktop',
          title: 'PC Poller',
          statusLabel: !online ? 'Offline' : (n1State === 'ok' ? 'Online' : 'Gagal'),
          sub: ':' + portStr,
          popTitle: 'Node 1: PC Lokal Poller',
          popDesc: n1Desc
        }) +
        buildAdmPipeLink_(n1State, n2State) +
        buildAdmPipeNode_({
          state: n2State,
          icon: 'fa-server',
          title: 'Caddy Proxy',
          statusLabel: n2State === 'ok' ? 'Sehat' : (n2State === 'err' ? 'Gagal' : 'Menunggu'),
          sub: ':8080',
          popTitle: 'Node 2: Caddy Reverse Proxy',
          popDesc: n2Desc
        }) +
        buildAdmPipeLink_(n2State, n3State) +
        buildAdmPipeNode_({
          state: n3State,
          icon: 'fa-cloud',
          title: 'Cloudflare',
          statusLabel: n3State === 'ok' ? 'Sehat' : (hStatus === 'internet_down' ? 'No Internet' : (n3State === 'err' ? 'Gagal' : 'Menunggu')),
          sub: cfLatency || 'Tunnel',
          popTitle: 'Node 3: Tunnel Publik Cloudflare',
          popDesc: n3Desc
        }) +
        buildAdmPipeLink_(n3State, n4State) +
        buildAdmPipeNode_({
          state: n4State,
          icon: 'fa-bolt',
          title: 'Server GAS',
          statusLabel: n4State === 'ok' ? 'Terjangkau' : (n4State === 'err' ? 'Gagal' : (n4State === 'warn' ? 'Pulih' : 'Belum diuji')),
          sub: gasLatency || (last && last.at ? (formatFsoClockSec_(last.atIso) || '') : 'Klik Cek'),
          popTitle: 'Node 4: Uji Server GAS -> Tunnel',
          popDesc: n4Desc
        }) +
      '</div>';

    const alerts = [];
    if (!online) alerts.push('PC lokal mati/offline: sinkronisasi ditunda dan otomatis catch-up saat PC menyala.');
    else if (!fsoCurrentTunnelUrl_) alerts.push('URL tunnel belum terdeteksi di PC lokal. Heartbeat berikutnya akan mengirim URL baru setelah cloudflared aktif.');
    if (checked && hStatus !== 'ok' && h.lastError) alerts.push('Gangguan terdeteksi: ' + h.lastError);
    if (watchDisabled) alerts.push('Watchdog tunnel dinonaktifkan lewat env GAMET_TUNNEL_HEALTH_ENABLED=0 di PC lokal.');
    if (recentAdminFail && last && last.message) alerts.push('Hasil cek admin terakhir: ' + last.message);

    const alertsHtml = alerts.length
      ? '<div class="adm-conn-alerts">' + alerts.map(function(a) {
          return '<div class="adm-alert-item"><i class="fas fa-triangle-exclamation" aria-hidden="true" style="margin-top:2px;"></i><span>' + esc(a) + '</span></div>';
        }).join('') + '</div>'
      : '';

    const techRows = [
      ['Watchdog cek terakhir', checked ? (formatFsoClockSec_(h.checkedAt) || '-') : 'Belum ada'],
      ['Interval watchdog', (Number(h.checkIntervalSec) > 0 ? Number(h.checkIntervalSec) + ' dtk' : '-')],
      ['Gagal berturut-turut', checked ? ((Number(h.consecutiveFailures) || 0) + '/2') : '-'],
      ['Pemulihan otomatis', Number(h.restartCount) > 0 ? (Number(h.restartCount) + 'x' + (h.lastRestartAt ? ' (' + (formatFsoClockSec_(h.lastRestartAt) || '-') + ')' : '')) : '0x'],
      ['Terakhir sehat', h.lastOkAt ? (formatFsoClockSec_(h.lastOkAt) || '-') : '-'],
      ['Internet PC -> Cloudflare', inetTxt]
    ];
    if (last && last.at) {
      techRows.push(['Cek GAS terakhir', (formatFsoClockSec_(last.atIso) || '-') + ' oleh ' + (last.by || '-')]);
    }
    const techHtml =
      '<details class="adm-tech-details"' + (keepDetailsOpen ? ' open' : '') + '>' +
        '<summary><i class="fas fa-chevron-right" aria-hidden="true"></i> Detail teknis &amp; watchdog <span class="subtitle" style="font-weight:400;">(arahkan kursor / ketuk kotak node di atas untuk detail per jalur)</span></summary>' +
        '<div class="adm-tech-grid">' +
          techRows.map(function(r) { return '<div><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>'; }).join('') +
        '</div>' +
      '</details>';

    box.innerHTML = pipeHtml + alertsHtml + techHtml;
  }

  function runFsoConnectivityCheck_() {
    if (fsoConnectivityCheckBusy_) return;
    fsoConnectivityCheckBusy_ = true;
    setFsoConnectivityBtnBusy_(true);
    showLoader('Mengecek sambungan PC lokal & tunnel...');
    google.script.run
      .withSuccessHandler(function(res) {
        fsoConnectivityCheckBusy_ = false;
        hideLoader();
        if (!res || res.success === false) {
          setFsoConnectivityBtnBusy_(false);
          toast((res && res.message) ? res.message : 'Gagal mengecek sambungan.', 'err');
          return;
        }
        const settings = res.settings || null;
        if (settings) {
          appCache_.adminData = appCache_.adminData || {};
          appCache_.adminData.fsoSettings = settings;
          renderFsoSettings_(settings);
        } else {
          setFsoConnectivityBtnBusy_(false);
        }
        const result = res.result || {};
        toast(result.message || (result.ok ? 'Semua sambungan normal.' : 'Terdapat gangguan sambungan.'), result.ok ? 'ok' : 'err');
      })
      .withFailureHandler(function(err) {
        fsoConnectivityCheckBusy_ = false;
        hideLoader();
        setFsoConnectivityBtnBusy_(false);
        toast('Gagal mengecek sambungan: ' + (err && err.message ? err.message : String(err)), 'err');
      })
      .checkFsoConnectivity(currentUser);
  }
  window.runFsoConnectivityCheck_ = runFsoConnectivityCheck_;

  function onFsoEnabledToggle_(checkboxEl) {
    if (!checkboxEl) return;
    const cfg = fsoLastSettings_;
    const username = String((document.getElementById('fso-cfg-username') || {}).value || (cfg && cfg.username) || '').trim();
    if (!cfg || !cfg.configured || !username) {
      const credDetails = document.getElementById('fso-cred-details');
      if (credDetails) credDetails.open = true;
      toast('Lengkapi Username & Password FSO lalu klik Simpan Kredensial.', 'err');
      return;
    }
    const wantEnabled = Boolean(checkboxEl.checked);
    checkboxEl.disabled = true;
    google.script.run
      .withSuccessHandler(function(res) {
        checkboxEl.disabled = false;
        const msg = (res && res.message) ? res.message : 'Pengaturan FSO diperbarui.';
        toast(msg, res && res.success ? 'ok' : 'err');
        if (res && res.success && res.settings) {
          renderFsoSettings_(res.settings);
        } else {
          checkboxEl.checked = !wantEnabled;
        }
      })
      .withFailureHandler(function(err) {
        checkboxEl.disabled = false;
        checkboxEl.checked = !wantEnabled;
        toast('Gagal mengubah status FSO: ' + (err && err.message ? err.message : String(err)), 'err');
      })
      .saveFsoSettings({ username: username, password: '', enabled: wantEnabled }, currentUser);
  }
  window.onFsoEnabledToggle_ = onFsoEnabledToggle_;

  function renderFsoSettings_(cfg) {
    fsoLastSettings_ = cfg || null;
    const status = document.getElementById('fso-cfg-status');
    const liveBox = document.getElementById('fso-poller-live-box');
    const progBox = document.getElementById('fso-sync-progress-box');
    const chipsBox = document.getElementById('fso-schedule-chips');
    const nextSlotEl = document.getElementById('fso-next-slot-label');
    const workPill = document.getElementById('fso-work-window-pill');
    const credChip = document.getElementById('fso-cred-user-chip');
    const credDetails = document.getElementById('fso-cred-details');
    const userEl = document.getElementById('fso-cfg-username');
    const passEl = document.getElementById('fso-cfg-password');
    const enabledEl = document.getElementById('fso-cfg-enabled');
    const manualBtn = document.getElementById('btn-fso-manual-sync');
    if (!status || !userEl || !passEl) return;
    if (!cfg) {
      status.textContent = 'Pengaturan FSO belum dapat dimuat.';
      return;
    }
    if (document.activeElement !== userEl) userEl.value = cfg.username || '';
    if (enabledEl && !enabledEl.disabled) enabledEl.checked = Boolean(cfg.enabled);
    passEl.value = '';
    passEl.placeholder = cfg.hasPassword ? 'Password tersimpan — kosongkan jika tidak diubah' : 'Masukkan password FSO';
    passEl.required = !cfg.hasPassword;
    if (credChip) {
      credChip.textContent = cfg.configured ? (cfg.username || 'Tersimpan') : 'Belum diatur';
      credChip.classList.toggle('is-warn', !cfg.configured);
    }
    if (credDetails && !cfg.configured) credDetails.open = true;

    const poller = cfg.localPoller || {};
    const cmd = poller.command || null;
    const sum = cfg.syncSummary || { synced: 0, totalActive: 0, totalWo: 0, pct: 0 };
    const totalWo = sum.totalWo != null ? sum.totalWo : (cfg.totalWo || sum.totalActive || 0);
    const pct = sum.totalActive > 0 ? Math.min(100, Math.max(0, Number(sum.pct) || 0)) : 100;
    const lastSyncClock = formatFsoClock_(poller.lastSyncAt) || formatFsoClock_(poller.heartbeatAt);

    if (progBox) {
      const ratioHtml = sum.totalActive > 0
        ? (esc(String(sum.synced || 0)) + ' / ' + esc(String(sum.totalActive)) + ' <small>WO aktif tersinkron</small>')
        : ('0 / 0 <small>Semua selesai/retur</small>');
      progBox.innerHTML =
        '<div class="adm-prog-top">' +
          '<div class="adm-prog-ratio">' + ratioHtml + '</div>' +
          '<div class="adm-prog-pct">' + esc(String(pct)) + '%</div>' +
        '</div>' +
        '<div class="adm-prog-track"><div class="adm-prog-fill" style="width:' + pct + '%;"></div></div>' +
        '<div class="adm-prog-meta">' +
          '<span>Total WO: <b>' + esc(String(totalWo)) + '</b></span>' +
          '<span>Terakhir sync: <b>' + esc(lastSyncClock || 'belum ada') + '</b>' + (poller.pending ? (' &bull; Antrian: <b>' + esc(String(poller.pending)) + '</b>') : '') + '</span>' +
        '</div>';
    }

    if (workPill) {
      const openWin = cfg.workWindowOpen !== false;
      workPill.textContent = openWin ? (cfg.workWindow || '05:00–22:00 WIB') : 'Di luar jam kerja';
      workPill.classList.toggle('is-warn', !openWin);
    }

    const slots = (poller.slots && poller.slots.length)
      ? poller.slots
      : ['05:00', '08:00', '11:00', '14:00', '17:00', '20:00'];
    const nextClockOnly = formatFsoClock_(poller.nextScheduleAt);
    const nextClockFull = formatFsoScheduleClock_(poller.nextScheduleAt);
    if (nextSlotEl) {
      nextSlotEl.textContent = nextClockFull ? ('Berikutnya: ' + nextClockFull + ' WIB') : '';
    }
    if (chipsBox) {
      chipsBox.innerHTML = slots.map(function(slot) {
        const s = String(slot || '').trim();
        const isNext = nextClockOnly && s === nextClockOnly;
        return '<div class="adm-slot-chip' + (isNext ? ' is-next' : '') + '">' +
          esc(s) +
          '<small>' + (isNext ? 'Berikutnya' : 'WIB') + '</small>' +
        '</div>';
      }).join('');
    }

    if (liveBox) {
      const notes = [];
      let noticeCls = '';
      if (cmd) {
        const p = cmd.progress || {};
        const cmdPct = p.requestsTotal ? Math.min(100, Math.round((p.requestsDone || 0) / p.requestsTotal * 100)) : 0;
        const cmdMsg = (cmd.status === 'running' || cmd.status === 'pending')
          ? (p.message || 'Menunggu PC lokal memproses...')
          : (cmd.message || cmd.status);
        if (cmd.status === 'running' || cmd.status === 'pending') noticeCls = ' is-running';
        else if (cmd.status === 'failed') noticeCls = ' is-err';
        notes.push('<div><b>Sinkronisasi Manual (' + esc(String(cmd.status || '').toUpperCase()) + '):</b> ' + esc(cmdMsg) +
          (cmd.status === 'running' && p.requestsTotal ? (' — ' + (p.requestsDone || 0) + '/' + p.requestsTotal + ' (' + cmdPct + '%)') : '') + '</div>');
      }
      if (poller.lastSyncOk === false) {
        noticeCls = noticeCls || ' is-err';
        notes.push('<div>Sync terjadwal terakhir bermasalah dan akan diulang otomatis oleh poller.</div>');
      }
      if (!poller.online) {
        noticeCls = ' is-err';
        notes.push('<div>PC lokal sedang mati/offline. Sinkronisasi otomatis catch-up begitu PC menyala kembali.</div>');
      } else if (cfg.workWindowOpen === false) {
        notes.push('<div>Di luar jam kerja (' + esc(cfg.workWindow || '05:00-22:00 WIB') + '): jadwal otomatis dijeda, namun cek live tombol Sync tetap dilayani.</div>');
      }
      liveBox.className = 'adm-live-notice' + noticeCls + (notes.length ? '' : ' hidden');
      liveBox.innerHTML = notes.join('');
    }

    renderFsoConnectivity_(cfg);

    if (manualBtn) {
      const busy = Boolean(poller.commandActive);
      manualBtn.disabled = busy;
      manualBtn.innerHTML = busy
        ? '<i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> <span>Menyinkronkan...</span>'
        : '<i class="fas fa-rotate" aria-hidden="true"></i> <span>Sinkron Manual</span>';
      if (busy) scheduleFsoManualPoll_();
      else stopFsoManualPoll_();
    }

    const syncSummaryText = formatFsoSyncSummaryText_(cfg);
    status.textContent = cfg.configured
      ? 'Kredensial aktif: ' + (cfg.username || '-') + '. ' + syncSummaryText
      : 'Kredensial FSO belum diatur. Isi Username & Password yang sama dengan FSO/.env di PC lokal.';
    if (appCache_.dashboard && appCache_.dashboard.success) appCache_.dashboard.fsoSyncInfo = cfg;
    if (dash) dash.fsoSyncInfo = cfg;
    renderDashboardFsoBanner_(cfg);
  }

  function runFsoPeriodicNowFromForm_() {
    const statusEl = document.getElementById('fso-cfg-status');
    showLoader('Mengirim perintah sinkronisasi manual ke PC lokal...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        const msg = (res && res.message) ? res.message : 'Permintaan sinkronisasi diproses.';
        if (statusEl) statusEl.textContent = msg;
        toast(msg, res && res.success ? 'ok' : 'err');
        if (res && res.queued) {
          google.script.run
            .withSuccessHandler(function(live) {
              if (live && live.success && live.settings) renderFsoSettings_(live.settings);
            })
            .getFsoSyncLiveStatus(currentUser);
          scheduleFsoManualPoll_();
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        const msg = 'Gagal mengirim perintah sinkronisasi manual: ' + (err && err.message ? err.message : String(err));
        if (statusEl) statusEl.textContent = msg;
        toast(msg, 'err');
      })
      .requestFsoManualSync(currentUser);
  }
  window.runFsoPeriodicNowFromForm_ = runFsoPeriodicNowFromForm_;

  function readFsoSettingsForm_() {
    return {
      username: String((document.getElementById('fso-cfg-username') || {}).value || '').trim(),
      password: String((document.getElementById('fso-cfg-password') || {}).value || ''),
      enabled: Boolean((document.getElementById('fso-cfg-enabled') || {}).checked)
    };
  }
  let fsoHealthRefreshTimer_ = null;
  function stopAdminFsoHealthRefresh_() {
    if (fsoHealthRefreshTimer_) {
      clearInterval(fsoHealthRefreshTimer_);
      fsoHealthRefreshTimer_ = null;
    }
  }
  function refreshAdminFsoHealth_() {
    if (!currentUser || currentUser.role !== 'Administrator') return;
    google.script.run
      .withSuccessHandler(function(res) {
        if (res && res.success && res.settings) renderFsoSettings_(res.settings);
      })
      .withFailureHandler(function() {})
      .getFsoSyncLiveStatus(currentUser);
  }
  function startAdminFsoHealthRefresh_() {
    stopAdminFsoHealthRefresh_();
    fsoHealthRefreshTimer_ = setInterval(function() {
      const tab = document.getElementById('tab-admin');
      if (!tab || tab.classList.contains('hidden') || document.hidden) return;
      if (fsoConnectivityCheckBusy_) return;
      refreshAdminFsoHealth_();
    }, 30000);
  }
  function loadAdminLists(forceRefresh) {
    startAdminFsoHealthRefresh_();
    switchAdminSubTab(adminActiveSubTab_);
    if (!forceRefresh && appCache_.adminData && !appCache_.dirty.admin && appCache_.ownerKey === getAppOwnerKey_()) {
      renderAdminListsData_(appCache_.adminData);
      refreshAdminFsoHealth_();
      return;
    }
    showLoader('Memuat data administrator...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        if (!res || res.success === false) {
          alert('Gagal memuat data admin: ' + (res && res.message ? res.message : 'Respon kosong'));
          return;
        }
        appCache_.adminData = res;
        appCache_.dirty.admin = false;
        renderAdminListsData_(res);
      })
      .withFailureHandler(function(err) {
        hideLoader();
        alert('Error menu Administrator: ' + err.message);
      })
      .getAdminData();
  }
  document.getElementById('form-add-user').addEventListener('submit', function(e) {
    e.preventDefault();
    const formEl = this;
    showLoader('Menyimpan akun...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        toast((res && res.message) || 'Akun tersimpan.', res && res.success === false ? 'err' : 'ok');
        if (!res || res.success !== false) {
          formEl.reset();
          closeAdminModal('modal-add-user');
          markAppCacheDirty_(['admin', 'petugas']);
          loadAdminLists(true);
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        toast('Gagal menyimpan akun: ' + (err && err.message ? err.message : String(err)), 'err');
      })
      .addUserAccount({
        username: document.getElementById('new-username').value,
        password: document.getElementById('new-password').value,
        nama: document.getElementById('new-nama').value,
        role: document.getElementById('new-role').value
      });
  });
  document.getElementById('form-add-master').addEventListener('submit', function(e) {
    e.preventDefault();
    const formEl = this;
    showLoader('Menambahkan master pelanggan...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        toast((res && res.message) || 'Master pelanggan tersimpan.', res && res.success ? 'ok' : 'err');
        if (res && res.success) {
          formEl.reset();
          closeAdminModal('modal-add-master');
          markAppCacheDirty_(['admin', 'wo', 'dashboard']);
          loadAdminLists(true);
          refreshUnifiedAfterMutation_(true);
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        toast('Gagal menambahkan master pelanggan: ' + (err && err.message ? err.message : String(err)), 'err');
      })
      .addMasterPelanggan({
        idpel: document.getElementById('m-idpel').value,
        nama: document.getElementById('m-nama').value,
        nomorMeter: document.getElementById('m-nomormeter').value,
        tarif: document.getElementById('m-tarif').value,
        daya: document.getElementById('m-daya').value,
        alamat: document.getElementById('m-alamat').value
      });
  });
  document.getElementById('form-fso-config').addEventListener('submit', function(e) {
    e.preventDefault();
    const settings = readFsoSettingsForm_();
    const statusEl = document.getElementById('fso-cfg-status');
    showLoader('Menyimpan pengaturan FSO...');
    google.script.run
      .withSuccessHandler(function(res) {
        hideLoader();
        const msg = (res && res.message) ? res.message : 'Tidak ada respon dari server.';
        toast(msg, res && res.success ? 'ok' : 'err');
        if (res && res.success) {
          renderFsoSettings_(res.settings || null);
          const passEl = document.getElementById('fso-cfg-password');
          if (passEl) passEl.value = '';
          if (statusEl) statusEl.textContent = msg;
          const credDetails = document.getElementById('fso-cred-details');
          if (credDetails) credDetails.open = false;
        }
      })
      .withFailureHandler(function(err) {
        hideLoader();
        toast('Gagal menyimpan pengaturan FSO: ' + (err && err.message ? err.message : String(err)), 'err');
      })
      .saveFsoSettings(settings, currentUser);
  });
  // ================= REDESIGN LAYER =================
  function toast(msg, type) {
    let w = document.getElementById('toast-wrap');
    if (!w) {
      w = document.createElement('div');
      w.id = 'toast-wrap';
      w.setAttribute('role', 'status');
      w.setAttribute('aria-live', 'polite');
      w.setAttribute('aria-atomic', 'true');
      document.body.appendChild(w);
    }
    const t = document.createElement('div');
    t.className = 'toast ' + (type || 'ok');
    t.innerHTML = '<i class="fas ' + (type === 'err' ? 'fa-circle-exclamation' : 'fa-circle-check') + '"></i><span>' + esc(msg) + '</span>';
    w.appendChild(t);
    setTimeout(function() { t.classList.add('out'); setTimeout(function() { t.remove(); }, 300); }, 4500);
  }
  window.alert = function(m) {
    const s = String(m || '');
    toast(s, /gagal|error|ditolak|tidak (dapat|ditemukan|sesuai)|belum dapat|salah|kosong|minimal/i.test(s) ? 'err' : 'ok');
  };
  function openLightbox(u, caption) {
    let lb = document.getElementById('lightbox');
    if (!lb) {
      lb = document.createElement('div');
      lb.id = 'lightbox';
      lb.setAttribute('role', 'dialog');
      lb.setAttribute('aria-modal', 'true');
      lb.setAttribute('aria-label', 'Pratinjau foto');
      lb.innerHTML =
        '<div class="lb-toolbar">' +
          '<button type="button" data-lb="out" title="Perkecil" aria-label="Perkecil foto"><i class="fas fa-minus" aria-hidden="true"></i></button>' +
          '<span class="lb-zoom-label" aria-live="polite">1.0x</span>' +
          '<button type="button" data-lb="in" title="Perbesar" aria-label="Perbesar foto"><i class="fas fa-plus" aria-hidden="true"></i></button>' +
          '<button type="button" data-lb="reset" title="Reset" aria-label="Reset ukuran foto"><i class="fas fa-compress" aria-hidden="true"></i></button>' +
          '<button type="button" data-lb="close" title="Tutup" aria-label="Tutup pratinjau foto"><i class="fas fa-times" aria-hidden="true"></i></button>' +
        '</div>' +
        '<div class="lb-stage"><img alt="Foto"></div>' +
        '<div class="lb-caption"></div>';
      document.body.appendChild(lb);

      const stage = lb.querySelector('.lb-stage');
      const imgEl = stage.querySelector('img');
      const zoomLbl = lb.querySelector('.lb-zoom-label');
      lb._scale = 1;
      lb._origin = { x: 50, y: 50 };

      const applyLb = function(clientX, clientY) {
        if (typeof clientX === 'number' && typeof clientY === 'number') {
          const r = stage.getBoundingClientRect();
          if (r.width && r.height) {
            lb._origin.x = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
            lb._origin.y = Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100));
          }
        }
        imgEl.style.transformOrigin = lb._origin.x.toFixed(2) + '% ' + lb._origin.y.toFixed(2) + '%';
        imgEl.style.transform = 'scale(' + lb._scale.toFixed(2) + ')';
        zoomLbl.textContent = lb._scale.toFixed(1) + 'x';
        lb.classList.toggle('is-zoomed', lb._scale > 1.05);
      };
      lb._reset = function() {
        lb._scale = 1;
        lb._origin = { x: 50, y: 50 };
        applyLb();
      };

      stage.addEventListener('mousemove', function(e) {
        if (lb._scale > 1.05) applyLb(e.clientX, e.clientY);
      });
      stage.addEventListener('wheel', function(e) {
        e.preventDefault();
        lb._scale = Math.max(1, Math.min(5, lb._scale + (e.deltaY < 0 ? 0.4 : -0.4)));
        applyLb(e.clientX, e.clientY);
      }, { passive: false });
      imgEl.addEventListener('click', function(e) {
        e.stopPropagation();
        lb._scale = lb._scale > 1.05 ? 1 : 2.5;
        applyLb(e.clientX, e.clientY);
      });
      stage.addEventListener('click', function(e) {
        if (e.target === stage) lb.classList.remove('show');
      });
      lb.querySelector('.lb-toolbar').addEventListener('click', function(e) {
        e.stopPropagation();
        const btn = e.target.closest ? e.target.closest('button[data-lb]') : null;
        if (!btn) return;
        const act = btn.getAttribute('data-lb');
        if (act === 'close') lb.classList.remove('show');
        else if (act === 'reset') lb._reset();
        else if (act === 'in') { lb._scale = Math.min(5, lb._scale + 0.5); applyLb(); }
        else if (act === 'out') { lb._scale = Math.max(1, lb._scale - 0.5); applyLb(); }
      });
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && lb.classList.contains('show')) lb.classList.remove('show');
      });
    }
    lb._reset();
    lb.querySelector('.lb-stage img').src = u;
    const capEl = lb.querySelector('.lb-caption');
    if (capEl) {
      capEl.textContent = (caption ? caption + ' • ' : '') + 'Klik foto / scroll untuk zoom mengikuti kursor';
    }
    lb.classList.add('show');
  }
  // Tema terang / gelap
  function setTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('gp-theme', t); } catch (e) {}
    if (window.Chart) { Chart.defaults.color = t === 'dark' ? '#94a3b8' : '#64748b'; Chart.defaults.borderColor = t === 'dark' ? '#1f2b47' : '#e2e8f0'; }
    document.querySelectorAll('.theme-ic').forEach(function(i) { i.className = 'fas theme-ic ' + (t === 'dark' ? 'fa-sun' : 'fa-moon'); });
    if (dash) renderDashboard();
  }
  function toggleTheme() { setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); }
  (function() {
    let t = 'light';
    try { t = localStorage.getItem('gp-theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch (e) {}
    const foot = document.querySelector('.sidebar-footer');
    if (foot) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-outline btn-sm btn-block';
      b.innerHTML = '<i class="fas fa-moon theme-ic"></i> <span class="nav-label">Mode Gelap</span>';
      b.onclick = toggleTheme; foot.insertBefore(b, foot.lastElementChild);
    }
    setTheme(t);
  })();
  // Skeleton saat memuat
  (function() {
    const sl = showLoader, hl = hideLoader;
    showLoader = function(t) { document.body.classList.add('is-loading'); sl(t); };
    hideLoader = function() { document.body.classList.remove('is-loading'); hl(); };
  })();
  // Tabel -> kartu di HP
  function cardify(tbl) {
    const ths = Array.prototype.filter.call(tbl.querySelectorAll('thead th'), function(t) { return !t.classList.contains('hidden'); })
      .map(function(t) { return t.innerText.trim(); });
    tbl.classList.add('cardify');
    tbl.querySelectorAll('tbody tr').forEach(function(tr) {
      Array.prototype.forEach.call(tr.children, function(td, i) {
        if (!td.hasAttribute('colspan')) td.setAttribute('data-label', ths[i] || '');
      });
    });
  }
  document.querySelectorAll('.table-responsive table').forEach(function(tbl) {
    const tb = tbl.querySelector('tbody');
    if (!tb) return;
    new MutationObserver(function() { cardify(tbl); }).observe(tb, { childList: true });
    cardify(tbl);
  });
  // Ekspor tabel yang sedang tampil -> CSV (dibuka di Excel)
  function exportTableCsv(tbodyId, name) {
    const tb = document.getElementById(tbodyId);
    const tbl = tb.closest('table');
    const heads = Array.prototype.filter.call(tbl.querySelectorAll('thead th'), function(t) { return !t.classList.contains('hidden'); })
      .map(function(t) { return t.innerText.trim(); });
    const keep = heads.map(function(h, i) { return (h && h !== 'AKSI') ? i : -1; }).filter(function(i) { return i >= 0; });
    const rows = Array.prototype.filter.call(tb.querySelectorAll('tr'), function(tr) { return !tr.querySelector('td[colspan]'); })
      .map(function(tr) {
        return keep.map(function(i) {
          const td = tr.children[i]; if (!td) return '""';
          const im = td.querySelector('img'), a = td.querySelector('a');
          const v = im ? im.getAttribute('src') : (a && a.href ? a.href : td.innerText);
          return '"' + String(v).replace(/"/g, '""').replace(/\s+/g, ' ').trim() + '"';
        }).join(',');
      });
    if (!rows.length) { alert('Tidak ada data untuk diekspor.'); return; }
    const csv = '\uFEFF' + [keep.map(function(i) { return '"' + heads[i] + '"'; }).join(',')].concat(rows).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    a.download = name + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click(); URL.revokeObjectURL(a.href);
  }
  // Papan WO + "Tugas Saya" (petugas)
  let woView = 'TABLE';
  function fotoPill(w) {
    const fc = w.fotoCount || 0;
    return '<span class="status-pill ' + (fc === 3 ? 'status-done' : '') + '"><i class="fas fa-camera"></i> ' + fc + '/3</span>';
  }
  function syncWoBtn(w) {
    const ag = String((w && w.nomorAgenda) || '').trim();
    const verified = ag && ag !== '-' ? getFreshVerifiedFso_(w.idpel, ag) : null;
    const isOk = verified ? Boolean(verified.selesai) : Boolean(w && w.fsoSelesai);
    const label = isOk ? 'FSO Terverifikasi (Sync Ulang)' : 'Sync Status FSO';
    const curStatus = String((w && w.fsoStatus) || 'Belum ada di FSO');
    const popDesc = 'Status saat ini: ' + curStatus + '\nKlik untuk cek langsung via tunnel PC lokal.';
    const encoded = encodeURIComponent(JSON.stringify(w)).replace(/'/g, '%27');
    return '<button type="button" class="wo-icon-action is-sync' + (isOk ? ' is-verified' : '') + '" aria-label="' + escapeHtmlAttr_(label) + '" data-pop-title="' + escapeHtmlAttr_(label) + '" data-pop-desc="' + escapeHtmlAttr_(popDesc) + '" onclick="syncFsoForWoRow(\'' + encoded + '\', this)"><i class="fas ' + (isOk ? 'fa-check' : 'fa-rotate') + '"></i></button>';
  }
  function syncFsoForWoRow(encodedWo, btnEl) {
    let w = null;
    try { w = JSON.parse(decodeURIComponent(encodedWo)); } catch (e) {}
    if (!w) return;
    const agenda = String(w.nomorAgenda == null ? '' : w.nomorAgenda).trim();
    if (!agenda || agenda === '-') {
      alert('Nomor Agenda WO ini kosong. Tidak dapat memverifikasi status FSO.');
      return;
    }
    closeStatusPopover();
    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>' + (btnEl.classList.contains('wo-mcard-btn') ? ' Sync...' : '');
    }
    // Selalu cek langsung live via tunnel saat tombol ditekan (tanpa prefetch lama)
    delete fsoPrefetchByAgenda_[agenda.toUpperCase()];
    const pending = checkFsoAgendaLive_(agenda);
    pending.then(function(res) {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = origHtml;
      }
      if (!res || !res.success) {
        alert((res && res.message) || 'Gagal sinkronisasi FSO: Tidak ada respon server.');
        return;
      }
      const statusText = String(res.status || '-');
      const storedSuffix = res.fromLive ? ' (live via tunnel PC lokal)' : fsoStoredSuffix_(res);
      verifiedFsoByAgenda_[agenda.toUpperCase()] = {
        idpel: String(w.idpel || ''),
        agenda: agenda,
        selesai: Boolean(res.selesai),
        status: statusText,
        keterangan: res.keterangan || '',
        at: Date.now()
      };
      applyFsoSyncToLocalRows_(agenda, w.idpel, res);
      if (res.selesai) {
        toast('Status FSO sudah selesai (' + statusText + ')' + storedSuffix + '. Silakan lanjut upload foto.', 'ok');
        if (res.liveError) toast('Cek live gagal, memakai status tersimpan.', 'warn');
      } else {
        alert('Selesaikan dulu FSOnya.\nStatus FSO Nomor Agenda ' + agenda + ' saat ini: ' + statusText + storedSuffix + '.');
      }
    });
  }
  window.syncFsoForWoRow = syncFsoForWoRow;
  function uploadBtn(w, small) {
    const fc = Number((w && w.fotoCount) || 0);
    const full = fc === 3;
    const label = full ? 'Ubah Foto Dokumentasi' : 'Upload Foto Dokumentasi';
    const icon = full ? 'fa-camera-rotate' : 'fa-camera';
    const popDesc = 'Progres foto saat ini: ' + fc + '/3\nKlik untuk membuka form upload/ubah foto.';
    return '<button type="button" class="wo-icon-action ' + (full ? 'is-complete' : 'is-upload') + '" aria-label="' + escapeHtmlAttr_(label) + '" data-pop-title="' + escapeHtmlAttr_(label) + '" data-pop-desc="' + escapeHtmlAttr_(popDesc) + '" onclick="openFormModalFromWo(\'' + encodeURIComponent(JSON.stringify(w)).replace(/'/g, '%27') + '\')"><i class="fas ' + icon + '"></i></button>';
  }
  function kCard(w) {
    return '<div class="kcard"><div class="kt"><b>' + esc(w.nama) + '</b>' + renderFsoIcon(w) + '</div>' +
      '<small>' + esc(w.nomorAgenda) + ' &bull; ' + esc(w.idpel) + '</small><p>' + esc(w.alamat) + gpsLine(w) + '</p>' +
      '<div class="kf">' + fotoPill(w) + '<span>' + syncWoBtn(w) + ' ' + uploadBtn(w) + '</span></div></div>';
  }
    function setWoView(v) {
    woView = v;
    document.querySelectorAll('#wo-view-seg button').forEach(function(b) { b.classList.toggle('on', b.dataset.v === v); });
    document.getElementById('wo-table-card').classList.toggle('hidden', v === 'BOARD');
    document.getElementById('wo-board').classList.toggle('hidden', v !== 'BOARD');
    if (v === 'BOARD') renderWoBoard();
  }
  function renderWoBoard() {
    const kw = (document.getElementById('wo-search-input').value || '').toLowerCase();
    const cols = { belum: [], sedang: [], fsoNoFoto: [], sudah: [] };
    periodFiltered_(woRows).forEach(function(w) {
      if (kw && (w.idpel + ' ' + w.nama + ' ' + w.nomorAgenda + ' ' + (w.nomorMeter || '') + ' ' + (w.nomorMeterBaru || '') + ' ' + w.petugas + ' ' + w.alamat + ' ' + w.kdGardu + ' ' + w.noJtr).toLowerCase().indexOf(kw) === -1) return;
      const stg = w.woStage === 'SUDAH' ? 'sudah' : (w.woStage === 'SEDANG' ? 'sedang' : (w.woStage === 'FSO_NO_FOTO' ? 'fsoNoFoto' : 'belum'));
      cols[stg].push(w);
    });
    const isPetugas = Boolean(currentUser && currentUser.role === 'Petugas');
    const def = [
      ['belum', 'Belum Foto & Belum FSO', 'fa-image', '#dc2626'],
      ['sedang', 'Sudah Foto, Belum FSO', 'fa-camera', '#d97706'],
      ['fsoNoFoto', 'Sudah FSO, Belum Foto', 'fa-file-circle-check', '#2563eb']
    ];
    if (!isPetugas) def.push(['sudah', 'Sudah Foto & Sudah FSO', 'fa-circle-check', '#16a34a']);
    document.getElementById('wo-board').innerHTML = def.map(function(d) {
      const list = cols[d[0]];
      return '<div class="kcol" style="--c:' + d[3] + '"><div class="khead"><span><i class="fas ' + d[2] + '"></i> ' + d[1] + '</span><b>' + list.length + '</b></div>' +
        (list.slice(0, 60).map(kCard).join('') || '<p class="subtitle kempty">Kosong</p>') + '</div>';
    }).join('');
  }
  function renderMyTasks() {
    if (!currentUser) return;
    const isP = currentUser.role === 'Petugas';
    const box = document.getElementById('my-tasks'), rank = document.getElementById('card-ranking');
    if (box) box.classList.toggle('hidden', !isP);
    if (rank) { rank.classList.toggle('hidden', isP); rank.parentElement.classList.toggle('solo', isP); }
    if (!isP || !box) return;
    const list = woRows.filter(function(w) { return (w.fotoCount || 0) < 3; })
      .sort(function(a, b) { return (a.fotoCount || 0) - (b.fotoCount || 0); }).slice(0, 6);
    box.querySelector('.mt-list').innerHTML = list.length
      ? '<div class="kanban">' + list.map(kCard).join('') + '</div>'
      : '<p class="subtitle">Semua dokumentasi foto sudah lengkap. Kerja bagus!</p>';
  }
  (function() {
    const rat = renderActiveWoTable, rd = renderDashboard;
    renderActiveWoTable = function() { rat(); if (woView === 'BOARD') renderWoBoard(); renderMyTasks(); };
    renderDashboard = function() { rd(); renderMyTasks(); };
  })();
  // Setelah refresh, tampilkan kembali form login. Username dipulihkan,
  // password tidak disimpan oleh aplikasi; browser password manager dapat mengisinya.
  (function restoreLoginInputs_() {
    try {
      const savedUsername = sessionStorage.getItem('gp-login-username') || '';
      const usernameInput = document.getElementById('login-username');
      if (usernameInput) {
        if (savedUsername) usernameInput.value = savedUsername;
        usernameInput.addEventListener('input', function() {
          try { sessionStorage.setItem('gp-login-username', usernameInput.value.trim()); } catch(e) {}
        });
      }
      sessionStorage.removeItem('gp-session-token');
      sessionStorage.removeItem('gp-last-tab');
    } catch(e) {}
    document.getElementById('login-view').classList.remove('hidden');
    document.getElementById('app-view').classList.add('hidden');
  })();
  // ===== FIX V17: sinkronkan tinggi viewport aktual iframe GAS mobile (lebar 100% penuh) =====
  (function () {
    const mq = window.matchMedia ? window.matchMedia('(max-width: 768px)') : null;
    function gpFitAppHeight_() {
      document.documentElement.style.removeProperty('--gp-app-w');
      if (mq && !mq.matches) {
        document.documentElement.style.removeProperty('--gp-app-h');
        return;
      }
      const vv = window.visualViewport;
      const ih = Math.round((vv && vv.height) || window.innerHeight || document.documentElement.clientHeight || 0);
      if (ih > 0) {
        document.documentElement.style.setProperty('--gp-app-h', ih + 'px');
      }
      try { if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0); } catch (e) {}
    }
    gpFitAppHeight_();
    window.addEventListener('resize', gpFitAppHeight_);
    window.addEventListener('orientationchange', function () { setTimeout(gpFitAppHeight_, 150); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) gpFitAppHeight_(); });
    document.addEventListener('focusout', function () { setTimeout(gpFitAppHeight_, 120); });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', gpFitAppHeight_);
      window.visualViewport.addEventListener('scroll', gpFitAppHeight_);
    }
  })();
