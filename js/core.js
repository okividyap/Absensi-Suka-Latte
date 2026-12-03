/**
 * ============================================================================
 * SUKA LATTE ATTENDANCE SYSTEM (Versi 1.1 — FINAL PRODUCTION)
 * File: js/core.js
 * Deskripsi: Inti koneksi Supabase, Google OAuth, Penguncian Role/Deep-Access,
 *            Sinkronisasi Waktu Resmi Server WITA, & Signed URL Private Bucket.
 *            TANPA MODE DEMO / TANPA AKUN DUMMY.
 * ============================================================================
 */

(function () {
  "use strict";

  const CONN_STORAGE_KEY = "suka_latte_cloud_conn_prod_v1";
  const MONTH_NAMES_EN = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const DEFAULT_SETTINGS = {
    operational_timezone: "Asia/Makassar",
    require_selfie_photo: true,
    require_gps_validation: true,
    strict_geofence_enforcement: true,
    clock_skew_warning_threshold_seconds: 120,
    allow_member_request_corrections: false,
    allow_member_request_leaves: true,
    brand_display_name: "SUKA LATTE ATTENDANCE SYSTEM",
    brand_subtitle: "Café & Catering",
    brand_tagline: "Your home cooking taste",
    welcome_message:
      "Selamat bertugas di Suka Latte. Pastikan foto selfie diambil langsung menggunakan kamera perangkat di area outlet.",
    theme_preset: "classic_latte",
    photo_retention_policy_months: 0,
    session_timeout_minutes: 120,
  };

  const DEFAULT_SOP_TEMPLATES = {
    cafe: {
      opening: [
        "Nyalakan mesin espresso & water boiler (pastikan tekanan 9 bar & suhu stabil)",
        "Nyalakan grinder & kalibrasi dial-in espresso (cek yield 18g/36g & brew time 25-30s)",
        "Cek stok bahan baku bar (Susu segar, house blend beans, sirup, es batu & cup)",
        "Nyalakan AC, pencahayaan kafe & sound system / playlist resmi",
        "Bersihkan seluruh meja bar, rapikan area seating & hitung kas modal laci kasir",
      ],
      closing: [
        "Backflush group head mesin espresso dengan blind basket & chemical espresso",
        "Bersihkan steam wand (lap basah & rendam air panas), drip tray & kosongkan hopper grinder",
        "Buang ampas kopi, cuci knock box & bersihkan sink tempat cuci bar",
        "Matikan mesin espresso, grinder, AC, sound system & seluruh lampu outlet",
        "Rekap omset transaksi kasir harian & pastikan pintu/jendela terkunci rapat",
      ],
    },
    kitchen: {
      opening: [
        "Nyalakan exhaust hood & periksa sirkulasi ventilasi udara dapur",
        "Periksa suhu chiller (0-4°C) & freezer (-18°C), pastikan semua bahan segar aman",
        "Siapkan mise en place (potongan sayur, porsi daging, bumbu dasar & saus)",
        "Nyalakan kompor, deep fryer, rice cooker, dan cek instalasi api & gas LPG",
        "Sanitasi talenan, pisau, dan seluruh workstation dapur dengan cairan food-grade",
      ],
      closing: [
        "Matikan seluruh kompor gas, regulator api, deep fryer, dan oven",
        "Simpan dan tutup rapat semua bahan makanan di chiller/freezer dengan label tanggal",
        "Kuras dan saring minyak goreng / bersihkan grease trap dapur",
        "Cuci, sterilkan, dan tiriskan seluruh peralatan masak, wajan, panci & pisau dapur",
        "Sapu, pel lantai dapur dengan desinfektan degreaser & buang sampah organik ke luar",
      ],
    },
  };

  // ==========================================================================
  // 1. UTILITAS KEAMANAN (ANTI-XSS), JARAK GPS, & WAKTU SERVER WITA
  // ==========================================================================
  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
    if (
      typeof lat1 !== "number" ||
      typeof lon1 !== "number" ||
      typeof lat2 !== "number" ||
      typeof lon2 !== "number"
    ) {
      return null;
    }
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
  }

  function getTimePartsInTimezone(isoOrDate, timezone) {
    const tz = timezone || "Asia/Makassar";
    const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(d);
    const map = {};
    parts.forEach((p) => (map[p.type] = p.value));

    const year = parseInt(map.year || "2026", 10);
    const month = parseInt(map.month || "1", 10);
    const day = parseInt(map.day || "1", 10);
    const hour = parseInt(map.hour === "24" ? "00" : map.hour || "0", 10);
    const minute = parseInt(map.minute || "0", 10);
    const second = parseInt(map.second || "0", 10);

    const mm = String(month).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    const hh = String(hour).padStart(2, "0");
    const min = String(minute).padStart(2, "0");
    const ss = String(second).padStart(2, "0");

    const monthEn = MONTH_NAMES_EN[month - 1] || "January";
    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      dateString: `${year}-${mm}-${dd}`,
      timeString: `${hh}:${min}:${ss}`,
      hmString: `${hh}:${min}`,
      archivePeriodKey: `${year}-${mm}`,
      archiveFolderLabel: `${year}/${mm}-${monthEn}`,
    };
  }

  function formatOperationalDateTime(isoString, timezone, includeDate = true) {
    if (!isoString) return "-";
    try {
      const tz = timezone || "Asia/Makassar";
      const tzShort =
        tz === "Asia/Makassar"
          ? "WITA"
          : tz === "Asia/Jakarta"
          ? "WIB"
          : tz === "Asia/Jayapura"
          ? "WIT"
          : tz;
      const parts = getTimePartsInTimezone(isoString, tz);
      if (!includeDate) return `${parts.timeString} ${tzShort}`;
      return `${parts.dateString} ${parts.timeString} ${tzShort}`;
    } catch {
      return String(isoString);
    }
  }

  function formatDurationMinutes(mins) {
    if (!mins || mins <= 0) return "0 menit";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} menit`;
    if (m === 0) return `${h} jam`;
    return `${h} jam ${m} mnt`;
  }

  function getStatusBadgeHtml(status, lateMinutes) {
    const mins = Number(lateMinutes || 0);
    const map = {
      hadir: { label: "Hadir Tepat Waktu", cls: "badge-success" },
      selesai: { label: "Selesai (Lengkap)", cls: "badge-success" },
      sudah_check_in_belum_check_out: {
        label: "Sedang Bertugas (Belum Check Out)",
        cls: "badge-warning",
      },
      terlambat: {
        label: mins > 0 ? `Terlambat ${Math.round(mins)} menit` : "Terlambat",
        cls: "badge-late",
      },
      pulang_cepat: { label: "Pulang Cepat", cls: "badge-warning" },
      tidak_hadir: { label: "Tidak Hadir", cls: "badge-danger" },
      izin: { label: "Izin", cls: "badge-warning" },
      sakit: { label: "Sakit", cls: "badge-warning" },
      cuti: { label: "Cuti", cls: "badge-success" },
      belum_check_in: { label: "Belum Check In", cls: "badge-member" },
    };
    const item = map[status] || map.belum_check_in;
    return `<span class="badge ${item.cls}">${escapeHtml(item.label)}</span>`;
  }

  function dataUrlToBlob(dataUrl) {
    const arr = dataUrl.split(",");
    const mimeMatch = arr[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  }

  // ==========================================================================
  // 2. KONEKSI CLOUD SUPABASE & STATE PRODUKSI
  // ==========================================================================
  const state = {
    supabase: null,
    supabaseUrl: "",
    supabaseAnonKey: "",
    storageBucket: "attendance-photos-private",
    isConfigured: false,
    schemaMissing: false,
    loading: true,
    initError: null,

    bootstrapCompleted: false,
    session: null,
    currentUser: null,
    googleIdentity: null,

    settings: { ...DEFAULT_SETTINGS },
    outlets: [],
    shifts: [],
    profiles: [],
    preapprovedEmails: [],
    attendance: [],
    corrections: [],
    holidaysAndLeaves: [],
    workSchedules: [],
    shiftSwaps: [],
    shiftChecklists: [],
    shiftLogbooks: [],
    announcements: [],
    sopTemplates: null,
    auditLogs: [],

    signedUrls: {}, // path -> { url, exp }
    serverClockOffsetMs: 0,
    manualShiftOverrideId: null, // Diisi hanya jika karyawan mengetuk pilihan shift manual di sesi ini

    dutyTracker: {
      active: false,
      watchId: null,
      currentGps: null, // { lat, lng, accuracy, timestamp, distance, inside, outletName }
      lastAlertAt: {
        outOfBounds: 0,
        overtime: 0,
      },
      status: "idle", // "idle" | "inside" | "outside"
      notificationPermission:
        typeof window !== "undefined" && "Notification" in window
          ? Notification.permission
          : "unsupported",
    },
  };

  let uiNotifyCallback = null;
  let _authStateSubscription = null;
  let _googleLoginInFlight = false;
  const _inMemoryAuthLocks = new Map();

  function createSafeAuthStorage() {
    const mem = new Map();
    return {
      getItem(k) {
        try {
          const v = window.localStorage.getItem(k);
          if (v !== null) return v;
        } catch {}
        return mem.has(k) ? mem.get(k) : null;
      },
      setItem(k, v) {
        mem.set(k, String(v));
        try {
          window.localStorage.setItem(k, String(v));
        } catch {}
      },
      removeItem(k) {
        mem.delete(k);
        try {
          window.localStorage.removeItem(k);
        } catch {}
      },
    };
  }

  async function safeAuthLock(name, acquireTimeout, fn) {
    const prev = _inMemoryAuthLocks.get(name) || Promise.resolve();
    let release;
    const current = new Promise((res) => {
      release = res;
    });
    const chained = prev.then(() => current);
    _inMemoryAuthLocks.set(name, chained);
    try {
      await prev;
      return await fn();
    } finally {
      release();
      if (_inMemoryAuthLocks.get(name) === chained) {
        _inMemoryAuthLocks.delete(name);
      }
    }
  }

  function isAuthSessionError(err) {
    if (!err) return false;
    const status = Number(err.status || err.code || 0);
    const msg = String(err.message || err.error_description || err.details || err).toLowerCase();
    return (
      status === 401 ||
      msg.includes("jwt") ||
      msg.includes("unauthenticated") ||
      msg.includes("invalid refresh token") ||
      msg.includes("refresh token not found") ||
      msg.includes("auth session missing") ||
      msg.includes("session_not_found") ||
      msg.includes("bad_jwt") ||
      msg.includes("invalid_grant") ||
      msg.includes("token is expired")
    );
  }

  function purgeLocalSupabaseAuthKeys() {
    try {
      const keysToRemove = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith("sb-") || k.includes("supabase.auth"))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {}
    try {
      const sKeys = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && (k.startsWith("sb-") || k.includes("supabase.auth"))) {
          sKeys.push(k);
        }
      }
      sKeys.forEach((k) => window.sessionStorage.removeItem(k));
    } catch {}
  }

  async function clearBrokenLocalSession(noticeMessage) {
    try {
      if (state.supabase) {
        await state.supabase.auth.signOut({ scope: "local" });
      }
    } catch {}
    purgeLocalSupabaseAuthKeys();
    state.session = null;
    state.currentUser = null;
    state.googleIdentity = null;
    state.profiles = [];
    state.attendance = [];
    state.auditLogs = [];
    if (noticeMessage) {
      state.initError = noticeMessage;
    }
  }

  function loadStoredCredentials() {
    const fileCfg = window.SUKA_LATTE_CONFIG || {};
    let saved = {};
    try {
      const raw = localStorage.getItem(CONN_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw) || {};
    } catch {
      saved = {};
    }

    const url = (fileCfg.SUPABASE_URL || saved.supabaseUrl || "").trim();
    const key = (fileCfg.SUPABASE_ANON_KEY || saved.supabaseAnonKey || "").trim();
    const bucket = (
      fileCfg.PRIVATE_STORAGE_BUCKET ||
      saved.storageBucket ||
      "attendance-photos-private"
    ).trim();

    state.supabaseUrl = url;
    state.supabaseAnonKey = key;
    state.storageBucket = bucket;
    state.isConfigured = Boolean(
      url && key && url.startsWith("https://") && !url.includes("your-project")
    );

    if (state.isConfigured && window.supabase && window.supabase.createClient) {
      if (_authStateSubscription && typeof _authStateSubscription.unsubscribe === "function") {
        try {
          _authStateSubscription.unsubscribe();
        } catch {}
        _authStateSubscription = null;
      }
      state.supabase = window.supabase.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storage: createSafeAuthStorage(),
          lock: safeAuthLock,
        },
      });
    } else {
      state.supabase = null;
    }
  }

  function saveCloudCredentials(url, anonKey) {
    const cleanUrl = String(url || "").trim().replace(/\/+$/, "");
    const cleanKey = String(anonKey || "").trim();
    if (!cleanUrl.startsWith("https://") || !cleanUrl.includes(".supabase.co")) {
      return {
        ok: false,
        message:
          "Format Supabase Project URL tidak valid. Gunakan format https://<project-id>.supabase.co",
      };
    }
    if (cleanKey.length < 30) {
      return {
        ok: false,
        message: "Supabase Anon Public Key tidak valid.",
      };
    }
    localStorage.setItem(
      CONN_STORAGE_KEY,
      JSON.stringify({
        supabaseUrl: cleanUrl,
        supabaseAnonKey: cleanKey,
        storageBucket: state.storageBucket,
      })
    );
    loadStoredCredentials();
    return {
      ok: true,
      message: "Kredensial server Supabase berhasil disimpan.",
    };
  }

  function clearCloudCredentials() {
    localStorage.removeItem(CONN_STORAGE_KEY);
    state.supabase = null;
    state.isConfigured = false;
    state.supabaseUrl = "";
    state.supabaseAnonKey = "";
  }

  function downloadConfigJsFile() {
    const content = `/**
 * SUKA LATTE ATTENDANCE SYSTEM (Versi 1.1 — FINAL PRODUCTION)
 * File konfigurasi otomatis untuk deployment Vercel / Hosting Publik.
 */
