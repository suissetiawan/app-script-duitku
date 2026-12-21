/**
 * Numi - Central configuration (Script Properties)
 *
 * Every setting Apps Script reads is listed here. Values live in
 * Apps Script > Project Settings > Script Properties, never in source.
 * In Node tests the same names are read from process.env.
 *
 * Run `checkConfig` from the Apps Script editor to see what is missing.
 */

const CONFIG_KEYS = {
  GEMINI_API_KEY: {
    required: true,
    description: 'API key Gemini (Google AI Studio).'
  },
  GATEWAY_SHARED_SECRET: {
    required: true,
    description: 'Secret HMAC; harus sama persis dengan secret GATEWAY_SHARED_SECRET di Cloudflare Worker.'
  },
  SPREADSHEET_ID: {
    required: true,
    description: 'ID Google Sheet database (bagian URL di antara /d/ dan /edit).'
  },
  DASHBOARD_PIN: {
    required: true,
    description: 'PIN login dashboard, 6 digit (bukan 000000/123456). Bisa diganti dari dashboard; mengganti PIN mengeluarkan semua sesi.'
  },
  DASHBOARD_SESSION_SECRET: {
    required: false,
    description: 'Dibuat otomatis saat login pertama. Hapus untuk mengeluarkan semua sesi dashboard.'
  },
  GATEWAY_URL: {
    required: false,
    description: 'URL Worker (https://<nama>.workers.dev) untuk mengirim laporan harian & alert ke Slack.'
  },
  APP_ENV: {
    required: false,
    defaultValue: 'production',
    description: 'Isi "staging" di project Apps Script staging; dashboard lalu menampilkan badge STAGING.'
  },
  CLARIFICATION_TTL_MINUTES: {
    required: false,
    defaultValue: '30',
    description: 'Berapa menit Numi menunggu jawaban atas pertanyaan klarifikasi sebelum dianggap kedaluwarsa (1-1440).'
  },
  ARCHIVE_KEEP_DAYS: {
    required: false,
    defaultValue: '90',
    description: 'Log (ProcessedEvents, AuditLogs, pertanyaan klarifikasi yang sudah selesai) yang lebih lama dari ini dipindah ke tab arsip tahunan oleh archiveOldLogs. Minimal 30 hari.'
  },
  GEMINI_MODEL: {
    required: false,
    defaultValue: 'gemini-3.1-flash-lite',
    description: 'Model Gemini utama. Kosongkan untuk memakai default.'
  }
};

const Config = {
  KEYS: CONFIG_KEYS,

  /**
   * Returns the trimmed value, the documented default, or null.
   */
  get(name) {
    let value = null;
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
      value = PropertiesService.getScriptProperties().getProperty(name);
    }
    if (!value && typeof process !== 'undefined' && process.env && process.env[name]) {
      value = process.env[name];
    }
    if (value && String(value).trim()) return String(value).trim();
    const spec = CONFIG_KEYS[name];
    return spec && spec.defaultValue !== undefined ? spec.defaultValue : null;
  },

  /**
   * 'staging' or 'production'. Anything else is treated as production so a typo never
   * hides the fact that real data is being touched.
   */
  appEnv() {
    return String(Config.get('APP_ENV')).toLowerCase() === 'staging' ? 'staging' : 'production';
  },

  /**
   * Like get(), but throws a message that tells the owner exactly what to set.
   */
  require(name) {
    const value = Config.get(name);
    if (!value) {
      throw new Error(`Script Property ${name} belum diisi. Buka Apps Script > Project Settings > Script Properties.`);
    }
    return value;
  },

  /**
   * Reports which settings are set, without revealing their values.
   */
  report() {
    const known = Object.keys(CONFIG_KEYS).map(name => {
      const spec = CONFIG_KEYS[name];
      const hasOwnValue = (() => {
        if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
          return !!PropertiesService.getScriptProperties().getProperty(name);
        }
        return !!(typeof process !== 'undefined' && process.env && process.env[name]);
      })();
      let status = 'OK';
      if (!hasOwnValue) status = spec.required ? 'MISSING' : 'DEFAULT';
      return { name, required: spec.required, status, description: spec.description };
    });

    let unknown = [];
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
      const all = PropertiesService.getScriptProperties().getProperties();
      unknown = Object.keys(all).filter(k => !CONFIG_KEYS[k]);
    }
    return { known, unknown };
  }
};

/**
 * Run from the Apps Script editor: lists missing, defaulted and unused Script Properties.
 */
function checkConfig() {
  const { known, unknown } = Config.report();
  const lines = known.map(k => `${k.status.padEnd(7)} ${k.name}${k.required ? '' : ' (opsional)'} — ${k.description}`);
  if (unknown.length) {
    lines.push('');
    lines.push(`Tidak dipakai kode (boleh dihapus): ${unknown.join(', ')}`);
  }
  const text = lines.join('\n');
  console.log(text);
  return text;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { Config, CONFIG_KEYS, checkConfig };
}
