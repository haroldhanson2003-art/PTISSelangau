/**
 * PTIS · Backend Google Sheets (Google Apps Script)
 * ------------------------------------------------------------------
 * Cara guna ringkas:
 *   1. Buat Google Sheet baharu.
 *   2. Extensions → Apps Script, tampal fail ini, simpan.
 *   3. (Pilihan) Tetapkan TOKEN — penyaring laju awam, BUKAN rahsia — di bawah.
 *   4. Jalankan fungsi `setup` sekali (benarkan akses).
 *   5. Deploy → New deployment → Web app
 *        Execute as        : Me
 *        Who has access    : Anyone
 *   6. Salin URL /exec ke Tetapan aplikasi PTIS (dan TOKEN jika digunakan).
 *
 * Nota keselamatan:
 *   - TOKEN di bawah BUKAN rahsia. Nilai yang sama dihantar kepada setiap pelayar
 *     melalui config.js, jadi sesiapa yang membuka laman boleh membacanya. Ia
 *     hanya penyaring laju untuk membuang permintaan rawak — bukan kawalan akses.
 *   - Pagar sebenar ialah pengesahan Google ID token (GOOGLE_CLIENT_ID) dan
 *     resolusi peranan di pelayan: domain sah + tab Users. Jangan sekali-kali
 *     bergantung pada TOKEN untuk kerahsiaan atau kebenaran.
 *   - Jika Web App dikongsi "Anyone", sesiapa yang mengetahui URL boleh mencuba
 *     API, tetapi hanya akaun yang lulus pengesahan Google dan mempunyai peranan
 *     dalam tab Users boleh membaca/menulis data.
 */

const TOKEN = 'b914f006e8c8ae1fddceb3cc8ff5b98492b3125f3340c7865902398f0ad861a4'; // Penyaring laju API awam (mesti sama dengan apiToken dalam config.js). BUKAN rahsia.
const GOOGLE_CLIENT_ID = '346159590656-fa4em1muc12vn2t7j4af8m5vpfo98op3.apps.googleusercontent.com'; // OAuth Client ID (Web application). Kosong = semua permintaan ditolak (tiada pengesahan boleh dibuat).
const ALLOWED_DOMAINS = ['moe.gov.my', 'moe-dl.edu.my']; // Mesti sama dengan allowedDomains dalam config.js
const TIMEZONE = Session.getScriptTimeZone();

// Pengesahan pelayan WAJIB dan ini nilai yang disemak masuk. Jangan matikannya
// dengan menyunting pemalar ini: satu-satunya jalan keluar (kecemasan) ialah
// Script Property PTIS_AUTH_DISABLED = true, dan setiap permintaan yang
// melaluinya akan mencatat amaran kuat dalam log.
const AUTH_ENFORCED = true;
const AUTH_DISABLED_PROPERTY = 'PTIS_AUTH_DISABLED';

/* =====================================================================
 * Peranan & data peribadi
 * ---------------------------------------------------------------------
 * Peranan ditentukan DI PELAYAN sahaja. Klien tidak pernah menghantar
 * peranan; ia hanya menerima keputusan melalui tindakan `whoami`.
 *
 *   admin  — semua modul, data peribadi, sandaran & pemulihan, setup
 *   ahli   — semua modul kecuali data peribadi (hanya jika diberi pentadbir)
 *   viewer — baca sahaja (LALAI untuk setiap akaun baharu)
 *
 * Pendaftaran pengguna: tab `Users` dalam hamparan yang sama.
 *   email | role | name | active
 * E-mel dalam ADMIN_EMAILS sentiasa pentadbir walaupun tiada dalam tab.
 * Akaun domain sah yang TIADA dalam tab Users bermula sebagai viewer; hanya
 * pentadbir, dengan menambah orang itu ke tab Users, boleh memberi ahli/admin.
 * Baris dengan active = FALSE/TIDAK/0 ditolak sepenuhnya.
 * ===================================================================== */
const ADMIN_EMAILS = ['haroldhanson@moe.gov.my'];
const USERS_SHEET = 'Users';
const USER_HEADERS = ['email', 'role', 'name', 'active'];
const ROLES = ['admin', 'ahli', 'viewer'];
// Peranan paling rendah: digunakan untuk akaun domain sah yang tidak disenaraikan
// dalam tab Users dan untuk baris Users yang peranannya tidak lengkap. Setiap
// pendaftaran baharu adalah baca sahaja sehingga pentadbir memberi akses tulis.
const DEFAULT_ROLE = 'viewer';
const SETTINGS_SHEET = 'Settings';
const OFFICIAL_EMAIL_KEY = 'officialEmail';

// Medan yang dipadamkan di pelayan untuk bukan pentadbir. Menyembunyikannya
// di UI sahaja bukan kawalan akses.
const PERSONAL_FIELDS = {
  Pasukan: ['noKadPengenalan', 'noTelefon', 'emel', 'alamat']
};

// Medan hubungan Organisasi: hanya untuk viewer (baca sahaja) disembunyikan.
// Ahli dan pentadbir masih melihatnya, jadi ia TIDAK boleh masuk PERSONAL_FIELDS
// (yang terikat kepada canSeePersonal_ untuk semua bukan pentadbir).
const VIEWER_HIDDEN_FIELDS = {
  Organisasi: ['noTelefon', 'emel']
};

// Sandaran & pemulihan (fail JSON dalam Drive).
const BACKUP_FOLDER = 'PTIS Sandaran';
const BACKUP_PREFIX = 'ptis-sandaran-';
const RESTORE_MAX_ROWS = 5000;
const APP_VERSION = '2.5.11';
const SHEET_ALIASES = {
  pergerakan: 'Pergerakan',
  kunjungbantu: 'KunjungBantu',
  peralatan: 'Peralatan',
  kontrak: 'Kontrak',
  organisasi: 'Organisasi',
  pasukan: 'Pasukan',
  sekolah: 'Sekolah'
};

// Nama tindakan camelCase daripada klien diterima juga (dipadankan selepas
// toLowerCase, jadi `usersList` menjadi `userslist`).
const ACTION_ALIASES = {
  userslist: 'users_list',
  usersupsert: 'users_upsert',
  schoolsupsert: 'schools_upsert',
  configget: 'config_get',
  configset: 'config_set'
};

// Pautan SCST dijana automatik apabila pentadbir tidak mengisi scstUrl.
const SCST_BASE_URL = 'https://v4.dtpcare.com/modul/scst/index.php?k=';

