const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Config, CONFIG_KEYS } = require('../src/Config.js');
const GeminiClient = require('../src/GeminiClient.js');
const { ApiHandler } = require('../src/ApiHandler.js');

const NAMES = Object.keys(CONFIG_KEYS);

describe('Config (Script Properties)', () => {
  let saved;
  beforeEach(() => {
    saved = {};
    NAMES.forEach(n => { saved[n] = process.env[n]; delete process.env[n]; });
  });
  afterEach(() => {
    NAMES.forEach(n => { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n]; });
  });

  test('lists exactly the settings the code reads', () => {
    assert.deepEqual(NAMES.sort(), ['APP_ENV', 'ARCHIVE_KEEP_DAYS', 'CLARIFICATION_TTL_MINUTES', 'DASHBOARD_PIN', 'DASHBOARD_SESSION_SECRET', 'GATEWAY_SHARED_SECRET', 'GATEWAY_URL', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'SPREADSHEET_ID']);
  });

  test('values are trimmed', () => {
    process.env.SPREADSHEET_ID = '  abc123 \n';
    assert.equal(Config.get('SPREADSHEET_ID'), 'abc123');
  });

  test('optional setting falls back to its default', () => {
    assert.equal(Config.get('GEMINI_MODEL'), 'gemini-3.1-flash-lite');
  });

  test('APP_ENV defaults to production; only an exact "staging" switches it', () => {
    assert.equal(Config.appEnv(), 'production');
    process.env.APP_ENV = ' Staging ';
    assert.equal(Config.appEnv(), 'staging');
    process.env.APP_ENV = 'stagging';
    assert.equal(Config.appEnv(), 'production');
  });

  test('require() names the missing property', () => {
    assert.throws(() => Config.require('GEMINI_API_KEY'), /GEMINI_API_KEY belum diisi/);
  });

  test('GEMINI_MODEL setting is honored (previously ignored by the constructor default)', () => {
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';
    assert.equal(new GeminiClient().getModel(), 'gemini-2.5-flash');
    assert.equal(new GeminiClient(null, 'explicit-model').getModel(), 'explicit-model');
  });

  test('missing GATEWAY_SHARED_SECRET fails closed instead of using a dev default', () => {
    const handler = new ApiHandler({ repositories: {}, gemini: {}, transactionService: {} });
    assert.throws(() => handler.getSharedSecret(), /GATEWAY_SHARED_SECRET/);
  });

  test('report() shows status without revealing values', () => {
    process.env.GEMINI_API_KEY = 'super-secret-value';
    const { known } = Config.report();
    const byName = Object.fromEntries(known.map(k => [k.name, k.status]));
    assert.equal(byName.GEMINI_API_KEY, 'OK');
    assert.equal(byName.SPREADSHEET_ID, 'MISSING');
    assert.equal(byName.GEMINI_MODEL, 'DEFAULT');
    assert.equal(JSON.stringify(known).includes('super-secret-value'), false);
  });
});
