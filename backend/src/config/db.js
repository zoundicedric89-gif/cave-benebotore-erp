import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { DatabaseSync } from 'node:sqlite';
import { env } from './env.js';

const { Pool } = pg;

export const isPostgres = Boolean(env.databaseUrl);

let pgPool = null;
let sqliteDb = null;

function ensureDirFor(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function getDbEngineName() {
  return isPostgres ? 'postgresql' : 'sqlite';
}

export function getPgPool() {
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: env.databaseUrl,
      ssl: env.pgSsl ? { rejectUnauthorized: false } : undefined,
      max: 15,
    });
  }
  return pgPool;
}

export function getSqliteDb() {
  if (!sqliteDb) {
    ensureDirFor(env.sqlitePath);
    sqliteDb = new DatabaseSync(env.sqlitePath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  }
  return sqliteDb;
}

/**
 * Convertit les requêtes PostgreSQL ($1, $2...) vers SQLite (?)
 * en préservant l'ordre et la répétition des paramètres.
 */
function convertPgToSqlite(sql, params = []) {
  let cleaned = sql
    .replace(/\bFOR UPDATE\b/gi, '')
    .replace(/\bNOW\(\)/gi, "CURRENT_TIMESTAMP")
    .replace(/::jsonb/gi, '')
    .replace(/::text/gi, '')
    .replace(/::numeric/gi, '')
    .replace(/\bILIKE\b/gi, 'LIKE');

  const expandedParams = [];
  const convertedSql = cleaned.replace(/\$(\d+)/g, (_, idxStr) => {
    const idx = Number(idxStr) - 1;
    const val = params[idx];
    if (typeof val === 'boolean') {
      expandedParams.push(val ? 1 : 0);
    } else if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
      expandedParams.push(JSON.stringify(val));
    } else if (val instanceof Date) {
      expandedParams.push(val.toISOString());
    } else {
      expandedParams.push(val === undefined ? null : val);
    }
    return '?';
  });

  return { sql: convertedSql, params: expandedParams };
}

function normalizeRow(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'bigint') {
      out[key] = Number(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function makeClientWrapper(pgClient = null) {
  return {
    async query(sql, params = []) {
      if (isPostgres) {
        const target = pgClient || getPgPool();
        const res = await target.query(sql, params);
        return { rows: res.rows, rowCount: res.rowCount };
      }

      const db = getSqliteDb();
      const { sql: sqliteSql, params: sqliteParams } = convertPgToSqlite(sql, params);
      const trimmed = sqliteSql.trim();
      const returnsRows =
        /^(SELECT|WITH|PRAGMA)\b/i.test(trimmed) || /\bRETURNING\b/i.test(trimmed);

      if (returnsRows) {
        const stmt = db.prepare(sqliteSql);
        const rows = stmt.all(...sqliteParams).map(normalizeRow);
        return { rows, rowCount: rows.length };
      }

      const stmt = db.prepare(sqliteSql);
      const info = stmt.run(...sqliteParams);
      return {
        rows: [],
        rowCount: Number(info.changes || 0),
        lastInsertRowid: Number(info.lastInsertRowid || 0),
      };
    },
    async queryOne(sql, params = []) {
      const res = await this.query(sql, params);
      return res.rows[0] || null;
    },
  };
}

export const db = makeClientWrapper(null);

export async function withTransaction(fn) {
  if (isPostgres) {
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(makeClientWrapper(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const sqlite = getSqliteDb();
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn(makeClientWrapper(null));
    sqlite.exec('COMMIT');
    return result;
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  }
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}