const SHEETS = {
  Pergerakan: [
    'id', 'tarikh', 'masa', 'sekolah', 'kodSekolah', 'daerah', 'jenisPergerakan',
    'anggota', 'lokasi', 'tujuan', 'status', 'catatan', 'lampiran', 'createdAt', 'updatedAt'
  ],
  KunjungBantu: [
    'id', 'tarikh', 'sekolah', 'kodSekolah', 'daerah', 'pengetua', 'anggota', 'tujuan',
    'dapatan', 'cadangan', 'status', 'lampiran', 'createdAt', 'updatedAt'
  ],
  Peralatan: [
    'id', 'sekolah', 'kodSekolah', 'daerah', 'fasa', 'jenisPeralatan', 'jenama', 'model',
    'bilangan', 'noSiri', 'tarikhPerolehan', 'keadaan', 'lokasi', 'vendor', 'catatan', 'createdAt', 'updatedAt'
  ],
  Kontrak: [
    'id', 'kategori', 'fasa', 'scope', 'vendor', 'contractNo', 'start', 'end', 'duration',
    'status', 'coverage', 'lampiran', 'createdAt', 'updatedAt'
  ],
  Organisasi: [
    'id', 'nama', 'jawatan', 'sekolah', 'kodSekolah', 'daerah', 'noTelefon', 'emel', 'urutan',
    'catatan', 'createdAt', 'updatedAt'
  ],
  Pasukan: [
    'id', 'nama', 'noKadPengenalan', 'jawatan', 'bidang', 'sekolah', 'kodSekolah',
    'daerah', 'noTelefon', 'emel', 'alamat', 'tarikhLantikan', 'status', 'catatan',
    'createdAt', 'updatedAt'
  ],
  Sekolah: [
    'id', 'kodSekolah', 'namaSekolah', 'daerah', 'scstUrl', 'active', 'createdAt', 'updatedAt'
  ],
  // Nilai konfigurasi yang mesti sama untuk semua pengguna (cth. e-mel rasmi).
  // Dibaca oleh config_get, ditulis oleh config_set (pentadbir sahaja).
  Settings: ['key', 'value', 'updatedAt']
};

const NUMBER_FIELDS = ['urutan', 'bilangan', 'duration'];

const UPLOAD_FOLDER = 'PTIS Lampiran';
const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_MIME = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
];

/* =====================================================================
 * Titik masuk Web App
 * ===================================================================== */

function doGet(e) {
  const params = (e && e.parameter) || {};
  return handleRequest({
    action: params.action || 'ping',
    token: params.token || '',
    session: params.session || '',
    sheet: params.sheet || '',
    id: params.id || '',
    record: null
  });
}

function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonResponse_({ ok: false, error: 'Format JSON tidak sah.' });
  }
  return handleRequest(body);
}

function handleRequest(req) {
  try {
    const rawAction = String(req.action || 'ping').toLowerCase();
    const action = ACTION_ALIASES[rawAction] || rawAction;

    // Penyaring laju sahaja: TOKEN dihantar dalam config.js kepada setiap
    // pelayar, jadi ia BUKAN rahsia. Pagar sebenar ialah verifyUser_ di bawah.
    if (TOKEN && String(req.token || '') !== TOKEN) {
      return jsonResponse_({ ok: false, code: 'TOKEN_INVALID', error: 'Token API tidak sah. Semak Tetapan aplikasi.' });
    }

    // Peranan hanya datang daripada pelayan: domain sah + tab Users.
    // Pengesahan aktif secara lalai; ia hanya boleh dimatikan melalui Script
    // Property PTIS_AUTH_DISABLED (lihat authEnforced_).
    const authEnforced = authEnforced_();
    const user = (authEnforced && action !== 'ping')
      ? verifyUser_(req.session)
      : { email: '', role: 'admin' };

    if (action === 'whoami') {
      return jsonResponse_({
        ok: true,
        data: {
          email: user.email,
          role: user.role,
          canWrite: canWrite_(user),
          personalFields: PERSONAL_FIELDS.Pasukan || []
        }
      });
    }

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        data: {
          app: 'PTIS',
          version: APP_VERSION,
          time: new Date().toISOString(),
          tokenRequired: Boolean(TOKEN),
          authEnforced: authEnforced
        }
      });
    }

    if (action === 'setup') {
      assertAdmin_(user);
      setup();
      return jsonResponse_({ ok: true, data: { sheets: Object.keys(SHEETS), users: USERS_SHEET } });
    }

    if (action === 'bootstrap') {
      const out = {};
      Object.keys(SHEETS).forEach(function (name) {
        out[name] = readSheet_(name, user.role);
      });
      return jsonResponse_({ ok: true, data: out });
    }

    if (action === 'list') {
      const name = requireSheetName_(req.sheet);
      return jsonResponse_({ ok: true, data: readSheet_(name, user.role) });
    }

    if (action === 'create') {
      assertCanWrite_(user);
      const name = requireSheetName_(req.sheet);
      return withLock_(function () {
        const record = createRecord_(name, req.record || {}, user.role);
        return jsonResponse_({ ok: true, data: record });
      });
    }

    if (action === 'update') {
      assertCanWrite_(user);
      const name = requireSheetName_(req.sheet);
      const id = String(req.id || '');
      if (!id) throw new Error('ID rekod diperlukan.');
      return withLock_(function () {
        const record = updateRecord_(name, id, req.record || {}, user.role);
        return jsonResponse_({ ok: true, data: record });
      });
    }

    if (action === 'delete') {
      assertCanWrite_(user);
      const name = requireSheetName_(req.sheet);
      const id = String(req.id || '');
      if (!id) throw new Error('ID rekod diperlukan.');
      return withLock_(function () {
        deleteRecord_(name, id);
        return jsonResponse_({ ok: true, data: { id: id, deleted: true } });
      });
    }

    if (action === 'upload') {
      assertCanWrite_(user);
      return jsonResponse_({ ok: true, data: uploadFile_(req) });
    }

    // Pengurusan pentadbir: senarai & upsert pengguna (tab Users) dan sekolah.
    if (action === 'users_list') {
      return jsonResponse_({ ok: true, data: usersList_(user) });
    }

    if (action === 'users_upsert') {
      return jsonResponse_({ ok: true, data: upsertUser_(req.record || req, user) });
    }

    if (action === 'schools_upsert') {
      return jsonResponse_({ ok: true, data: upsertSchool_(req.record || req, user) });
    }

    // Konfigurasi aplikasi (tab Settings). config_get terbuka kepada SEMUA
    // peranan yang telah disahkan (nilai ini awam dan mesti sama untuk semua
    // orang); config_set pentadbir sahaja.
    if (action === 'config_get') {
      return jsonResponse_({ ok: true, data: configGet_() });
    }

    if (action === 'config_set') {
      return jsonResponse_({ ok: true, data: configSet_(req, user) });
    }

    // Sandaran & pemulihan: pentadbir sahaja.
    if (action === 'backup') {
      return jsonResponse_({ ok: true, data: backupData_(user) });
    }

    if (action === 'backups') {
      return jsonResponse_({ ok: true, data: listBackups_(user) });
    }

    if (action === 'restore') {
      return jsonResponse_({ ok: true, data: restoreData_(req, user) });
    }

    throw new Error('Tindakan tidak dikenali: ' + action);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      code: (err && err.code) ? err.code : 'ERROR',
      error: (err && err.message) ? err.message : String(err)
    });
  }
}