window.SUKA_LATTE_CONFIG = {
  SUPABASE_URL: "${state.supabaseUrl}",
  SUPABASE_ANON_KEY: "${state.supabaseAnonKey}",
  PRIVATE_STORAGE_BUCKET: "${state.storageBucket}",
  DEFAULT_OPERATIONAL_TIMEZONE: "${state.settings.operational_timezone || "Asia/Makassar"}"
};
`;
    const blob = new Blob([content], { type: "application/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "config.js";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function getServerNow() {
    return new Date(Date.now() + (state.serverClockOffsetMs || 0));
  }

  // ==========================================================================
  // 3. PENJAGA HAK AKSES & DEEP-ACCESS PROTECTION (ANGGOTA DILARANG AKSES DALAM)
  // ==========================================================================
  function isApprovedUser() {
    const u = state.currentUser;
    return Boolean(u && u.status === "active" && u.first_login_approved === true);
  }

  function isSuperAdmin() {
    return Boolean(isApprovedUser() && state.currentUser.role === "super_admin");
  }

  function isAdmin() {
    return Boolean(isApprovedUser() && state.currentUser.role === "admin");
  }

  function isManager() {
    return Boolean(
      isApprovedUser() &&
        (state.currentUser.role === "super_admin" ||
          state.currentUser.role === "admin")
    );
  }

  function isMemberOnly() {
    return Boolean(isApprovedUser() && state.currentUser.role === "member");
  }

  async function logSecurityEvent(action, targetType, targetId, detail) {
    if (!state.supabase || !state.session) return;
    try {
      await state.supabase.from("audit_logs").insert({
        actor_user_id: state.session.user.id,
        actor_name: state.currentUser
          ? state.currentUser.full_name
          : state.googleIdentity?.full_name || state.session.user.email,
        actor_role: state.currentUser ? state.currentUser.role : "unverified",
        action,
        target_type: targetType,
        target_id: String(targetId || "-"),
        detail,
      });
    } catch {
      // Abaikan error tulis log sekunder
    }
  }

  function assertManagerAccess(featureName) {
    if (!isManager()) {
      logSecurityEvent(
        "DEEP_ACCESS_BLOCKED_MEMBER",
        "ui_guard",
        featureName,
        `Anggota dilarang mengakses modul dalam / pengeditan: ${featureName}`
      );
      throw new Error(
        "AKSES DIBATASI: Hanya Super Admin dan Admin yang diizinkan mengakses menu pengelolaan atau melakukan pengeditan sistem."
      );
    }
  }

  function assertSuperAdminAccess(featureName) {
    if (!isSuperAdmin()) {
      logSecurityEvent(
        "SUPER_ADMIN_ONLY_BLOCKED",
        "ui_guard",
        featureName,
        `Percobaan akses fitur khusus Super Admin ditolak: ${featureName}`
      );
      throw new Error(
        "AKSES DITOLAK: Tindakan ini hanya berwenang dilakukan oleh Super Admin tunggal."
      );
    }
  }

  // ==========================================================================
  // 4. SINKRONISASI SESI GOOGLE OAUTH & PEMUATAN DATA SESUAI HAK AKSES (RLS)
  // ==========================================================================
  function extractOAuthUrlInfo() {
    try {
      const searchParams = new URLSearchParams(window.location.search || "");
      const rawHash = (window.location.hash || "").replace(/^#/, "");
      const hashParams = new URLSearchParams(rawHash);

      const oauthError =
        searchParams.get("error_description") ||
        hashParams.get("error_description") ||
        searchParams.get("error") ||
        hashParams.get("error");
      const code = searchParams.get("code");
      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      return { oauthError, code, accessToken, refreshToken };
    } catch {
      return { oauthError: null, code: null, accessToken: null, refreshToken: null };
    }
  }

  function cleanAuthParamsFromUrl() {
    try {
      const hasAuthHash =
        window.location.hash &&
        (window.location.hash.includes("access_token=") ||
          window.location.hash.includes("refresh_token=") ||
          window.location.hash.includes("error="));
      const hasAuthQuery =
        window.location.search &&
        (window.location.search.includes("code=") ||
          window.location.search.includes("error=") ||
          window.location.search.includes("error_description="));
      if (hasAuthHash || hasAuthQuery) {
        const cleanUrl = window.location.origin + (window.location.pathname || "/");
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch {}
  }

  async function syncSessionWithSelfHeal() {
    if (!state.supabase || !state.session || !state.session.user) {
      state.currentUser = null;
      state.googleIdentity = null;
      return;
    }
    try {
      await syncAuthenticatedGoogleUser();
      state.initError = null;
    } catch (err) {
      if (isAuthSessionError(err)) {
        // Coba segarkan token satu kali sebelum membersihkan sesi lama
        try {
          const { data: refData, error: refErr } = await state.supabase.auth.refreshSession();
          if (!refErr && refData?.session?.user) {
            state.session = refData.session;
            await syncAuthenticatedGoogleUser();
            state.initError = null;
            return;
          }
        } catch {}
        await clearBrokenLocalSession(
          "Sesi login sebelumnya telah berakhir atau dibersihkan oleh browser. Silakan klik 'Masuk dengan Akun Google' untuk masuk kembali."
        );
        return;
      }
      throw err;
    }
  }

  async function initializeApp(onUpdate) {
    uiNotifyCallback = onUpdate;
    loadStoredCredentials();

    if (!state.isConfigured || !state.supabase) {
      state.loading = false;
      onUpdate();
      return;
    }

    state.loading = true;
    state.initError = null;
    state.schemaMissing = false;
    onUpdate();

    // 0. Tangkap error atau token OAuth dari URL sebelum melakukan pemanggilan jaringan
    const urlAuth = extractOAuthUrlInfo();
    if (urlAuth.oauthError) {
      cleanAuthParamsFromUrl();
      state.initError =
        "Login Google dibatalkan atau gagal (" +
        urlAuth.oauthError +
        "). Silakan klik tombol 'Masuk dengan Akun Google' untuk mencoba lagi.";
    }

    // 1. Daftarkan pendengar perubahan autentikasi TERLEBIH DAHULU agar tidak pernah terlewat
    const { data: authListenerData } = state.supabase.auth.onAuthStateChange(
      async (event, newSession) => {
        if (event === "TOKEN_REFRESHED") {
          state.session = newSession;
          return;
        }
        if (event === "SIGNED_IN") {
          const sameUserReady =
            Boolean(state.session?.user?.id) &&
            state.session.user.id === newSession?.user?.id &&
            Boolean(state.currentUser);
          state.session = newSession;
          cleanAuthParamsFromUrl();
          if (sameUserReady || state.loading) return;
          await refreshAllData();
        } else if (event === "SIGNED_OUT") {
          state.session = null;
          state.currentUser = null;
          state.googleIdentity = null;
          state.profiles = [];
          state.attendance = [];
          state.auditLogs = [];
          onUpdate();
        }
      }
    );
    _authStateSubscription = authListenerData?.subscription || null;

    try {
      // 2. Jika kembali dari OAuth Google dengan ?code= (PKCE) atau #access_token= (Implicit), selesaikan sesi lebih dulu
      if (urlAuth.code && typeof state.supabase.auth.exchangeCodeForSession === "function") {
        try {
          const { data: exData, error: exErr } = await state.supabase.auth.exchangeCodeForSession(
            urlAuth.code
          );
          if (!exErr && exData?.session) {
            state.session = exData.session;
          } else if (exErr) {
            console.warn("exchangeCodeForSession notice:", exErr);
          }
        } catch (exCatch) {
          console.warn("exchangeCodeForSession catch:", exCatch);
        }
        cleanAuthParamsFromUrl();
      } else if (urlAuth.accessToken && urlAuth.refreshToken) {
        try {
          const { data: setSessData } = await state.supabase.auth.setSession({
            access_token: urlAuth.accessToken,
            refresh_token: urlAuth.refreshToken,
          });
          if (setSessData?.session) {
            state.session = setSessData.session;
          }
        } catch (hashCatch) {
          console.warn("setSession from hash notice:", hashCatch);
        }
        cleanAuthParamsFromUrl();
      }

      // 3. Ambil state publik sistem (bootstrap_completed, branding, waktu server resmi)
      const { data: pubData, error: pubErr } = await state.supabase.rpc(
        "get_public_system_state"
      );

      if (pubErr) {
        if (
          pubErr.message &&
          (pubErr.message.includes("get_public_system_state") ||
            pubErr.message.includes("relation") ||
            pubErr.message.includes("does not exist"))
        ) {
          state.schemaMissing = true;
          state.loading = false;
          onUpdate();
          return;
        }
        throw pubErr;
      }

      if (pubData) {
        state.bootstrapCompleted = Boolean(pubData.bootstrap_completed);
        if (pubData.settings && Object.keys(pubData.settings).length > 0) {
          state.settings = { ...DEFAULT_SETTINGS, ...pubData.settings };
        }
        if (pubData.server_now_utc) {
          state.serverClockOffsetMs =
            new Date(pubData.server_now_utc).getTime() - Date.now();
        }
      }

      // 4. Periksa sesi autentikasi Google saat ini (aman dari token kadaluarsa/rusak pasca hapus history)
      let session = state.session;
      if (!session) {
        const { data: sessData, error: sessErr } = await state.supabase.auth.getSession();
        if (sessErr && isAuthSessionError(sessErr)) {
          await clearBrokenLocalSession();
          session = null;
        } else {
          session = sessData?.session || null;
        }
      }
      state.session = session;

      if (session && session.user) {
        await syncSessionWithSelfHeal();
      } else {
        state.currentUser = null;
        state.googleIdentity = null;
      }
    } catch (err) {
      if (isAuthSessionError(err)) {
        await clearBrokenLocalSession(
          "Sesi login sebelumnya telah berakhir. Silakan masuk kembali dengan Akun Google."
        );
      } else {
        state.initError = err.message || "Gagal menghubungi server Supabase.";
      }
    } finally {
      state.loading = false;
      onUpdate();
    }
  }

  async function syncAuthenticatedGoogleUser() {
    if (!state.supabase || !state.session) return;
    const u = state.session.user;
    state.googleIdentity = {
      email: u.email || "",
      full_name:
        u.user_metadata?.full_name ||
        u.user_metadata?.name ||
        (u.email ? u.email.split("@")[0] : "Pengguna Google"),
      avatar_url: u.user_metadata?.avatar_url || u.user_metadata?.picture || "",
    };

    const { data: syncRes, error: syncErr } = await state.supabase.rpc(
      "sync_my_google_profile"
    );
    if (syncErr) throw syncErr;

    state.bootstrapCompleted = Boolean(syncRes.bootstrap_completed);
    state.currentUser = syncRes.profile || null;

    // Hanya muat data operasional apabila akun SUDAH DISETUJUI login pertamanya & berstatus AKTIF!
    if (isApprovedUser()) {
      await loadRoleScopedOperationalData();
    }
  }

  async function loadRoleScopedOperationalData() {
    if (!state.supabase || !isApprovedUser()) return;

    // Data dasar yang diizinkan dibaca oleh pengguna aktif (Outlets, Shifts, Settings, Schedules)
    const [outRes, shRes, setRes, attRes, corrRes, hlRes, schedRes, swapRes, chkRes, logRes, annRes] = await Promise.all([
      state.supabase.from("outlets").select("*").order("created_at", { ascending: true }),
      state.supabase.from("work_shifts").select("*").order("start_time", { ascending: true }),
      state.supabase.from("system_settings").select("*").in("key", ["operational_config", "sop_templates"]),
      // Untuk Anggota, RLS PostgreSQL otomatis memfilter HANYA miliknya sendiri!
      // Ditambah filter eksplisit employee_id di sisi query jika role === 'member' untuk isolasi berlapis.
      isMemberOnly()
        ? state.supabase
            .from("attendance")
            .select("*, employee:profiles(id, full_name, employee_code, department, role, email), outlet:outlets(id, name), shift:work_shifts(id, name, start_time, end_time)")
            .eq("employee_id", state.currentUser.id)
            .order("work_date", { ascending: false })
            .order("created_at", { ascending: false })
        : state.supabase
            .from("attendance")
            .select("*, employee:profiles(id, full_name, employee_code, department, role, email), outlet:outlets(id, name), shift:work_shifts(id, name, start_time, end_time)")
            .order("work_date", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(300),
      isMemberOnly()
        ? state.supabase
            .from("attendance_corrections")
            .select("*")
            .eq("employee_id", state.currentUser.id)
            .order("created_at", { ascending: false })
        : state.supabase
            .from("attendance_corrections")
            .select("*")
            .order("created_at", { ascending: false }),
      state.supabase
        .from("holidays_and_leaves")
        .select("*")
        .order("date_start", { ascending: false }),
      state.supabase
        .from("work_schedules")
        .select("*, employee:profiles!work_schedules_employee_id_fkey(id, full_name, employee_code, department, role, email), shift:work_shifts(id, name, start_time, end_time), outlet:outlets(id, name)")
        .order("schedule_date", { ascending: true }),
      state.supabase
        .from("shift_swap_requests")
        .select("*")
        .order("created_at", { ascending: false }),
      state.supabase
        .from("shift_checklists")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      state.supabase
        .from("shift_logbooks")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      state.supabase
        .from("announcements")
        .select("*")
        .order("is_pinned", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    state.outlets = outRes.data || [];
    state.shifts = shRes.data || [];
    if (setRes.data && Array.isArray(setRes.data)) {
      const opCfg = setRes.data.find((row) => row.key === "operational_config");
      if (opCfg && opCfg.value) {
        state.settings = { ...DEFAULT_SETTINGS, ...opCfg.value };
      }
      const sopTpl = setRes.data.find((row) => row.key === "sop_templates");
      if (sopTpl && sopTpl.value && typeof sopTpl.value === "object") {
        state.sopTemplates = sopTpl.value;
      } else {
        state.sopTemplates = DEFAULT_SOP_TEMPLATES;
      }
    } else if (setRes.data && setRes.data.value) {
      state.settings = { ...DEFAULT_SETTINGS, ...setRes.data.value };
      state.sopTemplates = DEFAULT_SOP_TEMPLATES;
    } else {
      state.sopTemplates = DEFAULT_SOP_TEMPLATES;
    }
    state.attendance = attRes.data || [];
    state.corrections = corrRes.data || [];
    state.holidaysAndLeaves = hlRes.data || [];

    // Muat work_schedules dengan fallback otomatis jika embed dicegah oleh schema
    let schedules = schedRes?.data || [];
    if (!schedules || schedules.length === 0 || schedRes?.error) {
      if (schedRes?.error) {
        console.warn("Work schedules embed query notice, falling back to plain select:", schedRes.error);
      }
      try {
        const { data: fallbackScheds, error: fbErr } = await state.supabase
          .from("work_schedules")
          .select("*")
          .order("schedule_date", { ascending: true });
        if (!fbErr && Array.isArray(fallbackScheds)) {
          schedules = fallbackScheds;
        }
      } catch (fbCatch) {
        console.warn("Fallback load work_schedules notice:", fbCatch);
      }
    }
    state.workSchedules = schedules;
    state.shiftSwaps = swapRes?.data || [];
    state.shiftChecklists = chkRes?.data || [];
    state.shiftLogbooks = logRes?.data || [];
    state.announcements = annRes?.data || [];

    // DATA MENDALAM: Manager memuat seluruh profil + audit logs; Anggota memuat direktori rekan aktif
    if (isManager()) {
      const [profRes, preRes, audRes] = await Promise.all([
        state.supabase.from("profiles").select("*").order("created_at", { ascending: true }),
        state.supabase
          .from("preapproved_emails")
          .select("*")
          .is("claimed_by", null)
          .order("created_at", { ascending: false }),
        state.supabase
          .from("audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
      ]);
      let profs = profRes.data || [];
      if (profs.length === 0) {
        try {
          const { data: teamDir } = await state.supabase.rpc("get_active_team_directory");
          if (teamDir && teamDir.length) profs = teamDir;
        } catch {}
      }
      state.profiles = profs;
      state.preapprovedEmails = preRes.data || [];
      state.auditLogs = audRes.data || [];
    } else {
      let cowRes = null;
      try {
        const { data: teamDir } = await state.supabase.rpc("get_active_team_directory");
        cowRes = teamDir;
      } catch {
        const { data: oldCow } = await state.supabase.rpc("get_active_coworkers");
        cowRes = oldCow;
      }
      state.profiles = cowRes && cowRes.length ? cowRes : [state.currentUser];
      state.preapprovedEmails = [];
      state.auditLogs = [];
    }

    // Pastikan seluruh karyawan yang memiliki transaksi absensi terdaftar di state.profiles
    const missingEmpIds = Array.from(
      new Set(
        state.attendance
          .map((a) => a.employee_id)
          .filter((id) => id && !state.profiles.some((p) => p.id === id))
      )
    );
    if (missingEmpIds.length > 0) {
      try {
        const { data: missingProfs } = await state.supabase
          .from("profiles")
          .select("*")
          .in("id", missingEmpIds);
        if (missingProfs && missingProfs.length) {
          state.profiles.push(...missingProfs);
        }
      } catch {}
    }

    // Pastikan seluruh karyawan yang memiliki jadwal kerja juga terdaftar di state.profiles
    const missingSchedEmpIds = Array.from(
      new Set(
        (state.workSchedules || [])
          .map((sc) => sc.employee_id)
          .filter((id) => id && !state.profiles.some((p) => p.id === id))
      )
    );
    if (missingSchedEmpIds.length > 0) {
      try {
        const { data: missingSchedProfs } = await state.supabase
          .from("profiles")
          .select("*")
          .in("id", missingSchedEmpIds);
        if (missingSchedProfs && missingSchedProfs.length) {
          state.profiles.push(...missingSchedProfs);
        }
      } catch {}
    }

    // Hubungkan relasi employee, shift, dan outlet ke setiap item workSchedules
    if (Array.isArray(state.workSchedules)) {
      state.workSchedules.forEach((sc) => {
        if (!sc.employee || typeof sc.employee !== "object") {
          sc.employee = state.profiles.find((p) => p.id === sc.employee_id) || null;
        }
        if (!sc.shift || typeof sc.shift !== "object") {
          sc.shift = sc.shift_id ? state.shifts.find((sh) => sh.id === sc.shift_id) || null : null;
        }
        if (!sc.outlet || typeof sc.outlet !== "object") {
          sc.outlet = sc.outlet_id ? state.outlets.find((o) => o.id === sc.outlet_id) || state.outlets[0] : state.outlets[0];
        }
      });
    }

    // Buat Signed URL berumur pendek (5 menit) untuk foto bukti yang tampil
    await ensureSignedUrlsForAttendance(state.attendance.slice(0, 30));
  }

  async function refreshAllData() {
    if (!state.supabase) return;
    try {
      const { data: pubData } = await state.supabase.rpc("get_public_system_state");
      if (pubData) {
        state.bootstrapCompleted = Boolean(pubData.bootstrap_completed);
        if (pubData.settings) {
          state.settings = { ...DEFAULT_SETTINGS, ...pubData.settings };
        }
        if (pubData.server_now_utc) {
          state.serverClockOffsetMs =
            new Date(pubData.server_now_utc).getTime() - Date.now();
        }
      }
      if (state.session && state.session.user) {
        // Otomatis tutup sesi hari lampau yang belum check out agar tidak memblokir hari ini
        try {
          await state.supabase.rpc("auto_close_expired_attendances");
        } catch {}
        await syncSessionWithSelfHeal();
      }
    } catch (err) {
      if (isAuthSessionError(err)) {
        await clearBrokenLocalSession(
          "Sesi login Anda telah berakhir. Silakan klik 'Masuk dengan Akun Google' untuk login kembali."
        );
      } else {
        state.initError = err.message;
      }
    }
    if (uiNotifyCallback) uiNotifyCallback();
  }

  async function ensureSignedUrlsForAttendance(records) {
    if (!state.supabase || !records || records.length === 0) return;
    const nowMs = Date.now();
    const pathsToSign = [];

    records.forEach((r) => {
      if (r.check_in_photo_path) {
        const cached = state.signedUrls[r.check_in_photo_path];
        if (!cached || cached.exp < nowMs) pathsToSign.push(r.check_in_photo_path);
      }
      if (r.check_out_photo_path) {
        const cached = state.signedUrls[r.check_out_photo_path];
        if (!cached || cached.exp < nowMs) pathsToSign.push(r.check_out_photo_path);
      }
    });

    (state.holidaysAndLeaves || []).forEach((h) => {
      if (h.attachment_path) {
        const cached = state.signedUrls[h.attachment_path];
        if (!cached || cached.exp < nowMs) pathsToSign.push(h.attachment_path);
      }
    });

    if (pathsToSign.length === 0) return;

    const uniquePaths = Array.from(new Set(pathsToSign));
    try {
      const { data, error } = await state.supabase.storage
        .from(state.storageBucket)
        .createSignedUrls(uniquePaths, 300); // Berlaku 300 detik (5 menit) sesuai PRD Bab 8 & 27.5

      if (!error && Array.isArray(data)) {
        let updated = false;
        data.forEach((item) => {
          const sUrl = item.signedUrl || item.signedURL;
          if (item.path && sUrl) {
            state.signedUrls[item.path] = {
              url: sUrl,
              exp: nowMs + 260 * 1000,
            };
            updated = true;
          } else if (item.path && item.error) {
            state.signedUrls[item.path] = {
              error: item.error,
              exp: nowMs + 60 * 1000,
            };
            updated = true;
          }
        });
        if (updated && uiNotifyCallback) uiNotifyCallback();
      }
    } catch (signErr) {
      console.warn("ensureSignedUrls error:", signErr);
    }
  }

  function getSignedPhotoUrl(path) {
    if (!path) return null;
    const item = state.signedUrls[path];
    if (!item) return null;
    if (item.error) return "FAILED";
    return item.url || null;
  }

  const _pendingProfileFetches = new Set();
  async function fetchMissingProfile(id) {
    if (!id || !state.supabase || _pendingProfileFetches.has(id)) return;
    if (state.profiles.some((p) => p.id === id)) return;
    _pendingProfileFetches.add(id);
    try {
      const { data, error } = await state.supabase
        .from("profiles")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (!error && data) {
        state.profiles.push(data);
        if (uiNotifyCallback) uiNotifyCallback();
      }
    } catch (err) {
      console.warn("fetchMissingProfile error:", err);
    } finally {
      _pendingProfileFetches.delete(id);
    }
  }

  // ==========================================================================
  // 5. AKSI AUTENTIKASI GOOGLE & UPLOAD BUKTI KE PRIVATE STORAGE
  // ==========================================================================
  async function signInWithGoogle() {
    if (!state.supabase) {
      throw new Error("Hubungkan konfigurasi Supabase terlebih dahulu.");
    }
    if (window.location.protocol === "file:") {
      throw new Error(
        "Autentikasi Google OAuth memerlukan alamat http://localhost atau https:// (bukan file://). Klik 2x file 'Jalankan-Server-Lokal.command' di folder ini atau deploy ke Vercel."
      );
    }
    if (_googleLoginInFlight) return;
    _googleLoginInFlight = true;
    const resetTimer = setTimeout(() => {
      _googleLoginInFlight = false;
    }, 8000);

    try {
      // Bersihkan sisa token lokal yang rusak/kadaluarsa pasca hapus history agar tidak bentrok dengan OAuth baru
      if (!state.session || state.initError) {
        purgeLocalSupabaseAuthKeys();
      }
      const normalizedPath = window.location.pathname.replace(/\/index\.html$/i, "/") || "/";
      const redirectUrl = window.location.origin + normalizedPath;
      const { data, error } = await state.supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: true,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (error) throw error;
      if (data && data.url) {
        window.location.assign(data.url);
      } else {
        throw new Error("URL autentikasi Google tidak diterima dari server. Silakan coba lagi.");
      }
    } catch (err) {
      clearTimeout(resetTimer);
      _googleLoginInFlight = false;
      throw err;
    }
  }

  async function sendEmailMagicLink(email) {
    if (!state.supabase) {
      throw new Error("Hubungkan konfigurasi Supabase terlebih dahulu.");
    }
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
      throw new Error("Masukkan alamat email Gmail yang valid.");
    }
    purgeLocalSupabaseAuthKeys();
    const normalizedPath = window.location.pathname.replace(/\/index\.html$/i, "/") || "/";
    const redirectUrl = window.location.origin + normalizedPath;
    const { error } = await state.supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: redirectUrl,
      },
    });
    if (error) {
      const msg = String(error.message || "").toLowerCase();
      if (msg.includes("signups not allowed") || msg.includes("user not found")) {
        throw new Error(
          "Email tersebut belum terdaftar di sistem. Gunakan akun Gmail yang sebelumnya sudah pernah login di Suka Latte."
        );
      }
      if (msg.includes("rate limit") || msg.includes("seconds")) {
        throw new Error(
          "Terlalu cepat meminta link baru. Silakan tunggu 60 detik atau periksa kotak masuk / folder Spam Gmail Anda."
        );
      }
      throw error;
    }
    return { ok: true, email: cleanEmail };
  }

  async function verifyEmailOtpCode(email, token) {
    if (!state.supabase) {
      throw new Error("Hubungkan konfigurasi Supabase terlebih dahulu.");
    }
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanToken = String(token || "").replace(/\s+/g, "").trim();
    if (!cleanEmail) throw new Error("Email tidak ditemukan.");
    if (!cleanToken || cleanToken.length < 6) {
      throw new Error("Masukkan kode verifikasi 6 digit dari email Gmail Anda.");
    }

    let res = await state.supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: "email",
    });
    if (res.error) {
      const retry = await state.supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: "magiclink",
      });
      if (!retry.error) res = retry;
    }
    if (res.error) {
      throw new Error("Kode verifikasi tidak valid atau sudah kadaluarsa. Silakan klik link langsung di email atau kirim ulang.");
    }
    state.session = res.data?.session || null;
    if (state.session && state.session.user) {
      await syncSessionWithSelfHeal();
    }
    if (uiNotifyCallback) uiNotifyCallback();
    return { ok: true };
  }

  async function resetBrowserAuthAndReload() {
    try {
      await clearBrokenLocalSession();
    } catch {}
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {}
    try {
      if ("caches" in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch {}
    const cleanUrl = window.location.origin + (window.location.pathname.replace(/\/index\.html$/i, "/") || "/");
    window.location.replace(cleanUrl + "?reset=" + Date.now());
  }

  async function signOut() {
    if (state.supabase) {
      await logSecurityEvent("AUTH_LOGOUT", "profiles", state.currentUser?.id, "Pengguna logout dari sesi aktif.");
      try {
        await state.supabase.auth.signOut();
      } catch {
        try {
          await state.supabase.auth.signOut({ scope: "local" });
        } catch {}
      }
    }
    purgeLocalSupabaseAuthKeys();
    state.session = null;
    state.currentUser = null;
    state.googleIdentity = null;
    if (uiNotifyCallback) uiNotifyCallback();
  }

  function withTimeout(promise, ms, timeoutMessage) {
    let timerId = null;
    const timeoutPromise = new Promise((_, reject) => {
      timerId = setTimeout(() => {
        reject(new Error(timeoutMessage || "Koneksi server timeout. Periksa jaringan internet Anda dan coba lagi."));
      }, ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
      if (timerId) clearTimeout(timerId);
    });
  }

  // ==========================================================================
  // ALIH SHIFT OTOMATIS BERDASARKAN JAM SERVER (30 MENIT SEBELUM SHIFT MULAI)
  // Khusus untuk CHECK IN:
  // - Shift Pagi (07:00 - 15:00)   -> Jendela Buka: 06:30 WITA
  // - Shift Middle (12:00 - 20:00) -> Jendela Buka: 11:30 WITA
  // - Shift Siang (14:30 - 22:30)  -> Jendela Buka: 14:00 WITA
  // ==========================================================================
  function getAutoRecommendedShift(shifts, targetDateOrParts) {
    const list = (shifts || state.shifts || []).filter((s) => s.status === "active");
    if (list.length === 0) return null;

    const tz = state.settings.operational_timezone || "Asia/Makassar";
    let hNum = null;
    let mNum = null;

    if (
      targetDateOrParts &&
      typeof targetDateOrParts === "object" &&
      !(targetDateOrParts instanceof Date) &&
      (typeof targetDateOrParts.hour === "number" || typeof targetDateOrParts.hours === "number")
    ) {
      hNum = typeof targetDateOrParts.hour === "number" ? targetDateOrParts.hour : targetDateOrParts.hours;
      mNum = typeof targetDateOrParts.minute === "number" ? targetDateOrParts.minute : (targetDateOrParts.minutes || 0);
    } else {
      const now = targetDateOrParts instanceof Date ? targetDateOrParts : getServerNow();
      const parts = getTimePartsInTimezone(now, tz);
      hNum = parts.hour;
      mNum = parts.minute;
    }

    const currentMins = Number(hNum) * 60 + Number(mNum);
    if (!Number.isFinite(currentMins)) {
      return list[0];
    }

    // Prioritaskan shift reguler (Pagi, Middle, Siang) - hindari Full Day sebagai default otomatis
    const regularShifts = list.filter((s) => !String(s.name).toLowerCase().includes("full"));
    const candidateShifts = regularShifts.length > 0 ? regularShifts : list;

    // Hitung jendela buka absensi (30 menit sebelum start_time shift)
    const mapped = candidateShifts.map((sh) => {
      const timeParts = String(sh.start_time).split(":");
      const h = parseInt(timeParts[0], 10) || 0;
      const m = parseInt(timeParts[1], 10) || 0;
      const startMins = h * 60 + m;
      const windowOpenMins = startMins - 30; // 30 menit sebelum jam mulai shift
      return { shift: sh, startMins, windowOpenMins };
    });

    // Urutkan berdasarkan jendela buka absensi terawal ke terakhir
    mapped.sort((a, b) => a.windowOpenMins - b.windowOpenMins);

    // Cari shift terakhir yang jendela 30-menitnya telah dibuka pada jam saat ini
    let selected = null;
    for (const item of mapped) {
      if (currentMins >= item.windowOpenMins) {
        selected = item.shift;
      }
    }

    // Jika waktu masih sebelum jendela shift pertama (misal subuh sebelum 06:30), gunakan shift pertama (Shift Pagi)
    if (!selected && mapped.length > 0) {
      selected = mapped[0].shift;
    }

    return selected;
  }

  function getEffectiveCheckInShift(shifts, myToday, todayDateStr, employeeId) {
    const all = shifts || state.shifts || [];
    const active = all.filter((sh) => sh.status === "active");

    // 1. Jika sudah Check In hari ini, kunci ke shift transaksi Check In (Check Out tidak berubah otomatis)
    if (myToday?.shift_id) {
      return all.find((sh) => sh.id === myToday.shift_id) || active[0] || all[0] || null;
    }

    // 2. Jika karyawan mengetuk tombol pilih shift manual pada sesi ini (misal Shift Full Day), hormati pilihannya
    if (state.manualShiftOverrideId) {
      const manual = active.find((sh) => sh.id === state.manualShiftOverrideId);
      if (manual) return manual;
    }

    // 3. PRIORITAS RESMI: Roster Jadwal Kerja yang ditetapkan Admin untuk karyawan pada hari ini!
    const targetDate = todayDateStr || myToday?.work_date;
    const empId = employeeId || state.currentUser?.id;
    if (targetDate && empId) {
      const mySched = getScheduleForDate(targetDate, empId);
      if (mySched && mySched.schedule_type !== "off" && mySched.shift_id) {
        const schedShift = all.find((sh) => sh.id === mySched.shift_id);
        if (schedShift) return schedShift;
      }
    }

    // 4. Default otomatis berdasarkan jam WITA real-time (pergantian otomatis 30 menit sebelum shift mulai)
    const autoShift = getAutoRecommendedShift(active);
    if (autoShift) return autoShift;

    return all.find((sh) => sh.id === state.currentUser?.shift_id) || active[0] || all[0] || null;
  }

  async function selectMyActiveShift(shiftId) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui Admin.");
    }
    const { data, error } = await withTimeout(
      state.supabase.rpc("set_my_active_shift", { p_shift_id: shiftId }),
      15000,
      "Pembaruan shift timeout setelah 15 detik."
    );
    if (error) throw new Error(error.message);
    if (state.currentUser) {
      state.currentUser.shift_id = shiftId;
    }
    state.manualShiftOverrideId = shiftId;
    await refreshAllData();
    return data;
  }

  async function switchMyTodayShift(newShiftId) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi login Anda tidak aktif atau belum disetujui.");
    }
    if (!newShiftId) throw new Error("Pilih shift tujuan terlebih dahulu.");
    const { data, error } = await withTimeout(
      state.supabase.rpc("switch_my_today_attendance_shift", { p_new_shift_id: newShiftId }),
      15000,
      "Pengalihan shift timeout setelah 15 detik."
    );
    if (error) throw new Error(error.message);
    if (state.currentUser) {
      state.currentUser.shift_id = newShiftId;
    }
    if (!data?.has_attendance) {
      state.manualShiftOverrideId = newShiftId;
    }
    await refreshAllData();
    return data;
  }

  async function safeRemoveOrphanPhoto(storagePath) {
    if (!storagePath || !state.supabase) return;
    try {
      await withTimeout(
        state.supabase.storage.from(state.storageBucket).remove([storagePath]),
        5000,
        "Cleanup storage timeout"
      );
    } catch {
      // Abaikan error pembersihan objek yatim agar pesan validasi utama server tetap tampil utuh
    }
  }

  async function uploadPrivateSelfieAndSubmit(mode, dataUrl, lat, lng, accuracy, shiftId) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui Admin.");
    }

    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);
    const uid = state.currentUser.id;
    const rand = Math.random().toString(36).substring(2, 10);
    const eventSlug = mode === "check_in" ? "check-in" : "check-out";

    let storagePath = "";
    if (dataUrl) {
      // Path sesuai struktur arsip bulanan & RLS Storage Policy index [5] = uid
      storagePath = `SUKA-LATTE-ATTENDANCE/attendance-photos/${parts.archiveFolderLabel}/${uid}/${Date.now()}-${eventSlug}-${rand}.jpg`;
      const blob = dataUrlToBlob(dataUrl);

      const { error: upErr } = await withTimeout(
        state.supabase.storage.from(state.storageBucket).upload(storagePath, blob, {
          contentType: "image/jpeg",
          upsert: false,
        }),
        25000,
        "Unggah foto selfie ke server timeout setelah 25 detik. Periksa sinyal internet Anda lalu coba lagi."
      );

      if (upErr) {
        throw new Error(
          "Gagal mengunggah foto bukti ke Private Storage: " + upErr.message
        );
      }
    }

    const deviceIso = new Date().toISOString();

    if (mode === "check_in") {
      const idemKey = `idem-in-${uid}-${Date.now()}`;
      const autoShift = getAutoRecommendedShift(state.shifts);
      const chosenShiftId = shiftId || autoShift?.id || state.currentUser?.shift_id || null;
      const rpcRes = await withTimeout(
        state.supabase.rpc("submit_server_check_in_with_shift", {
          p_idempotency_key: idemKey,
          p_photo_path: storagePath,
          p_latitude: lat,
          p_longitude: lng,
          p_accuracy: accuracy,
          p_device_timestamp: deviceIso,
          p_shift_id: chosenShiftId,
        }),
        25000,
        "Validasi Check In ke server timeout setelah 25 detik. Silakan coba tekan Konfirmasi lagi."
      );
      if (rpcRes.error) {
        await safeRemoveOrphanPhoto(storagePath);
        throw new Error(rpcRes.error.message);
      }
      state.manualShiftOverrideId = null;
      await refreshAllData();
      return rpcRes.data;
    } else {
      const rpcRes = await withTimeout(
        state.supabase.rpc("submit_server_check_out", {
          p_photo_path: storagePath,
          p_latitude: lat,
          p_longitude: lng,
          p_accuracy: accuracy,
          p_device_timestamp: deviceIso,
        }),
        25000,
        "Validasi Check Out ke server timeout setelah 25 detik. Silakan coba tekan Konfirmasi lagi."
      );
      if (rpcRes.error) {
        await safeRemoveOrphanPhoto(storagePath);
        throw new Error(rpcRes.error.message);
      }
      state.manualShiftOverrideId = null;
      await refreshAllData();
      return rpcRes.data;
    }
  }

  async function refreshProfilesAndAuditInBackground() {
    if (!state.supabase || !isManager()) return;
    try {
      const [profRes, audRes] = await Promise.all([
        state.supabase.from("profiles").select("*").order("created_at", { ascending: true }),
        state.supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200),
      ]);
      if (Array.isArray(profRes.data)) state.profiles = profRes.data;
      if (Array.isArray(audRes.data)) state.auditLogs = audRes.data;
      if (uiNotifyCallback) uiNotifyCallback();
    } catch {
      // Abaikan kegagalan sinkronisasi latar belakang setelah mutasi utama sukses
    }
  }

  async function changeEmployeeRoleFast(targetUserId, newRole, reason) {
    assertSuperAdminAccess("ChangeEmployeeRoleFast");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    const cleanReason =
      String(reason || "").trim() ||
      (newRole === "admin"
        ? "Dipromosikan menjadi Admin oleh Super Admin"
        : "Diturunkan menjadi Anggota oleh Super Admin");

    const { error } = await withTimeout(
      state.supabase.rpc("change_employee_role_by_super_admin", {
        p_target_user_id: targetUserId,
        p_new_role: newRole,
        p_reason: cleanReason,
      }),
      15000,
      "Perubahan role timeout setelah 15 detik. Periksa koneksi internet lalu coba lagi."
    );
    if (error) throw error;

    const target = state.profiles.find((p) => p.id === targetUserId);
    if (target) {
      target.role = newRole;
      target.status = "active";
      target.first_login_approved = true;
    }
    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);
    return target || null;
  }

  function canDeleteEmployee(targetProfile) {
    if (!isManager() || !targetProfile || !state.currentUser) return false;
    if (targetProfile.id === state.currentUser.id) return false;
    if (targetProfile.role === "super_admin") return false;
    return isSuperAdmin() || targetProfile.role === "member";
  }

  async function deleteEmployeeAccount(targetUserId, reason) {
    assertManagerAccess("DeleteEmployeeAccount");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    const target = state.profiles.find((p) => p.id === targetUserId);
    if (!target) throw new Error("Data karyawan tidak ditemukan.");
    if (!canDeleteEmployee(target)) {
      throw new Error("Anda tidak memiliki izin untuk menghapus akun ini.");
    }

    const cleanReason = String(reason || "").trim() || "Karyawan resign / dihapus permanen";

    const rpcRes = await withTimeout(
      state.supabase.rpc("delete_member_by_manager", {
        p_target_user_id: targetUserId,
        p_reason: cleanReason,
      }),
      15000,
      "Penghapusan member timeout setelah 15 detik. Periksa koneksi internet lalu coba lagi."
    );

    if (rpcRes.error) {
      throw rpcRes.error;
    }

    const paths = Array.isArray(rpcRes.data?.photo_paths) ? rpcRes.data.photo_paths.filter(Boolean) : [];
    if (paths.length > 0) {
      try {
        await state.supabase.storage.from("attendance-photos").remove(paths);
      } catch {
        // Best-effort cleanup foto storage
      }
      if (state.storageBucket && state.storageBucket !== "attendance-photos") {
        try {
          await state.supabase.storage.from(state.storageBucket).remove(paths);
        } catch {
          // Best-effort cleanup foto storage
        }
      }
    }
    state.profiles = state.profiles.filter((p) => p.id !== targetUserId);
    state.attendance = state.attendance.filter((a) => a.employee_id !== targetUserId);
    state.corrections = state.corrections.filter((c) => c.employee_id !== targetUserId);
    state.holidaysAndLeaves = state.holidaysAndLeaves.filter((h) => h.employee_id !== targetUserId);
    state.preapprovedEmails = state.preapprovedEmails.filter(
      (pe) => String(pe.email || "").toLowerCase() !== String(target.email || "").toLowerCase()
    );
    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);
    return { mode: "hard_deleted", target };
  }

  function canDeleteAttendance(rec) {
    if (!rec || !isManager()) return false;
    return true;
  }

  async function deleteAttendanceRecord(attendanceId, reason) {
    assertManagerAccess("DeleteAttendanceRecord");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    const rec = state.attendance.find((a) => a.id === attendanceId);
    if (!rec) throw new Error("Catatan absensi tidak ditemukan.");
    if (!canDeleteAttendance(rec)) {
      throw new Error("Anda tidak memiliki izin untuk menghapus catatan absensi ini.");
    }

    const cleanReason = String(reason || "").trim() || "Uji coba sistem / pembersihan data oleh pengelola";

    const rpcRes = await withTimeout(
      state.supabase.rpc("delete_attendance_by_manager", {
        p_attendance_id: attendanceId,
        p_reason: cleanReason,
      }),
      15000,
      "Penghapusan absensi timeout setelah 15 detik. Periksa koneksi internet."
    );

    if (rpcRes.error) {
      throw rpcRes.error;
    }

    const paths = Array.isArray(rpcRes.data?.photo_paths) ? rpcRes.data.photo_paths.filter(Boolean) : [];
    if (paths.length > 0) {
      try {
        await state.supabase.storage.from(state.storageBucket).remove(paths);
      } catch {}
      try {
        await state.supabase.storage.from("attendance-photos").remove(paths);
      } catch {}
    }

    state.attendance = state.attendance.filter((a) => a.id !== attendanceId);
    state.corrections = state.corrections.filter((c) => c.attendance_id !== attendanceId);

    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);

    return rpcRes.data;
  }

  async function clearAllTrialAttendance(confirmationKeyword, reason) {
    assertManagerAccess("ClearAllTrialAttendance");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");

    const cleanKeyword = String(confirmationKeyword || "").trim().toUpperCase();
    if (cleanKeyword !== "HAPUS") {
      throw new Error('Kata kunci konfirmasi salah. Ketik "HAPUS" untuk mengonfirmasi reset data absensi.');
    }

    const cleanReason = String(reason || "").trim() || "Reset data absensi uji coba sebelum operasional resmi";

    const rpcRes = await withTimeout(
      state.supabase.rpc("clear_all_trial_attendance", {
        p_confirmation_keyword: cleanKeyword,
        p_reason: cleanReason,
      }),
      25000,
      "Pembersihan seluruh data absensi timeout setelah 25 detik."
    );

    if (rpcRes.error) {
      throw rpcRes.error;
    }

    const paths = Array.isArray(rpcRes.data?.photo_paths) ? rpcRes.data.photo_paths.filter(Boolean) : [];
    if (paths.length > 0) {
      try {
        await state.supabase.storage.from(state.storageBucket).remove(paths);
      } catch {}
      try {
        await state.supabase.storage.from("attendance-photos").remove(paths);
      } catch {}
    }

    state.attendance = [];
    state.corrections = [];

    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);

    return rpcRes.data;
  }

  // ==========================================================================
  // 6. MANAJEMEN ROSTER & JADWAL KERJA KARYAWAN (SCHEDULE)
  // ==========================================================================
  function getScheduleForDate(dateStr, employeeId = null) {
    const empId = employeeId || state.currentUser?.id;
    if (!empId || !dateStr) return null;
    return (
      state.workSchedules.find(
        (s) => s.employee_id === empId && s.schedule_date === dateStr
      ) || null
    );
  }

  function getSchedulesForRange(startDateStr, endDateStr, employeeId = null) {
    return state.workSchedules.filter((s) => {
      const matchEmp = !employeeId || s.employee_id === employeeId;
      const matchRange =
        (!startDateStr || s.schedule_date >= startDateStr) &&
        (!endDateStr || s.schedule_date <= endDateStr);
      return matchEmp && matchRange;
    });
  }

  async function saveWorkSchedule(payload) {
    assertManagerAccess("SaveWorkSchedule");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    if (!payload.employee_id) throw new Error("Pilih karyawan terlebih dahulu.");
    if (!payload.schedule_date) throw new Error("Tanggal jadwal kerja wajib diisi.");

    const res = await withTimeout(
      state.supabase.rpc("upsert_work_schedule", {
        p_employee_id: payload.employee_id,
        p_schedule_date: payload.schedule_date,
        p_shift_id: payload.schedule_type === "off" ? null : payload.shift_id || null,
        p_outlet_id: payload.outlet_id || (state.outlets[0]?.id ?? null),
        p_schedule_type: payload.schedule_type || "work",
        p_notes: payload.notes || null,
      }),
      15000,
      "Penyimpanan jadwal timeout setelah 15 detik."
    );

    if (res.error) throw res.error;

    const saved = res.data?.schedule;
    if (saved) {
      saved.employee = state.profiles.find((p) => p.id === saved.employee_id) || saved.employee;
      saved.shift = saved.shift_id ? state.shifts.find((sh) => sh.id === saved.shift_id) : null;
      saved.outlet = saved.outlet_id ? state.outlets.find((o) => o.id === saved.outlet_id) : state.outlets[0];

      const idx = state.workSchedules.findIndex(
        (s) => s.employee_id === saved.employee_id && s.schedule_date === saved.schedule_date
      );
      if (idx >= 0) {
        state.workSchedules[idx] = saved;
      } else {
        state.workSchedules.push(saved);
      }
      state.workSchedules.sort((a, b) => a.schedule_date.localeCompare(b.schedule_date));
    }

    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);

    return saved;
  }

  async function deleteWorkSchedule(scheduleId) {
    assertManagerAccess("DeleteWorkSchedule");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    if (!scheduleId) throw new Error("ID jadwal tidak valid.");

    const res = await withTimeout(
      state.supabase.rpc("delete_work_schedule", {
        p_schedule_id: scheduleId,
      }),
      15000,
      "Penghapusan jadwal timeout setelah 15 detik."
    );

    if (res.error) throw res.error;

    state.workSchedules = state.workSchedules.filter((s) => s.id !== scheduleId);

    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);

    return res.data;
  }

  async function bulkSaveMonthlySchedule(employeeId, dailyConfigs) {
    assertManagerAccess("BulkSaveMonthlySchedule");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    if (!employeeId) throw new Error("Pilih karyawan terlebih dahulu.");
    if (!Array.isArray(dailyConfigs) || dailyConfigs.length === 0) {
      throw new Error("Konfigurasi jadwal bulanan tidak valid.");
    }

    try {
      const { data, error } = await withTimeout(
        state.supabase.rpc("bulk_upsert_work_schedules", {
          p_employee_id: employeeId,
          p_schedules: dailyConfigs,
        }),
        25000,
        "Penyimpanan jadwal bulanan timeout setelah 25 detik."
      );
      if (error) throw error;

      // Update state.workSchedules in-place seketika agar UI langsung responsif
      const emp = state.profiles.find((p) => p.id === employeeId);
      for (const conf of dailyConfigs) {
        const sh = conf.schedule_type === "off" ? null : state.shifts.find((s) => s.id === conf.shift_id) || null;
        const outl = conf.outlet_id ? state.outlets.find((o) => o.id === conf.outlet_id) || state.outlets[0] : state.outlets[0];
        const existingIdx = state.workSchedules.findIndex(
          (s) => s.employee_id === employeeId && s.schedule_date === conf.date
        );
        const item = {
          id: existingIdx >= 0 ? state.workSchedules[existingIdx].id : `sched-${employeeId}-${conf.date}`,
          employee_id: employeeId,
          schedule_date: conf.date,
          shift_id: conf.schedule_type === "off" ? null : conf.shift_id,
          outlet_id: outl?.id || null,
          department: emp?.department || "bar",
          schedule_type: conf.schedule_type || "work",
          notes: conf.notes || null,
          employee: emp || null,
          shift: sh,
          outlet: outl,
        };
        if (existingIdx >= 0) {
          state.workSchedules[existingIdx] = { ...state.workSchedules[existingIdx], ...item };
        } else {
          state.workSchedules.push(item);
        }
      }
      state.workSchedules.sort((a, b) => a.schedule_date.localeCompare(b.schedule_date));

      await refreshAllData();
      return data;
    } catch (err) {
      // Fallback: simpan bertahap jika RPC terhalang
      for (const conf of dailyConfigs) {
        await saveWorkSchedule({
          employee_id: employeeId,
          schedule_date: conf.date,
          shift_id: conf.schedule_type === "off" ? null : conf.shift_id,
          outlet_id: conf.outlet_id || (state.outlets[0]?.id ?? null),
          schedule_type: conf.schedule_type || "work",
          notes: conf.notes || null,
        });
      }
      await refreshAllData();
      return { ok: true, count: dailyConfigs.length };
    }
  }

  async function bulkSaveWeeklySchedule(employeeId, dailyConfigs) {
    return bulkSaveMonthlySchedule(employeeId, dailyConfigs);
  }

  // ==========================================================================
  // 7. BIOMETRIC FACE ID RESMI (1 WAJAH PER 1 AKUN GOOGLE ANTI-JOKI)
  // ==========================================================================
  async function registerFaceId(biometricData, photoDataUrl) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui Admin.");
    }
    if (!biometricData) {
      throw new Error("Data biometrik Face ID tidak valid.");
    }
    const uid = state.currentUser.id;
    let photoPath = "";
    if (photoDataUrl) {
      photoPath = `SUKA-LATTE-ATTENDANCE/face-id-references/${uid}/face-id-reference.jpg`;
      const blob = dataUrlToBlob(photoDataUrl);
      const { error: upErr } = await state.supabase.storage
        .from(state.storageBucket)
        .upload(photoPath, blob, {
          contentType: "image/jpeg",
          upsert: true,
        });
      if (upErr) {
        console.warn("Storage upload face id reference non-fatal:", upErr);
      }
    }

    const res = await withTimeout(
      state.supabase.rpc("register_face_id", {
        p_biometric_data: biometricData,
        p_photo_path: photoPath || null,
      }),
      15000,
      "Pendaftaran Face ID timeout. Periksa internet Anda lalu coba lagi."
    );
    if (res.error) throw res.error;

    if (state.currentUser) {
      state.currentUser.face_id_enrolled = true;
      state.currentUser.face_id_enrolled_at = new Date().toISOString();
      state.currentUser.face_id_biometric_data = biometricData;
      state.currentUser.face_id_photo_path = photoPath;
    }
    const myProf = state.profiles.find((p) => p.id === uid);
    if (myProf) {
      myProf.face_id_enrolled = true;
      myProf.face_id_biometric_data = biometricData;
    }

    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);

    return res.data;
  }

  async function adaptiveRefineFaceId(liveFeatures) {
    if (!state.currentUser?.face_id_biometric_data || !state.supabase || !liveFeatures) return;
    const oldBio = state.currentUser.face_id_biometric_data;
    if (!Array.isArray(oldBio.zones) || !Array.isArray(liveFeatures.zones)) return;

    // Perhalus template biometrik: 85% referensi lama + 15% sampel valid terbaru
    const blendedZones = oldBio.zones.map((z, i) =>
      Number((0.85 * z + 0.15 * (liveFeatures.zones[i] || z)).toFixed(4))
    );
    const blendedThirds = (oldBio.thirds || [0.33, 0.34, 0.33]).map((t, i) =>
      Number((0.85 * t + 0.15 * (liveFeatures.thirds?.[i] || t)).toFixed(4))
    );
    const blendedChroma = (oldBio.chroma || [0.33, 0.33, 0.33]).map((c, i) =>
      Number((0.85 * c + 0.15 * (liveFeatures.chroma?.[i] || c)).toFixed(4))
    );

    const newBio = {
      version: 1,
      zones: blendedZones,
      thirds: blendedThirds,
      chroma: blendedChroma,
      updatedAt: new Date().toISOString(),
    };

    state.currentUser.face_id_biometric_data = newBio;
    const myProf = state.profiles.find((p) => p.id === state.currentUser.id);
    if (myProf) myProf.face_id_biometric_data = newBio;

    try {
      await state.supabase.rpc("refine_my_face_id_template", {
        p_refined_biometric_data: newBio,
      });
    } catch (err) {
      console.warn("Background face refinement non-fatal:", err);
    }
  }

  async function resetFaceId(employeeId, reason) {
    assertManagerAccess("ResetFaceId");
    if (!state.supabase) throw new Error("Koneksi Supabase belum siap.");
    if (!employeeId) throw new Error("Pilih karyawan terlebih dahulu.");

    const res = await withTimeout(
      state.supabase.rpc("reset_face_id", {
        p_employee_id: employeeId,
        p_reason: reason || "Reset Face ID resmi oleh Pengelola",
      }),
      15000,
      "Reset Face ID timeout setelah 15 detik."
    );
    if (res.error) throw res.error;

    const emp = state.profiles.find((p) => p.id === employeeId);
    if (emp) {
      emp.face_id_enrolled = false;
      emp.face_id_biometric_data = null;
    }
    if (state.currentUser && state.currentUser.id === employeeId) {
      state.currentUser.face_id_enrolled = false;
      state.currentUser.face_id_biometric_data = null;
    }

    setTimeout(() => {
      refreshProfilesAndAuditInBackground();
    }, 50);

    return res.data;
  }

  // ==========================================================================
  // 8. PERTUKARAN SHIFT / LIBUR (MUTUAL SHIFT & DAY-OFF SWAP)
  // ==========================================================================
  async function createShiftSwapRequest(payload) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui.");
    }
    if (!payload.targetEmployeeId) {
      throw new Error("Pilih rekan kerja yang ingin diajak bertukar jadwal.");
    }
    if (!payload.requesterDate || !payload.targetDate) {
      throw new Error("Tanggal jadwal kerja wajib ditentukan.");
    }

    const res = await withTimeout(
      state.supabase.rpc("create_shift_swap_request", {
        p_target_employee_id: payload.targetEmployeeId,
        p_requester_date: payload.requesterDate,
        p_target_date: payload.targetDate,
        p_notes: payload.notes || null,
      }),
      15000,
      "Pengajuan tukar shift timeout setelah 15 detik."
    );
    if (res.error) throw res.error;

    const swap = res.data?.swap_request;
    if (swap) {
      state.shiftSwaps.unshift(swap);
    }
    await refreshAllData();
    return swap;
  }

  async function respondShiftSwapRequest(requestId, accept, notes) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui.");
    }
    if (!requestId) throw new Error("ID permohonan tidak valid.");

    const res = await withTimeout(
      state.supabase.rpc("respond_shift_swap_request", {
        p_request_id: requestId,
        p_accept: Boolean(accept),
        p_notes: notes || null,
      }),
      20000,
      "Tanggapan pertukaran shift timeout setelah 20 detik."
    );
    if (res.error) throw res.error;

    await refreshAllData();
    return res.data;
  }

  async function cancelShiftSwapRequest(requestId) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui.");
    }
    const res = await withTimeout(
      state.supabase.rpc("cancel_shift_swap_request", {
        p_request_id: requestId,
      }),
      15000,
      "Pembatalan permohonan timeout."
    );
    if (res.error) throw res.error;

    await refreshAllData();
    return res.data;
  }

  function getMyTodayAttendance(dateString) {
    const u = state.currentUser;
    if (!u) return null;
    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);
    const todayStr = dateString || parts.dateString;

    // 1. Prioritaskan record check in aktif khusus untuk HARI KERJA HARI INI
    const openToday = state.attendance.find(
      (a) => a.employee_id === u.id && a.work_date === todayStr && a.check_in_at && !a.check_out_at
    );
    if (openToday) return openToday;

    // 2. Jika tidak ada yang aktif, kembalikan data absensi hari kerja ini (misal sudah check-out)
    return (
      state.attendance.find(
        (a) => a.employee_id === u.id && a.work_date === todayStr
      ) || null
    );
  }

  function getMyStalePastAttendance(dateString) {
    const u = state.currentUser;
    if (!u) return null;
    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);
    const todayStr = dateString || parts.dateString;
    return (
      state.attendance.find(
        (a) => a.employee_id === u.id && a.work_date < todayStr && a.check_in_at && !a.check_out_at
      ) || null
    );
  }

  async function autoCloseExpiredAttendances() {
    if (!state.supabase) return null;
    try {
      const res = await state.supabase.rpc("auto_close_expired_attendances");
      return res.data;
    } catch {
      return null;
    }
  }

  function getShiftTimingInfo(myToday, myShift, timezone) {
    if (!myToday || !myShift) return null;
    const tz = timezone || state.settings.operational_timezone || "Asia/Makassar";
    const now = getServerNow();
    const parts = getTimePartsInTimezone(now, tz);

    const [startH, startM] = String(myShift.start_time || "07:00").split(":").map(Number);
    const [endH, endM] = String(myShift.end_time || "15:00").split(":").map(Number);

    const shiftStartMins = (startH || 0) * 60 + (startM || 0);
    let shiftEndMins = (endH || 0) * 60 + (endM || 0);

    const currentMins = parts.hour * 60 + parts.minute;

    if (myShift.crosses_midnight || shiftEndMins <= shiftStartMins) {
      shiftEndMins += 1440;
    }

    let effectiveCurrMins = currentMins;
    if (myShift.crosses_midnight && currentMins < shiftStartMins) {
      effectiveCurrMins += 1440;
    }

    const diffToEndMins = shiftEndMins - effectiveCurrMins;

    const checkInDate = new Date(myToday.check_in_at);
    const elapsedMs = Math.max(0, now.getTime() - checkInDate.getTime());
    const elapsedMins = Math.floor(elapsedMs / 60000);

    const isShiftEnded = diffToEndMins <= 0;
    const isOvertime = isShiftEnded || elapsedMins >= 480;

    const endHStr = String(endH).padStart(2, "0");
    const endMStr = String(endM).padStart(2, "0");

    return {
      shiftStartMins,
      shiftEndMins,
      currentMins,
      diffToEndMins,
      elapsedMins,
      isShiftEnded,
      isOvertime,
      formattedShiftEnd: `${endHStr}:${endMStr}`,
      shiftName: myShift.name || "Shift",
    };
  }

  function getOutletForUser(user) {
    const u = user || state.currentUser;
    if (!u) return state.outlets[0] || null;
    return state.outlets.find((o) => o.id === u.outlet_id) || state.outlets[0] || null;
  }

  async function syncDutyLiveLocation(lat, lng, accuracy, distanceMeters, status) {
    if (!state.supabase || !state.currentUser) return null;
    try {
      const res = await state.supabase.rpc("sync_duty_live_location", {
        p_latitude: typeof lat === "number" ? lat : null,
        p_longitude: typeof lng === "number" ? lng : null,
        p_accuracy: typeof accuracy === "number" ? accuracy : null,
        p_distance_meters: typeof distanceMeters === "number" ? distanceMeters : null,
        p_status: status || "inside",
      });
      return res.data;
    } catch (err) {
      console.warn("Sync duty live location error:", err?.message || err);
      return null;
    }
  }

  // ==========================================================================
  // OPERASIONAL KAFE SUKA LATTE: CHECKLIST, LOGBOOK, ANNOUNCEMENTS, LEAVES, WA DIGEST
  // ==========================================================================

  function getSopTemplate(department, checklistType) {
    const dept = department === "kitchen" ? "kitchen" : "cafe";
    const type = checklistType === "closing" ? "closing" : "opening";
    const tpls = state.sopTemplates || DEFAULT_SOP_TEMPLATES;
    const items = tpls?.[dept]?.[type];
    if (Array.isArray(items) && items.length > 0) return items;
    return DEFAULT_SOP_TEMPLATES[dept][type];
  }

  async function saveSopTemplates(templates) {
    if (!state.supabase || !isManager()) {
      throw new Error("Hanya admin atau manajer yang berwenang mengubah template SOP.");
    }
    const { data, error } = await state.supabase.rpc("save_sop_templates", {
      p_templates: templates,
    });
    if (error) {
      // Fallback direct update jika RPC belum termuat
      const upRes = await state.supabase.from("system_settings").upsert({
        key: "sop_templates",
        value: templates,
        updated_by: state.currentUser.id,
        updated_at: new Date().toISOString(),
      });
      if (upRes.error) throw upRes.error;
    }
    state.sopTemplates = templates;
    await refreshAllData();
    return templates;
  }

  async function submitShiftChecklist(payload) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui.");
    }
    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);
    const u = state.currentUser;
    const outletId = payload.outletId || u.outlet_id || state.outlets[0]?.id;
    const workDate = payload.workDate || parts.dateString;
    const shiftId = payload.shiftId || u.shift_id || state.shifts[0]?.id;
    const department = payload.department === "kitchen" ? "kitchen" : "cafe";
    const checklistType = payload.checklistType === "closing" ? "closing" : "opening";
    const items = payload.items || [];
    const notes = payload.notes || null;
    const checklistId = payload.checklistId;

    let res;
    if (checklistId) {
      res = await withTimeout(
        state.supabase
          .from("shift_checklists")
          .update({
            department: department,
            checklist_type: checklistType,
            items: items,
            notes: notes,
            updated_at: new Date().toISOString(),
          })
          .eq("id", checklistId)
          .select()
          .single(),
        15000,
        "Pembaruan checklist SOP timeout."
      );
    } else {
      res = await withTimeout(
        state.supabase
          .from("shift_checklists")
          .insert({
            outlet_id: outletId,
            work_date: workDate,
            shift_id: shiftId,
            department: department,
            checklist_type: checklistType,
            submitted_by: u.id,
            submitted_by_name: u.full_name,
            items: items,
            notes: notes,
          })
          .select()
          .single(),
        15000,
        "Penyimpanan checklist SOP kafe timeout."
      );
    }

    if (res.error) throw res.error;
    await refreshAllData();
    return res.data;
  }

  async function createShiftLogbook(payload) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif.");
    }
    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);
    const u = state.currentUser;
    const outletId = payload.outletId || u.outlet_id || state.outlets[0]?.id;
    const workDate = payload.workDate || parts.dateString;
    const shiftId = payload.shiftId || u.shift_id || state.shifts[0]?.id;

    const { data, error } = await withTimeout(
      state.supabase
        .from("shift_logbooks")
        .insert({
          outlet_id: outletId,
          work_date: workDate,
          shift_id: shiftId,
          author_id: u.id,
          author_name: u.full_name,
          category: payload.category || "umum",
          title: payload.title || "Catatan Handover",
          message: payload.message,
          priority: payload.priority || "normal",
        })
        .select()
        .single(),
      15000,
      "Penyimpanan catatan handover timeout."
    );
    if (error) throw error;
    await refreshAllData();
    return data;
  }

  async function resolveShiftLogbook(logbookId) {
    if (!state.supabase || !isApprovedUser()) throw new Error("Sesi tidak aktif.");
    const { error } = await state.supabase
      .from("shift_logbooks")
      .update({ is_resolved: true })
      .eq("id", logbookId);
    if (error) throw error;
    await refreshAllData();
  }

  async function createAnnouncement(payload) {
    if (!state.supabase || !isManager()) {
      throw new Error("Hanya Admin atau Manager yang dapat membuat pengumuman.");
    }
    const u = state.currentUser;
    const { data, error } = await withTimeout(
      state.supabase
        .from("announcements")
        .insert({
          outlet_id: payload.outletId || u.outlet_id || null,
          author_id: u.id,
          author_name: u.full_name,
          title: payload.title,
          content: payload.content,
          badge_tag: payload.badgeTag || "Pengumuman",
          priority: payload.priority || "info",
          is_pinned: Boolean(payload.isPinned),
        })
        .select()
        .single(),
      15000,
      "Pembuatan pengumuman timeout."
    );
    if (error) throw error;
    await refreshAllData();
    return data;
  }

  async function deleteAnnouncement(announcementId) {
    if (!state.supabase || !isManager()) {
      throw new Error("Hanya Admin atau Manager yang dapat menghapus pengumuman.");
    }
    const { error } = await state.supabase
      .from("announcements")
      .delete()
      .eq("id", announcementId);
    if (error) throw error;
    await refreshAllData();
  }

  async function requestLeave(payload) {
    if (!state.supabase || !isApprovedUser()) {
      throw new Error("Sesi Anda tidak aktif atau belum disetujui.");
    }
    const u = state.currentUser;
    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);

    let storagePath = null;
    if (payload.attachmentDataUrl) {
      const rand = Math.random().toString(36).substring(2, 10);
      storagePath = `SUKA-LATTE-ATTENDANCE/attendance-photos/${parts.archiveFolderLabel}/${u.id}/${Date.now()}-leave-letter-${rand}.jpg`;
      const blob = dataUrlToBlob(payload.attachmentDataUrl);
      const { error: upErr } = await state.supabase.storage
        .from(state.storageBucket)
        .upload(storagePath, blob, {
          contentType: "image/jpeg",
          upsert: false,
        });
      if (upErr) {
        console.warn("Upload surat dokter warning:", upErr.message);
      }
    }

    const res = await withTimeout(
      state.supabase.rpc("request_leave", {
        p_type: payload.type,
        p_date_start: payload.dateStart,
        p_date_end: payload.dateEnd,
        p_title: payload.title || `Pengajuan ${payload.type.toUpperCase()}`,
        p_reason: payload.reason || "-",
        p_attachment_path: storagePath,
      }),
      18000,
      "Pengajuan izin timeout setelah 18 detik."
    );
    if (res.error) throw res.error;
    await refreshAllData();
    return res.data;
  }

  async function reviewLeaveRequest(leaveId, approved, notes) {
    if (!state.supabase || !isManager()) {
      throw new Error("Hanya Admin yang dapat meninjau permohonan izin.");
    }
    const res = await withTimeout(
      state.supabase.rpc("review_leave_request", {
        p_leave_id: leaveId,
        p_approved: Boolean(approved),
        p_notes: notes || null,
      }),
      18000,
      "Verifikasi permohonan izin timeout."
    );
    if (res.error) throw res.error;
    await refreshAllData();
    return res.data;
  }

  function generateWhatsAppDailyDigest(dateString) {
    const tz = state.settings.operational_timezone || "Asia/Makassar";
    const parts = getTimePartsInTimezone(getServerNow(), tz);
    const targetDate = dateString || parts.dateString;
    const outlet = state.outlets.find((o) => o.id === state.currentUser?.outlet_id) || state.outlets[0] || { name: "Suka Latte Coffee & Space" };

    const atts = (state.attendance || []).filter((a) => a.work_date === targetDate);
    const approvedEmployees = (state.profiles || []).filter((p) => p.status === "active" && p.role === "member");
    const leavesToday = (state.holidaysAndLeaves || []).filter(
      (h) => h.status === "approved" && h.date_start <= targetDate && h.date_end >= targetDate
    );

    const totalHadir = atts.filter((a) => a.check_in_at).length;
    const totalCheckOut = atts.filter((a) => a.check_out_at).length;
    const onDutyNow = atts.filter((a) => a.check_in_at && !a.check_out_at).length;
    const terlambatList = atts.filter((a) => a.late_minutes && a.late_minutes > 0);
    const radiusViolations = atts.filter((a) => a.live_status === "outside");

    const chkToday = (state.shiftChecklists || []).filter((c) => c.work_date === targetDate);
    const cafeOpening = chkToday.find((c) => (c.department || "cafe") === "cafe" && c.checklist_type === "opening");
    const cafeClosing = chkToday.find((c) => (c.department || "cafe") === "cafe" && c.checklist_type === "closing");
    const kitchenOpening = chkToday.find((c) => c.department === "kitchen" && c.checklist_type === "opening");
    const kitchenClosing = chkToday.find((c) => c.department === "kitchen" && c.checklist_type === "closing");
    const logsToday = (state.shiftLogbooks || []).filter((l) => l.work_date === targetDate);

    let text = `☕ *RINGKASAN OPERASIONAL SUKA LATTE*\n`;
    text += `📅 *Tanggal:* ${targetDate}\n`;
    text += `🏢 *Outlet:* ${outlet.name}\n`;
    text += `🕒 *Dibuat:* ${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")} WITA\n\n`;

    text += `👥 *STATUS KEHADIRAN (${approvedEmployees.length} Staf Terdaftar):*\n`;
    text += `✅ Total Hadir: *${totalHadir} orang* (Check Out: ${totalCheckOut}, Sedang Tugas: ${onDutyNow})\n`;
    if (terlambatList.length > 0) {
      const listNames = terlambatList.map((a) => `${a.employee?.full_name || "Staf"} (+${a.late_minutes}m)`).join(", ");
      text += `⚠️ Terlambat: *${terlambatList.length} orang* (${listNames})\n`;
    } else {
      text += `✨ Terlambat: *0 orang (Tepat Waktu 100%)*\n`;
    }
    if (leavesToday.length > 0) {
      const leaveNames = leavesToday.map((l) => `${l.applicant_name || l.title} (${l.type.toUpperCase()})`).join(", ");
      text += `🏥 Izin / Sakit Disetujui: *${leavesToday.length} orang* (${leaveNames})\n`;
    } else {
      text += `🏥 Izin / Sakit: *0 orang*\n`;
    }

    text += `\n📍 *MONITORING GEOFENCE KAFE:*\n`;
    if (radiusViolations.length > 0) {
      const outNames = radiusViolations.map((a) => `${a.employee?.full_name || "Staf"} (${Math.round(a.live_distance_meters || 0)}m)`).join(", ");
      text += `🚨 Peringatan Luar Radius: *${radiusViolations.length} staf* (${outNames})\n`;
    } else {
      text += `🛡️ Status Radius: *Aman di Dalam Area Kafe (0 Pelanggaran)*\n`;
    }

    text += `\n📋 *SOP OPERASIONAL KAFE & KITCHEN:*\n`;
    text += `☕ *SOP Kafe (Bar):* Opening: ${cafeOpening ? `✓ Selesai (${cafeOpening.submitted_by_name})` : `⏳ Belum`} | Closing: ${cafeClosing ? `✓ Selesai (${cafeClosing.submitted_by_name})` : `⏳ Belum`}\n`;
    text += `🍳 *SOP Kitchen (Dapur):* Opening: ${kitchenOpening ? `✓ Selesai (${kitchenOpening.submitted_by_name})` : `⏳ Belum`} | Closing: ${kitchenClosing ? `✓ Selesai (${kitchenClosing.submitted_by_name})` : `⏳ Belum`}\n`;

    if (logsToday.length > 0) {
      text += `\n📝 *LOGBOOK HANDOVER ANTAR SHIFT (${logsToday.length}):*\n`;
      logsToday.slice(0, 4).forEach((l, idx) => {
        text += `${idx + 1}. [${l.category.toUpperCase()}] "${l.message}" - _${l.author_name}_\n`;
      });
    }

    text += `\n_Dihasilkan otomatis oleh Sistem Presensi Suka Latte_`;
    return text;
  }

  window.SukaCore = {
    state,
    DEFAULT_SETTINGS,
    escapeHtml,
    calculateDistanceMeters,
    getTimePartsInTimezone,
    formatOperationalDateTime,
    formatDurationMinutes,
    getStatusBadgeHtml,
    withTimeout,
    saveCloudCredentials,
    clearCloudCredentials,
    downloadConfigJsFile,
    getServerNow,
    isApprovedUser,
    isSuperAdmin,
    isAdmin,
    isManager,
    isMemberOnly,
    assertManagerAccess,
    assertSuperAdminAccess,
    logSecurityEvent,
    initializeApp,
    refreshAllData,
    ensureSignedUrlsForAttendance,
    getSignedPhotoUrl,
    fetchMissingProfile,
    signInWithGoogle,
    sendEmailMagicLink,
    verifyEmailOtpCode,
    resetBrowserAuthAndReload,
    signOut,
    getAutoRecommendedShift,
    getEffectiveCheckInShift,
    selectMyActiveShift,
    switchMyTodayShift,
    changeEmployeeRoleFast,
    canDeleteEmployee,
    deleteEmployeeAccount,
    canDeleteAttendance,
    deleteAttendanceRecord,
    clearAllTrialAttendance,
    getScheduleForDate,
    getSchedulesForRange,
    saveWorkSchedule,
    deleteWorkSchedule,
    bulkSaveWeeklySchedule,
    bulkSaveMonthlySchedule,
    uploadPrivateSelfieAndSubmit,
    registerFaceId,
    adaptiveRefineFaceId,
    resetFaceId,
    createShiftSwapRequest,
    respondShiftSwapRequest,
    cancelShiftSwapRequest,
    getMyTodayAttendance,
    getMyStalePastAttendance,
    autoCloseExpiredAttendances,
    getShiftTimingInfo,
    getOutletForUser,
    syncDutyLiveLocation,
    submitShiftChecklist,
    getSopTemplate,
    saveSopTemplates,
    DEFAULT_SOP_TEMPLATES,
    createShiftLogbook,
    resolveShiftLogbook,
    createAnnouncement,
    deleteAnnouncement,
    requestLeave,
    reviewLeaveRequest,
    generateWhatsAppDailyDigest,
  };
})();
