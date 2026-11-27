import mysql from 'mysql2/promise';
import { config } from './config.js';

// Toutes les dates sont stockées en UTC (DATETIME) et converties en
// Africa/Abidjan uniquement à l'affichage.
export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  timezone: 'Z',
  dateStrings: false,
  charset: 'utf8mb4',
  supportBigNumbers: true,
  multipleStatements: false,
});

pool.on('connection', (conn) => {
  conn.query("SET time_zone = '+00:00'");
});

export async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

/** Exécute fn(conn) dans une transaction. */
export async function tx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Parse une colonne JSON (mysql2 renvoie déjà un objet pour le type JSON, mais on reste robuste). */
export function json(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