/* =====================================================================
 * Setup
 * ===================================================================== */

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    ensureHeaders_(sheet, name);
  });
  ensureUsersSheet_(ss);
  return 'Setup selesai. ' + Object.keys(SHEETS).length + ' tab data dan tab ' + USERS_SHEET + ' tersedia.';
}

// Tab Users: pengurusan peranan. Tiada e-mel disemai secara automatik selain
// ADMIN_EMAILS dalam kod, supaya pemasangan baharu tidak mendedahkan data.
function ensureUsersSheet_(ss) {
  const book = ss || SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(USERS_SHEET);
  if (!sheet) sheet = book.insertSheet(USERS_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, USER_HEADERS.length).setValues([USER_HEADERS]);
  }
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, USER_HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#0b0d10')
    .setFontColor('#ffffff');
  sheet.setColumnWidth(1, 280);
  sheet.setColumnWidth(2, 100);
  sheet.setColumnWidth(3, 200);
  sheet.setColumnWidth(4, 90);
  return sheet;
}

function ensureHeaders_(sheet, name) {
  const expected = SHEETS[name];
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const current = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function (v) { return String(v || '').trim(); })
    .filter(function (v) { return v !== ''; });

  if (!current.length) {
    sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
  } else {
    const missing = expected.filter(function (h) { return current.indexOf(h) < 0; });
    if (missing.length) {
      sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
    }
  }

  const headers = getHeaders_(sheet);
  headers.forEach(function (header, index) {
    if (!header) return;
    const col = index + 1;
    if (NUMBER_FIELDS.indexOf(header) >= 0) {
      sheet.getRange(2, col, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('0.##');
    } else {
      sheet.getRange(2, col, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    }
    sheet.setColumnWidth(col, header === 'id' ? 120 : 170);
  });

  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, Math.max(headers.length, 1))
    .setFontWeight('bold')
    .setBackground('#0b0d10')
    .setFontColor('#ffffff');
}

/* =====================================================================
 * Pentadbir: pengguna (tab Users) & sekolah (tab Sekolah)
 * ---------------------------------------------------------------------
 * Kedua-dua tindakan ini pentadbir sahaja. Tab Users disunting terus
 * (bukan melalui createRecord_) kerana kunci semula jadinya ialah e-mel,
 * dan tab Sekolah dikunci pada kodSekolah supaya import berulang tidak
 * mencipta baris pendua.
 * ===================================================================== */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GUARD_LAST_ADMIN = 'Tidak boleh menyahaktifkan atau menurunkan pentadbir aktif terakhir.';

function normalizeEmail_(value) {
  return String(value === null || value === undefined ? '' : value).trim().toLowerCase();
}

function isEmail_(value) {
  return EMAIL_PATTERN.test(String(value || ''));
}

// Sama dengan peraturan resolveRole_: kosong = aktif, nilai negatif = tidak aktif.
function isActiveValue_(value) {
  if (typeof value === 'boolean') return value;
  if (value === null || value === undefined) return true;
  const text = String(value).trim().toLowerCase();
  if (!text) return true;
  return ['false', 'tidak', 'no', '0', 'x'].indexOf(text) < 0;
}

function normalizeRole_(value) {
  const role = String(value === null || value === undefined ? '' : value).trim().toLowerCase();
  return ROLES.indexOf(role) >= 0 ? role : DEFAULT_ROLE;
}

// Buang medan tambahan: klien hanya menerima empat medan yang dijangka.
function publicUser_(email, role, name, active) {
  return {
    email: normalizeEmail_(email),
    role: normalizeRole_(role),
    name: String(name === null || name === undefined ? '' : name).trim(),
    active: isActiveValue_(active)
  };
}

function usersList_(user) {
  assertAdmin_(user);
  return readUsers_().map(function (row) {
    return publicUser_(row.email, row.role, row.name, row.active);
  });
}

// Adakah pentadbir aktif lain wujud (tab Users atau ADMIN_EMAILS)? Digunakan
// sebelum menurunkan/menyahaktifkan pentadbir supaya sistem tidak terkunci.
function hasOtherActiveAdmin_(email) {
  const target = normalizeEmail_(email);
  const fromCode = (ADMIN_EMAILS || []).map(normalizeEmail_).filter(function (e) {
    return e && e !== target;
  });
  if (fromCode.length) return true;

  let sheet;
  try {
    sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(USERS_SHEET);
  } catch (e) {
    return false;
  }
  if (!sheet || sheet.getLastRow() < 2) return false;

  const headers = getHeaders_(sheet);
  const emailCol = headers.indexOf('email');
  const roleCol = headers.indexOf('role');
  const activeCol = headers.indexOf('active');
  if (emailCol < 0 || roleCol < 0 || activeCol < 0) return false;

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const rowEmail = normalizeEmail_(values[i][emailCol]);
    if (!rowEmail || rowEmail === target) continue;
    const rowRole = String(values[i][roleCol] || '').trim().toLowerCase();
    if (rowRole === 'admin' && isActiveValue_(values[i][activeCol])) return true;
  }
  return false;
}

