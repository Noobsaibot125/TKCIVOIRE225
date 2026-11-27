import crypto from 'node:crypto';
import { query } from '../db.js';

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function slugify(str) {
  return String(str)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'tournoi';
}

/** Écrit une entrée dans le journal d'audit. */
export async function audit(req, action, entityType, entityId, details = null, conn = null) {
  const runner = conn || { query: (sql, p) => query(sql, p) };
  await runner.query(
    'INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, ip) VALUES (?,?,?,?,?,?)',
    [req?.user?.id || null, action, entityType, entityId != null ? String(entityId) : null, details ? JSON.stringify(details) : null, req?.ip || null],
  );
}

/** Sérialise des lignes en CSV (séparateur ";" pour Excel FR, BOM UTF-8). */
export function toCsv(rows, columns) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = v instanceof Date ? v.toISOString() : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => esc(c.label)).join(';');
  const lines = rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(';'));
  return '﻿' + [header, ...lines].join('\r\n');
}
