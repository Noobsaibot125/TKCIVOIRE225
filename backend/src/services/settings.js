import { query, json } from '../db.js';

const DEFAULTS = {
  default_reminders: [],
  default_registration_fields: { display_name: 'optional', discord: 'optional', phone: 'hidden', note: 'hidden' },
  rankings: { general_enabled: true, disclaimer: '', include_unknown_country: false },
  privacy_text: '',
  home: { eyebrow: 'La communauté en mouvement', title: 'Le combat continue.', subtitle: '' },
};

export const SETTING_KEYS = Object.keys(DEFAULTS);

export async function getSetting(key) {
  const rows = await query('SELECT value FROM platform_settings WHERE `key` = ?', [key]);
  return rows.length ? json(rows[0].value, DEFAULTS[key]) : DEFAULTS[key];
}

export async function getAllSettings() {
  const rows = await query('SELECT `key`, value FROM platform_settings');
  const out = { ...DEFAULTS };
  for (const r of rows) out[r.key] = json(r.value, DEFAULTS[r.key]);
  return out;
}

export async function setSetting(key, value, userId) {
  await query(
    'INSERT INTO platform_settings (`key`, value, updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)',
    [key, JSON.stringify(value), userId || null],
  );
}