function upsertUser_(input, user) {
  assertAdmin_(user);
  const source = (input && typeof input === 'object') ? input : {};

  return withLock_(function () {
    const email = normalizeEmail_(source.email);
    if (!isEmail_(email)) throw new Error('E-mel tidak sah.');

    const role = String(source.role === null || source.role === undefined ? '' : source.role).trim().toLowerCase();
    if (ROLES.indexOf(role) < 0) throw new Error('Peranan tidak sah. Gunakan admin, ahli atau viewer.');

    const name = (source.name === null || source.name === undefined) ? '' : String(source.name).trim();
    const active = isActiveValue_(source.active === undefined || source.active === null ? true : source.active);

    const sheet = ensureUsersSheet_();
    const headers = getHeaders_(sheet);
    const emailCol = headers.indexOf('email');
    if (emailCol < 0) throw new Error('Lajur e-mel tiada dalam tab ' + USERS_SHEET + '.');

    const lastRow = sheet.getLastRow();
    let rowIndex = -1;
    let old = null;
    if (lastRow >= 2) {
      const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
      for (let i = 0; i < values.length; i++) {
        if (normalizeEmail_(values[i][emailCol]) !== email) continue;
        rowIndex = i + 2;
        old = {};
        headers.forEach(function (header, j) {
          if (!header) return;
          let value = values[i][j];
          if (value instanceof Date) value = formatCellDate_(value, header);
          else if (typeof value === 'string') value = value.replace(/^'/, '');
          old[header] = value;
        });
        break;
      }
    }

    // Pengawal pentadbir terakhir: hanya relevan apabila baris sedia ada
    // memang pentadbir aktif dan tindakan ini menurunkannya.
    const wasActiveAdmin = !!old && isActiveValue_(old.active) &&
      String(old.role || '').trim().toLowerCase() === 'admin';
    const staysActiveAdmin = active && role === 'admin';
    if (wasActiveAdmin && !staysActiveAdmin && !hasOtherActiveAdmin_(email)) {
      throw new Error(GUARD_LAST_ADMIN);
    }

    const row = headers.map(function (header) {
      if (!header) return '';
      if (header === 'email') return email;
      if (header === 'role') return role;
      if (header === 'name') return name;
      if (header === 'active') return active ? 'TRUE' : 'FALSE';
      return old && old[header] !== undefined ? old[header] : '';
    });

    if (rowIndex > 0) {
      sheet.getRange(rowIndex, 1, 1, headers.length).setValues([row]);
    } else {
      sheet.appendRow(row);
    }

    return publicUser_(email, role, name, active);
  });
}

function upsertSchool_(input, user) {
  assertCanWrite_(user);
  const source = (input && typeof input === 'object') ? input : {};

  return withLock_(function () {
    assertAdmin_(user);

    const kodSekolah = String(source.kodSekolah === null || source.kodSekolah === undefined ? '' : source.kodSekolah)
      .trim().toUpperCase();
    if (!kodSekolah) throw new Error('Kod sekolah diperlukan.');

    const namaSekolah = String(source.namaSekolah === null || source.namaSekolah === undefined ? '' : source.namaSekolah).trim();
    if (!namaSekolah) throw new Error('Nama sekolah diperlukan.');

    const daerahText = String(source.daerah === null || source.daerah === undefined ? '' : source.daerah).trim();
    const daerah = daerahText || 'Selangau';
    const active = isActiveValue_(source.active === undefined || source.active === null ? true : source.active);

    let scstUrl = String(source.scstUrl === null || source.scstUrl === undefined ? '' : source.scstUrl).trim();
    if (!scstUrl) scstUrl = SCST_BASE_URL + encodeURIComponent(kodSekolah);

    const sheet = getSheet_('Sekolah');
    ensureHeaders_(sheet, 'Sekolah');
    const headers = getHeaders_(sheet);
    const kodCol = headers.indexOf('kodSekolah');
    if (kodCol < 0) throw new Error('Lajur kodSekolah tiada dalam tab Sekolah.');

    const now = new Date().toISOString();
    const lastRow = sheet.getLastRow();
    let rowIndex = -1;
    let old = null;
    if (lastRow >= 2) {
      const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
      for (let i = 0; i < values.length; i++) {
        const kod = String(values[i][kodCol] || '').replace(/^'/, '').trim().toUpperCase();
        if (kod !== kodSekolah) continue;
        rowIndex = i + 2;
        old = {};
        headers.forEach(function (header, j) {
          if (!header) return;
          let value = values[i][j];
          if (value instanceof Date) value = formatCellDate_(value, header);
          else if (typeof value === 'string') value = value.replace(/^'/, '');
          old[header] = value;
        });
        break;
      }
    }

    const merged = {};
    headers.forEach(function (header) {
      if (!header) return;
      merged[header] = old && old[header] !== undefined ? old[header] : '';
    });
    merged.id = (old && old.id) ? old.id : Utilities.getUuid();
    merged.createdAt = (old && old.createdAt) ? old.createdAt : now;
    merged.kodSekolah = kodSekolah;
    merged.namaSekolah = namaSekolah;
    merged.daerah = daerah;
    merged.scstUrl = scstUrl;
    merged.active = active ? 'TRUE' : 'FALSE';
    merged.updatedAt = now;

    const row = headers.map(function (header) {
      return header ? serializeCell_(header, merged[header]) : '';
    });

    if (rowIndex > 0) {
      sheet.getRange(rowIndex, 1, 1, headers.length).setValues([row]);
    } else {
      sheet.appendRow(row);
      const appended = sheet.getLastRow();
      headers.forEach(function (header, i) {
        if (!header) return;
        sheet.getRange(appended, i + 1).setNumberFormat('@');
      });
    }

    return {
      id: merged.id,
      kodSekolah: kodSekolah,
      namaSekolah: namaSekolah,
      daerah: daerah,
      scstUrl: scstUrl,
      active: active,
      createdAt: merged.createdAt,
      updatedAt: now
    };
  });
}

/* =====================================================================
 * Konfigurasi pelayan (tab Settings)
 * ---------------------------------------------------------------------
 * Nilai yang mesti sama untuk semua pengguna (cth. e-mel rasmi PTIS)
 * disimpan di pelayan, bukan dalam localStorage setiap pelayar.
 *   key | value | updatedAt
 * ===================================================================== */

function ensureSettingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SETTINGS_SHEET);
  if (!sheet) sheet = ss.insertSheet(SETTINGS_SHEET);
  ensureHeaders_(sheet, SETTINGS_SHEET);
  return sheet;
}

// Baca satu kunci daripada tab Settings. Tiada tab, tiada baris, tiada lajur
// atau sebarang ralat lain = '' (fungsi ini TIDAK PERNAH melontar).
function readSetting_(key) {
  const wanted = String(key === null || key === undefined ? '' : key).trim();
  if (!wanted) return '';

  let sheet;
  try {
    sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET);
  } catch (e) {
    return '';
  }
  if (!sheet) return '';

  try {
    if (sheet.getLastRow() < 2) return '';
    const headers = getHeaders_(sheet);
    const keyCol = headers.indexOf('key');
    const valueCol = headers.indexOf('value');
    if (keyCol < 0 || valueCol < 0) return '';

    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
    for (let i = 0; i < values.length; i++) {
      const cellKey = String(values[i][keyCol] === null || values[i][keyCol] === undefined ? '' : values[i][keyCol])
        .replace(/^'/, '').trim();
      if (cellKey !== wanted) continue;
      let value = values[i][valueCol];
      if (typeof value === 'string') value = value.replace(/^'/, '');
      return String(value === null || value === undefined ? '' : value).trim();
    }
  } catch (e) {
    return '';
  }
  return '';
}

// Semua peranan yang telah disahkan boleh membaca (pengguna tanpa sesi sudah
// ditolak oleh verifyUser_ sebelum sampai ke sini). Tidak pernah melontar.
function configGet_() {
  return { officialEmail: readSetting_(OFFICIAL_EMAIL_KEY) };
}

function configSet_(req, user) {
  assertAdmin_(user);
  const source = (req && typeof req === 'object') ? req : {};
  const record = (source.record && typeof source.record === 'object') ? source.record : null;

  return withLock_(function () {
    // Semak semula di dalam kunci: peranan boleh berubah antara permintaan.
    assertAdmin_(user);

    let raw = source.officialEmail;
    if (raw === undefined || raw === null) raw = record ? record.officialEmail : undefined;

    const value = String(raw === undefined || raw === null ? '' : raw).trim();
    // E-mel kosong dibenarkan (memadam nilai); selain itu mesti sah.
    if (value && !isEmail_(value)) throw new Error('E-mel rasmi tidak sah.');

    const sheet = ensureSettingsSheet_();
    const headers = getHeaders_(sheet);
    const keyCol = headers.indexOf('key');
    const valueCol = headers.indexOf('value');
    if (keyCol < 0 || valueCol < 0) {
      throw new Error('Lajur key/value tiada dalam tab ' + SETTINGS_SHEET + '.');
    }

    const now = new Date().toISOString();
    const lastRow = sheet.getLastRow();
    let rowIndex = -1;
    if (lastRow >= 2) {
      const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
      for (let i = 0; i < values.length; i++) {
        const cellKey = String(values[i][keyCol] === null || values[i][keyCol] === undefined ? '' : values[i][keyCol])
          .replace(/^'/, '').trim();
        if (cellKey !== OFFICIAL_EMAIL_KEY) continue;
        rowIndex = i + 2;
        break;
      }
    }

    const row = headers.map(function (header) {
      if (!header) return '';
      if (header === 'key') return OFFICIAL_EMAIL_KEY;
      if (header === 'value') return serializeCell_(header, value);
      if (header === 'updatedAt') return now;
      return '';
    });

    if (rowIndex > 0) {
      sheet.getRange(rowIndex, 1, 1, headers.length).setValues([row]);
    } else {
      sheet.appendRow(row);
    }

    return { officialEmail: value };
  });
}

/* =====================================================================
 * Baca / tulis rekod
 * ===================================================================== */

function readSheet_(name, role) {
  const sheet = getSheet_(name);
  const headers = getHeaders_(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const hidden = hiddenFields_(name, role);
  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  const records = [];

  values.forEach(function (row) {
    const record = {};
    let empty = true;
    headers.forEach(function (header, i) {
      if (!header) return;
      let value = row[i];
      if (value instanceof Date) {
        value = formatCellDate_(value, header);
      } else if (typeof value === 'string') {
        value = value.replace(/^'/, '');
      }
      record[header] = value;
      if (value !== '' && value !== null && value !== undefined) empty = false;
    });
    if (empty) return;
    if (!record.id) record.id = Utilities.getUuid();
    if (hidden.length) {
      hidden.forEach(function (field) {
        if (Object.prototype.hasOwnProperty.call(record, field)) record[field] = '';
      });
    }
    records.push(record);
  });

  return records;
}

function createRecord_(name, input, role) {
  const sheet = getSheet_(name);
  let headers = getHeaders_(sheet).filter(Boolean);
  const expected = SHEETS[name] || [];
  if (!headers.length || expected.some(function (h) { return headers.indexOf(h) < 0; })) {
    ensureHeaders_(sheet, name);
  }
  headers = getHeaders_(sheet);
  const now = new Date().toISOString();

  // Bukan pentadbir tidak boleh mengisi medan peribadi walaupun menghantarnya.
  const clean = Object.assign({}, input || {});
  if (!canSeePersonal_(role)) {
    hiddenFields_(name, role).forEach(function (field) { delete clean[field]; });
  }

  const record = {};
  headers.forEach(function (header) {
    if (!header) return;
    record[header] = clean[header] !== undefined ? clean[header] : '';
  });
  if (!record.id) record.id = Utilities.getUuid();
  record.createdAt = record.createdAt || now;
  record.updatedAt = now;

  const row = headers.map(function (header) {
    return serializeCell_(header, record[header]);
  });
  sheet.appendRow(row);

  const lastRow = sheet.getLastRow();
  headers.forEach(function (header, i) {
    if (!header) return;
    sheet.getRange(lastRow, i + 1).setNumberFormat(
      NUMBER_FIELDS.indexOf(header) >= 0 ? '0.##' : '@'
    );
  });

  return redactRecord_(name, record, role);
}

function updateRecord_(name, id, input, role) {
  const sheet = getSheet_(name);
  const headers = getHeaders_(sheet);
  const idCol = headers.indexOf('id');
  if (idCol < 0) throw new Error('Lajur id tiada dalam tab ' + name + '.');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error('Rekod tidak dijumpai.');

  const ids = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
  let rowIndex = -1;
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      rowIndex = i + 2;
      break;
    }
  }
  if (rowIndex < 0) throw new Error('Rekod tidak dijumpai atau telah dipadam.');

  const existing = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  const old = {};
  headers.forEach(function (header, i) {
    if (!header) return;
    let v = existing[i];
    if (v instanceof Date) v = formatCellDate_(v, header);
    else if (typeof v === 'string') v = v.replace(/^'/, '');
    old[header] = v;
  });

  // Semakan konflik optimistik: klien menghantar updatedAt yang dilihatnya.
  // Hanya dibandingkan apabila kedua-dua nilai wujud dan tidak kosong.
  const expected = (input && input._expectedUpdatedAt !== undefined && input._expectedUpdatedAt !== null)
    ? String(input._expectedUpdatedAt).trim()
    : '';
  const actual = (old.updatedAt === undefined || old.updatedAt === null) ? '' : String(old.updatedAt).trim();
  if (expected && actual && actual !== expected) {
    const err = new Error('Rekod ini baru sahaja dikemas kini oleh pengguna lain. Sila muat semula sebelum menyunting.');
    err.code = 'CONFLICT';
    throw err;
  }

  // Medan peribadi daripada bukan pentadbir diabaikan: nilai lama dikekalkan
  // (bukan dikosongkan), jadi suntingan biasa tidak memadam data sulit.
  const clean = Object.assign({}, input || {});
  if (!canSeePersonal_(role)) {
    hiddenFields_(name, role).forEach(function (field) { delete clean[field]; });
  }

  const now = new Date().toISOString();
  const merged = {};
  headers.forEach(function (header) {
    if (!header) return;
    if (header === 'id') merged[header] = id;
    else if (header === 'updatedAt') merged[header] = now;
    else if (header === 'createdAt') merged[header] = old.createdAt || now;
    else if (clean[header] !== undefined) merged[header] = clean[header];
    else merged[header] = old[header];
  });

  const row = headers.map(function (header) { return serializeCell_(header, merged[header]); });
  sheet.getRange(rowIndex, 1, 1, headers.length).setValues([row]);

  return redactRecord_(name, merged, role);
}

function deleteRecord_(name, id) {
  const sheet = getSheet_(name);
  const headers = getHeaders_(sheet);
  const idCol = headers.indexOf('id');
  if (idCol < 0) throw new Error('Lajur id tiada dalam tab ' + name + '.');

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error('Rekod tidak dijumpai.');

  const ids = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) !== String(id)) continue;
    const rowIndex = i + 2;

    // Lampiran Drive: buang fail yatim sebelum baris hilang. Kegagalan Drive
    // (fail sudah tiada, tiada kebenaran) tidak boleh menghalang pemadaman.
    const lampiranCol = headers.indexOf('lampiran');
    if (lampiranCol >= 0) {
      try {
        const raw = sheet.getRange(rowIndex, lampiranCol + 1, 1, 1).getValues()[0][0];
        trashAttachments_(raw);
      } catch (e) { /* abaikan kegagalan Drive */ }
    }

    sheet.deleteRow(rowIndex);
    return true;
  }
  throw new Error('Rekod tidak dijumpai atau telah dipadam.');
}

// Buang fail lampiran (JSON [{id,...}] atau satu objek) ke tong sampah Drive.
// Best-effort: semua kegagalan ditelan supaya pemadaman rekod tetap berlaku.
function trashAttachments_(raw) {
  if (!raw) return 0;
  let list = raw;
  if (typeof list === 'string') {
    const text = list.trim();
    if (!text) return 0;
    try { list = JSON.parse(text); } catch (e) { return 0; }
  }
  if (!list || typeof list !== 'object') return 0;
  if (!Array.isArray(list)) list = [list];

  let trashed = 0;
  list.forEach(function (att) {
    const fileId = att && att.id ? String(att.id) : '';
    if (!fileId) return;
    try {
      DriveApp.getFileById(fileId).setTrashed(true);
      trashed++;
    } catch (e) { /* fail mungkin sudah tiada atau bukan milik akaun */ }
  });
  return trashed;
}

/* =====================================================================
 * Sandaran & pemulihan
 * ---------------------------------------------------------------------
 * Sandaran: semua tab ditulis sebagai satu fail JSON ke folder Drive
 * `PTIS Sandaran`. Pemulihan menulis semula baris data (bukan struktur tab)
 * dan SENTIASA membuat sandaran keselamatan dahulu, jadi pemulihan itu
 * sendiri boleh dibatalkan.
 * ===================================================================== */

function backupData_(user) {
  assertAdmin_(user);
  const now = new Date();
  const data = {
    app: 'PTIS',
    kind: 'snapshot',
    version: APP_VERSION,
    createdAt: now.toISOString(),
    createdBy: user && user.email ? user.email : 'script',
    modules: {}
  };

  Object.keys(SHEETS).forEach(function (name) {
    data.modules[name] = readSheet_(name, 'admin');
  });

  const file = getBackupFolder_().createFile(uniqueBackupName_(now), JSON.stringify(data), 'application/json');
  const fileName = file.getName();

  return {
    id: file.getId(),
    name: fileName,
    at: data.createdAt,
    counts: countModules_(data.modules)
  };
}

// Dua sandaran dalam detik yang sama (cth. sandaran + sandaran keselamatan
// sebelum pemulihan) tidak boleh berkongsi nama, jika tidak pentadbir tidak
// dapat membezakan baris dalam senarai.
function uniqueBackupName_(now) {
  const stamp = Utilities.formatDate(now, TIMEZONE, 'yyyyMMdd-HHmmss');
  const base = BACKUP_PREFIX + stamp;
  const taken = {};
  const files = getBackupFolder_().getFiles();
  while (files.hasNext()) taken[files.next().getName()] = true;
  let name = base + '.json';
  let n = 2;
  while (taken[name]) {
    name = base + '-' + n + '.json';
    n++;
  }
  return name;
}

function countModules_(modules) {
  const out = {};
  Object.keys(modules || {}).forEach(function (name) {
    out[name] = Array.isArray(modules[name]) ? modules[name].length : 0;
  });
  return out;
}

function listBackups_(user) {
  assertAdmin_(user);
  const files = getBackupFolder_().getFiles();
  const out = [];
  // Kumpul dahulu (had selamat 500 fail), kemudian isih ikut tarikh terbaru
  // dan barulah ambil 20 teratas. Berhenti awal sebelum isihan menyebabkan
  // senarai memulangkan fail rawak dan bukannya sandaran terkini.
  while (files.hasNext() && out.length < 500) {
    const file = files.next();
    if (!/\.json$/i.test(file.getName())) continue;
    out.push({
      id: file.getId(),
      name: file.getName(),
      at: file.getDateCreated().toISOString(),
      size: file.getSize()
    });
  }
  out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  return out.slice(0, 20);
}

function getBackupFolder_() {
  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(BACKUP_FOLDER);
}

function restoreData_(req, user) {
  assertAdmin_(user);
  if (req.confirm !== true) {
    throw new Error('Pengesahan diperlukan sebelum memulihkan data.');
  }

  let payload = req.payload || null;
  if (!payload) {
    const id = String(req.backupId || '').trim();
    if (!id) throw new Error('Pilih sandaran atau muat naik fail JSON.');
    let file;
    try {
      file = DriveApp.getFileById(id);
    } catch (e) {
      throw new Error('Fail sandaran tidak dijumpai dalam Drive.');
    }
    if (file.getSize() > 8 * 1024 * 1024) throw new Error('Fail sandaran melebihi 8 MB.');
    try {
      payload = JSON.parse(file.getBlob().getDataAsString());
    } catch (e) {
      throw new Error('Fail sandaran bukan JSON yang sah.');
    }
  }

  if (!payload || typeof payload !== 'object' || !payload.modules) {
    throw new Error('Fail sandaran tidak sah: tiada senarai modul.');
  }

  return withLock_(function () {
    const plan = planRestore_(payload.modules);
    if (!plan.length) throw new Error('Tiada tab PTIS yang dikenali dalam fail sandaran.');

    // Sandaran keselamatan: pemulihan sentiasa boleh dibatalkan.
    const safety = backupData_(user);
    const restored = {};
    plan.forEach(function (item) {
      restored[item.sheet] = replaceSheetRows_(item.sheet, item.rows);
    });

    return {
      restored: restored,
      safetyBackup: { id: safety.id, name: safety.name, at: safety.at }
    };
  });
}

// Terima sama ada nama tab ("Pergerakan") atau kunci modul ("pergerakan").
function planRestore_(modules) {
  const plan = [];
  const seen = {};
  Object.keys(modules || {}).forEach(function (key) {
    const sheetName = resolveSheetName_(key);
    if (!sheetName || seen[sheetName]) return;
    const rows = modules[key];
    if (!Array.isArray(rows)) return;
    if (rows.length > RESTORE_MAX_ROWS) {
      throw new Error('Tab ' + sheetName + ' melebihi ' + RESTORE_MAX_ROWS + ' rekod. Pecahkan sandaran kepada beberapa fail.');
    }
    seen[sheetName] = true;
    plan.push({ sheet: sheetName, rows: rows });
  });
  return plan;
}

function resolveSheetName_(key) {
  const raw = String(key || '').trim();
  if (!raw) return '';
  if (SHEETS[raw]) return raw;
  const alias = SHEET_ALIASES[raw.toLowerCase()];
  if (alias && SHEETS[alias]) return alias;
  const found = Object.keys(SHEETS).filter(function (name) {
    return name.toLowerCase() === raw.toLowerCase();
  });
  return found.length ? found[0] : '';
}

function replaceSheetRows_(name, rows) {
  const sheet = getSheet_(name);
  ensureHeaders_(sheet, name);
  const headers = getHeaders_(sheet);

  const values = (rows || []).map(function (row) {
    return headers.map(function (header) {
      if (!header) return '';
      let value = row && row[header] !== undefined ? row[header] : '';
      if (header === 'id' && !value) value = Utilities.getUuid();
      return serializeCell_(header, value);
    });
  });

  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, Math.max(headers.length, 1)).clearContent();
  }
  if (values.length) {
    sheet.getRange(2, 1, values.length, headers.length).setValues(values);
    headers.forEach(function (header, i) {
      if (!header) return;
      sheet.getRange(2, i + 1, values.length, 1).setNumberFormat(
        NUMBER_FIELDS.indexOf(header) >= 0 ? '0.##' : '@'
      );
    });
  }
  return values.length;
}

