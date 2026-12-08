import mysql from 'mysql2/promise';
import fs from 'fs';
import path from 'path';
import { getServerEnv } from './env-loader';

interface ResolvedMySqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

function resolveMySqlConfig(): ResolvedMySqlConfig | null {
  const disableMysql = getServerEnv('DISABLE_MYSQL');
  if (disableMysql === 'true') return null;

  const dbUrl = getServerEnv('DATABASE_URL') || getServerEnv('MYSQL_URL');
  if (dbUrl && dbUrl.startsWith('mysql')) {
    try {
      const parsed = new URL(dbUrl);
      const database = parsed.pathname.replace(/^\//, '').trim();
      const user = decodeURIComponent(parsed.username || '').trim();
      const password = decodeURIComponent(parsed.password || '');
      const host = (parsed.hostname || '127.0.0.1').trim();
      const port = Number(parsed.port) || 3306;
      if (database && user) {
        return { host, port, user, password, database };
      }
    } catch {}
  }

  const database = (
    getServerEnv('DB_NAME') ||
    getServerEnv('DB_DATABASE') ||
    getServerEnv('MYSQL_DATABASE') ||
    getServerEnv('MYSQL_DB')
  ).trim();

  const user = (
    getServerEnv('DB_USER') ||
    getServerEnv('DB_USERNAME') ||
    getServerEnv('MYSQL_USER') ||
    getServerEnv('MYSQL_USERNAME')
  ).trim();

  const password =
    getServerEnv('DB_PASSWORD') ||
    getServerEnv('DB_PASS') ||
    getServerEnv('MYSQL_PASSWORD') ||
    getServerEnv('MYSQL_PASS') ||
    getServerEnv('MYSQL_ROOT_PASSWORD') ||
    '';

  const host = (
    getServerEnv('DB_HOST') ||
    getServerEnv('MYSQL_HOST') ||
    (database && user ? '127.0.0.1' : '')
  ).trim();

  const port = Number(getServerEnv('DB_PORT') || getServerEnv('MYSQL_PORT')) || 3306;

  if (!host || !database || !user) {
    return null;
  }

  return { host, port, user, password, database };
}

/**
 * Checks if MySQL database environment variables are configured.
 */
export function isMySQLConfigured(): boolean {
  return Boolean(resolveMySqlConfig());
}

// MySQL Pool setup
let pool: mysql.Pool | null = null;
let schemaInitialized = false;
let schemaInitPromise: Promise<void> | null = null;

/**
 * Automatically bootstraps required MySQL tables on a fresh database
 * AND ensures any older `groups_dir` table has all required columns.
 */
export async function ensureDatabaseSchema(targetPool?: mysql.Pool | null): Promise<void> {
  if (schemaInitialized) return;
  if (schemaInitPromise) return schemaInitPromise;

  const activePool = targetPool || getPool();
  if (!activePool) return;

  schemaInitPromise = (async () => {
    try {
      await activePool.query(`
        CREATE TABLE IF NOT EXISTS groups_dir (
          id VARCHAR(50) PRIMARY KEY,
          slug VARCHAR(255) UNIQUE NOT NULL,
          title VARCHAR(255) NOT NULL,
          description TEXT,
          url TEXT NOT NULL,
          platform VARCHAR(50) NOT NULL,
          category VARCHAR(100) NOT NULL,
          language VARCHAR(50) DEFAULT 'English',
          region VARCHAR(100) DEFAULT 'Global',
          customTags JSON,
          imageUrl TEXT,
          bannerUrl TEXT,
          memberCount INT DEFAULT 0,
          growthRate DECIMAL(10,2) DEFAULT 0,
          clicks INT DEFAULT 0,
          upvotes INT DEFAULT 0,
          shares INT DEFAULT 0,
          bookmarks INT DEFAULT 0,
          rating DECIMAL(3,2) DEFAULT 0,
          ratingCount INT DEFAULT 0,
          verified BOOLEAN DEFAULT false,
          featured BOOLEAN DEFAULT false,
          isNsfw BOOLEAN DEFAULT false,
          isSticky BOOLEAN DEFAULT false,
          stickyUntil DATETIME DEFAULT NULL,
          stickyOrder INT DEFAULT 999,
          isPromoted BOOLEAN DEFAULT false,
          safetyScore INT DEFAULT 95,
          rankScore INT DEFAULT 88,
          dailyRankScore INT DEFAULT 0,
          createdAt VARCHAR(64) DEFAULT NULL,
          publishedAt VARCHAR(64) DEFAULT NULL,
          updatedAt VARCHAR(64) DEFAULT NULL,
          authorName VARCHAR(255) DEFAULT 'Community Member',
          authorEmail VARCHAR(255) DEFAULT NULL,
          claimedByUserId VARCHAR(255) DEFAULT NULL,
          owner_id VARCHAR(255) DEFAULT NULL,
          isClaimed BOOLEAN DEFAULT false,
          rulesSummary TEXT DEFAULT NULL,
          comments JSON DEFAULT NULL,
          status VARCHAR(50) DEFAULT 'approved',
          isActive BOOLEAN DEFAULT true,
          isExpired BOOLEAN DEFAULT false,
          expiredReason VARCHAR(255) DEFAULT NULL,
          healthStatus VARCHAR(50) DEFAULT NULL,
          isUpdateLocked BOOLEAN DEFAULT false,
          metadataSource VARCHAR(50) DEFAULT NULL,
          fallbackMetadata BOOLEAN DEFAULT false,
          lastMetadataFetchAt VARCHAR(100) DEFAULT NULL,
          metadataFetchError TEXT DEFAULT NULL,
          normalizedUrl TEXT DEFAULT NULL,
          platformHandle VARCHAR(255) DEFAULT NULL,
          onlineCount INT DEFAULT 0,
          INDEX idx_groups_slug (slug),
          INDEX idx_groups_active_created (isActive, createdAt, id),
          INDEX idx_groups_active_category (isActive, category),
          INDEX idx_groups_active_platform (isActive, platform),
          INDEX idx_groups_active_nsfw (isActive, isNsfw)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // Inspect existing columns and auto-add any missing ones on legacy tables
      const [cols]: any = await activePool.query('SHOW COLUMNS FROM groups_dir');
      if (Array.isArray(cols)) {
        const existingCols = new Set(cols.map((c: any) => String(c.Field || '').toLowerCase()));
        const requiredColumns: Array<[string, string]> = [
          ['customTags', 'JSON DEFAULT NULL'],
          ['imageUrl', 'TEXT DEFAULT NULL'],
          ['bannerUrl', 'TEXT DEFAULT NULL'],
          ['memberCount', 'INT DEFAULT 0'],
          ['growthRate', 'DECIMAL(10,2) DEFAULT 0'],
          ['clicks', 'INT DEFAULT 0'],
          ['upvotes', 'INT DEFAULT 0'],
          ['shares', 'INT DEFAULT 0'],
          ['bookmarks', 'INT DEFAULT 0'],
          ['rating', 'DECIMAL(3,2) DEFAULT 0'],
          ['ratingCount', 'INT DEFAULT 0'],
          ['verified', 'BOOLEAN DEFAULT false'],
          ['featured', 'BOOLEAN DEFAULT false'],
          ['isNsfw', 'BOOLEAN DEFAULT false'],
          ['isSticky', 'BOOLEAN DEFAULT false'],
          ['stickyUntil', 'DATETIME DEFAULT NULL'],
          ['stickyOrder', 'INT DEFAULT 999'],
          ['isPromoted', 'BOOLEAN DEFAULT false'],
          ['safetyScore', 'INT DEFAULT 95'],
          ['rankScore', 'INT DEFAULT 88'],
          ['dailyRankScore', 'INT DEFAULT 0'],
          ['createdAt', 'VARCHAR(64) DEFAULT NULL'],
          ['publishedAt', 'VARCHAR(64) DEFAULT NULL'],
          ['updatedAt', 'VARCHAR(64) DEFAULT NULL'],
          ['authorName', "VARCHAR(255) DEFAULT 'Community Member'"],
          ['authorEmail', 'VARCHAR(255) DEFAULT NULL'],
          ['claimedByUserId', 'VARCHAR(255) DEFAULT NULL'],
          ['owner_id', 'VARCHAR(255) DEFAULT NULL'],
          ['isClaimed', 'BOOLEAN DEFAULT false'],
          ['rulesSummary', 'TEXT DEFAULT NULL'],
          ['comments', 'JSON DEFAULT NULL'],
          ['status', "VARCHAR(50) DEFAULT 'approved'"],
          ['isActive', 'BOOLEAN DEFAULT true'],
          ['isExpired', 'BOOLEAN DEFAULT false'],
          ['expiredReason', 'VARCHAR(255) DEFAULT NULL'],
          ['healthStatus', 'VARCHAR(50) DEFAULT NULL'],
          ['isUpdateLocked', 'BOOLEAN DEFAULT false'],
          ['onlineCount', 'INT DEFAULT 0'],
        ];

        for (const [colName, colDef] of requiredColumns) {
          if (!existingCols.has(colName.toLowerCase())) {
            await activePool.query(`ALTER TABLE groups_dir ADD COLUMN ${colName} ${colDef}`).catch(() => {});
          }
        }
      }

      schemaInitialized = true;
    } catch (err: any) {
      schemaInitialized = false;
      console.warn('[DB] Schema auto-init notice:', err?.message);
    } finally {
      schemaInitPromise = null;
    }
  })();

  return schemaInitPromise;
}

/**
 * Returns the MySQL connection pool (or null if not configured).
 */
export function getPool(): mysql.Pool | null {
  if (getServerEnv('DISABLE_MYSQL') === 'true') return null;
  if (pool) return pool;

  const cfg = resolveMySqlConfig();
  if (cfg) {
    try {
      pool = mysql.createPool({
        host: cfg.host,
        user: cfg.user,
        password: cfg.password,
        database: cfg.database,
        port: cfg.port,
        waitForConnections: true,
        connectionLimit: 10,
        connectTimeout: 5000,
      });
      ensureDatabaseSchema(pool).catch(() => {});
    } catch (err) {
      console.error('[DB] Failed to create MySQL pool:', err);
      pool = null;
    }
  }
  return pool;
}

/**
 * Pings the MySQL database to test connectivity.
 */
export async function pingDatabase(): Promise<boolean> {
  const currentPool = getPool();
  if (!currentPool) return false;
  try {
    const connection = await currentPool.getConnection();
    await connection.ping();
    connection.release();
    return true;
  } catch (err) {
    console.error('[DB] Database ping failed:', err);
    return false;
  }
}

function ensureJsonDir() {
  if (typeof window !== 'undefined') return;
  const fs = require('fs');
  const path = require('path');
  const JSON_DIR = path.join(process.cwd(), '.data');
  try {
    if (!fs.existsSync(JSON_DIR)) {
      fs.mkdirSync(JSON_DIR, { recursive: true });
    }
  } catch {}
}

ensureJsonDir();

/**
 * Execute a read query returning an array of rows.
 * Fallback to empty array if DB is not configured or query fails.
 */
export async function queryRows<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const currentPool = getPool();
  if (currentPool) {
    try {
      const [results] = await currentPool.execute(sql, params);
      return (results as T[]) || [];
    } catch (err) {
      console.error('[DB] queryRows error:', err);
      return [];
    }
  }
  return [];
}

/**
 * Execute DML (INSERT, UPDATE, DELETE) query.
 * Fallback to null if DB is not configured or query fails.
 */
export async function executeDml(sql: string, params: any[] = []): Promise<any> {
  const currentPool = getPool();
  if (currentPool) {
    try {
      const [result] = await currentPool.execute(sql, params);
      return result;
    } catch (err) {
      console.error('[DB] executeDml error:', err);
      return null;
    }
  }
  return null;
}

const db = {
  isMySQLConfigured,
  pool,
  getPool,
  pingDatabase,
  queryRows,
  executeDml,
};

export default db;

