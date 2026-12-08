import mysql from 'mysql2/promise';
import fs from 'fs';
import path from 'path';
import { getServerEnv } from './env-loader';

/**
 * Checks if MySQL database environment variables are configured.
 */
export function isMySQLConfigured(): boolean {
  const disableMysql = getServerEnv('DISABLE_MYSQL');
  if (disableMysql === 'true') return false;
  return Boolean(
    getServerEnv('DB_HOST') &&
    getServerEnv('DB_NAME') &&
    (getServerEnv('DB_USER') || getServerEnv('MYSQL_USER'))
  );
}

// MySQL Pool setup
let pool: mysql.Pool | null = null;
let schemaInitialized = false;

/**
 * Automatically bootstraps required MySQL tables on a fresh database
 * (e.g. after moving server location or creating a new Hostinger MySQL database).
 */
export async function ensureDatabaseSchema(targetPool?: mysql.Pool | null): Promise<void> {
  if (schemaInitialized) return;
  const activePool = targetPool || getPool();
  if (!activePool) return;
  schemaInitialized = true;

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
  } catch (err: any) {
    schemaInitialized = false;
    console.warn('[DB] Schema auto-init notice:', err?.message);
  }
}

/**
 * Returns the MySQL connection pool (or null if not configured).
 */
export function getPool(): mysql.Pool | null {
  if (getServerEnv('DISABLE_MYSQL') === 'true') return null;
  if (pool) return pool;

  if (isMySQLConfigured()) {
    try {
      pool = mysql.createPool({
        host: getServerEnv('DB_HOST'),
        user: getServerEnv('DB_USER') || getServerEnv('MYSQL_USER') || 'root',
        password: getServerEnv('DB_PASSWORD') || getServerEnv('MYSQL_PASSWORD') || '',
        database: getServerEnv('DB_NAME'),
        port: Number(getServerEnv('DB_PORT') || getServerEnv('MYSQL_PORT')) || 3306,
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