/* =====================================================================
 * Utiliti
 * ===================================================================== */

// Pengesahan pelayan dimatikan HANYA jika Script Property
// PTIS_AUTH_DISABLED = true ditetapkan secara sengaja (kerja kecemasan).
// Tanpa property itu — keadaan lalai setiap deployment baharu — pengesahan
// kekal aktif. Setiap permintaan yang melaluinya mencatat amaran kuat supaya
// matlamat "fail closed" tidak bertukar menjadi senyap.
function authEnforced_() {
  if (!AUTH_ENFORCED) {
    warnInsecureAuth_('pemalar AUTH_ENFORCED dalam Code.gs ditetapkan kepada false');
    return false;
  }
  let raw = '';
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService && PropertiesService.getScriptProperties) {
      raw = String(PropertiesService.getScriptProperties().getProperty(AUTH_DISABLED_PROPERTY) || '')
        .trim().toLowerCase();
    }
  } catch (e) {
    raw = '';
  }
  if (['true', '1', 'ya', 'yes'].indexOf(raw) < 0) return true;
  warnInsecureAuth_('Script Property ' + AUTH_DISABLED_PROPERTY + ' = true');
  return false;
}

function warnInsecureAuth_(cause) {
  const message = 'AMARAN KESELAMATAN: pengesahan pelayan PTIS DIMATIKAN (' + cause + '). ' +
    'Setiap permintaan kini dilayan sebagai admin dan data peribadi boleh dibaca. ' +
    'Pulihkan pengesahan serta-merta selepas kerja kecemasan selesai.';
  try {
    if (typeof console !== 'undefined' && console && typeof console.error === 'function') console.error(message);
  } catch (e) { /* abaikan */ }
  Logger.log(message);
}

function verifyUser_(idToken) {
  const denied = function (message, code) {
    const err = new Error(message || 'Sila log masuk dengan akaun rasmi.');
    err.code = code || 'AUTH_REQUIRED';
    return err;
  };

  // Tiada GOOGLE_CLIENT_ID = tiada cara mengesahkan ID token. Gagal tertutup:
  // tolak permintaan. Jangan sekali-kali memberi peranan pentadbir secara
  // tersirat kerana konfigurasi yang tidak lengkap.
  if (!GOOGLE_CLIENT_ID) {
    throw denied('Pelayar PTIS belum dikonfigurasikan (GOOGLE_CLIENT_ID kosong), jadi log masuk dimatikan.', 'AUTH_REQUIRED');
  }

  if (!idToken) throw denied();

  // Sahkan token dengan Google sekali sahaja, kemudian simpan e-mel yang telah
  // disahkan dalam cache. Peranan tetap diambil semula pada setiap permintaan
  // supaya perubahan dalam tab Users berkuat kuasa serta-merta.
  let email = '';
  let cache = null;
  let cacheKey = '';
  try {
    if (typeof CacheService !== 'undefined' && CacheService && CacheService.getScriptCache &&
        Utilities.computeDigest && Utilities.DigestAlgorithm && Utilities.base64EncodeWebSafe) {
      cache = CacheService.getScriptCache();
      const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(idToken));
      cacheKey = 'ptis_tok_' + Utilities.base64EncodeWebSafe(digest).slice(0, 40);
    }
  } catch (e) { cache = null; }

  if (cache && cacheKey) {
    const cachedEmail = cache.get(cacheKey);
    if (cachedEmail) email = cachedEmail;
  }

  if (!email) {
    const res = UrlFetchApp.fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
      { muteHttpExceptions: true }
    );
    if (res.getResponseCode() !== 200) throw denied();

    const info = JSON.parse(res.getContentText());
    if (info.aud !== GOOGLE_CLIENT_ID || String(info.email_verified) !== 'true') throw denied();

    email = String(info.email || '').trim().toLowerCase();
    const exp = Number(info.exp || 0);
    const ttl = Math.max(0, Math.min(21600, exp - Math.floor(Date.now() / 1000) - 30));
    if (cache && cacheKey && ttl > 10 && email) {
      try { cache.put(cacheKey, email, ttl); } catch (e) { /* abaikan kegagalan cache */ }
    }
  }

  const domain = email.split('@')[1] || '';
  if (ALLOWED_DOMAINS.indexOf(domain.toLowerCase()) < 0) {
    throw denied('Akaun ini tidak dibenarkan mengakses PTIS.', 'AUTH_FORBIDDEN');
  }

  const role = resolveRole_(email);
  if (!role) {
    throw denied('Akaun ' + email + ' tidak mempunyai akses PTIS. Hubungi pentadbir pasukan.', 'AUTH_FORBIDDEN');
  }
  return { email: email, role: role };
}

// admin/ahli/viewer, atau '' jika akaun dinyahaktifkan dalam tab Users.
function resolveRole_(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return 'admin';
  if (ADMIN_EMAILS.map(function (e) { return String(e).trim().toLowerCase(); }).indexOf(target) >= 0) {
    return 'admin';
  }

  const users = readUsers_();
  for (let i = 0; i < users.length; i++) {
    const row = users[i];
    if (String(row.email || '').trim().toLowerCase() !== target) continue;
    const active = String(row.active || '').trim().toLowerCase();
    if (['false', 'tidak', 'no', '0', 'x'].indexOf(active) >= 0) return '';
    const role = String(row.role || '').trim().toLowerCase();
    return ROLES.indexOf(role) >= 0 ? role : DEFAULT_ROLE;
  }

  const at = target.lastIndexOf('@');
  const localPart = at > 0 ? target.slice(0, at) : target;
  const domain = at > 0 ? target.slice(at + 1) : '';

  // Akaun pelajar DELIMa (m-1234567@moe-dl.edu.my, murid…) bukan kakitangan:
  // akses ditolak melainkan disenaraikan secara eksplisit dalam tab Users.
  if (domain === 'moe-dl.edu.my' && /^(m-\d+|murid)/i.test(localPart)) return '';

  // Kakitangan DELIMa yang tidak tersenarai hanya boleh membaca.
  if (domain === 'moe-dl.edu.my') return 'viewer';

  // Setiap akaun baharu (termasuk @moe.gov.my yang tidak tersenarai) bermula
  // sebagai viewer: hanya pentadbir boleh memberi akses tulis melalui tab Users.
  return DEFAULT_ROLE;
}

function readUsers_() {
  let sheet;
  try {
    sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(USERS_SHEET);
  } catch (e) {
    return [];
  }
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, USER_HEADERS.length).getValues();
  return values.map(function (row) {
    const rec = {};
    USER_HEADERS.forEach(function (header, i) {
      const v = row[i];
      rec[header] = String(v === null || v === undefined ? '' : v).trim();
    });
    return rec;
  }).filter(function (rec) { return rec.email; });
}

// Buang medan peribadi daripada respons untuk peranan yang tidak dibenarkan,
// supaya nilai sensitif tidak terlepas kembali ke pelayar melalui respons
// create/update (nilai lama dikekalkan dalam helaian, tetapi tidak dihantar).
function redactRecord_(name, record, role) {
  const out = Object.assign({}, record);
  hiddenFields_(name, role).forEach(function (field) {
    if (Object.prototype.hasOwnProperty.call(out, field)) out[field] = '';
  });
  return out;
}

// Sisip banyak baris dalam satu panggilan setValues (import/pemulihan).
function appendRecords_(name, items) {
  if (!items || !items.length) return 0;
  const sheet = getSheet_(name);
  ensureHeaders_(sheet, name);
  const headers = getHeaders_(sheet);
  const now = new Date().toISOString();

  const values = items.map(function (input) {
    const clean = Object.assign({}, input || {});
    const record = {};
    headers.forEach(function (header) {
      if (!header) return;
      record[header] = clean[header] !== undefined ? clean[header] : '';
    });
    if (!record.id) record.id = Utilities.getUuid();
    record.createdAt = record.createdAt || now;
    record.updatedAt = now;
    return headers.map(function (header) {
      return serializeCell_(header, record[header]);
    });
  });

  const startRow = Math.max(sheet.getLastRow() + 1, 2);
  sheet.getRange(startRow, 1, values.length, headers.length).setValues(values);
  headers.forEach(function (header, i) {
    if (!header) return;
    sheet.getRange(startRow, i + 1, values.length, 1).setNumberFormat(
      NUMBER_FIELDS.indexOf(header) >= 0 ? '0.##' : '@'
    );
  });
  return values.length;
}

function canSeePersonal_(role) {
  // role undefined = konteks skrip (import satu kali), bukan permintaan HTTP.
  return !role || role === 'admin';
}

// Medan yang mesti dikosongkan/diabaikan untuk peranan ini.
//  - bukan pentadbir  → PERSONAL_FIELDS penuh (Pasukan PII)
//  - viewer           → tambah medan hubungan Organisasi (ahli/admin masih nampak)
function hiddenFields_(name, role) {
  const fields = canSeePersonal_(role) ? [] : (PERSONAL_FIELDS[name] || []).slice();
  if (role === 'viewer') {
    (VIEWER_HIDDEN_FIELDS[name] || []).forEach(function (field) {
      if (fields.indexOf(field) < 0) fields.push(field);
    });
  }
  return fields;
}

function canWrite_(user) {
  // Pengguna tidak diketahui (undefined/null atau bukan objek) BUKAN pentadbir:
  // baca sahaja. Hanya peranan yang tersenarai secara eksplisit boleh menulis,
  // supaya peranan tidak sah atau hilang tidak membuka akses tulis.
  if (!user || typeof user !== 'object') return false;
  return user.role === 'admin' || user.role === 'ahli';
}

function assertCanWrite_(user) {
  if (canWrite_(user)) return;
  const err = new Error('Akaun ini hanya boleh membaca. Hubungi pentadbir untuk akses tulis.');
  err.code = 'READ_ONLY';
  throw err;
}

function assertAdmin_(user) {
  if (user && user.role === 'admin') return;
  const err = new Error('Tindakan ini hanya untuk pentadbir PTIS.');
  err.code = 'FORBIDDEN';
  throw err;
}

function uploadFile_(req) {
  const mime = String(req.mime || '');
  if (UPLOAD_MIME.indexOf(mime) < 0) {
    throw new Error('Jenis fail tidak disokong. Gunakan PDF, Word atau gambar.');
  }
  const data = String(req.data || '');
  if (!data) throw new Error('Fail kosong.');
  const bytes = Utilities.base64Decode(data);
  if (!bytes.length) throw new Error('Fail kosong.');
  if (bytes.length > UPLOAD_MAX_BYTES) throw new Error('Saiz fail melebihi 10 MB.');

  const name = String(req.name || 'lampiran').replace(/[\\\/:*?"<>|]/g, '_').slice(0, 200);
  const file = getUploadFolder_().createFile(Utilities.newBlob(bytes, mime, name));
  try {
    // Utamakan perkongsian dalam domain (lebih ketat daripada pautan awam).
    file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    // Sesetengah domain menyekat perkongsian domain; jatuh balik ke pautan.
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  }

  return { id: file.getId(), name: name, mime: mime, size: bytes.length, url: file.getUrl() };
}

function getUploadFolder_() {
  const folders = DriveApp.getFoldersByName(UPLOAD_FOLDER);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(UPLOAD_FOLDER);
}

function getSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet) {
    throw new Error('Tab "' + name + '" tidak wujud. Jalankan fungsi setup() dalam Apps Script.');
  }
  return sheet;
}

function requireSheetName_(name) {
  const sheetName = String(name || '');
  if (!SHEETS[sheetName]) throw new Error('Nama tab tidak sah: ' + sheetName);
  return sheetName;
}

function getHeaders_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) {
    return String(v || '').trim();
  });
}

function serializeCell_(header, value) {
  if (value === undefined || value === null) return '';

  if (NUMBER_FIELDS.indexOf(header) >= 0) {
    if (value === '') return '';
    const n = Number(value);
    return isNaN(n) ? '' : n;
  }

  if (value instanceof Date) {
    return Utilities.formatDate(value, TIMEZONE, 'yyyy-MM-dd');
  }

  let text = String(value).replace(/^'+/, '');
  // Cegah formula injection apabila pengguna menaip teks bermula dengan = + - @
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return text;
}

function formatCellDate_(value, header) {
  if (header === 'masa') {
    return Utilities.formatDate(value, TIMEZONE, 'HH:mm');
  }
  if (header === 'createdAt' || header === 'updatedAt') {
    return value.toISOString();
  }
  return Utilities.formatDate(value, TIMEZONE, 'yyyy-MM-dd');
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    return fn();
  } catch (err) {
    if (err && /Lock/i.test(String(err))) {
      throw new Error('Pelayan sibuk. Cubaan semula sebentar lagi.');
    }
    throw err;
  } finally {
    try { lock.releaseLock(); } catch (e) { /* noop */ }
  }
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Pilihan: jalankan untuk menguji bacaan tanpa deploy.
 */
function testBacaData() {
  Object.keys(SHEETS).forEach(function (name) {
    try {
      Logger.log(name + ': ' + readSheet_(name).length + ' rekod');
    } catch (err) {
      Logger.log(name + ': RALAT - ' + err.message);
    }
  });
}