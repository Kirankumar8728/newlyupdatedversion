import fs from 'fs';
import path from 'path';
import type { Group } from '../types';

// Only default to /tmp on strictly read-only serverless runtimes (Vercel); on Hostinger/VPS production use persistent process.cwd()/.data AND parent ../.grouplinks-data (which survives GitHub redeployments)
const isServerless = process.env.VERCEL === '1';
const CWD_DATA_DIR = path.join(process.cwd(), '.data');
const PARENT_PERSISTENT_DIR_1 = path.resolve(process.cwd(), '..', '.grouplinks-data');
const PARENT_PERSISTENT_DIR_2 = path.resolve(process.cwd(), '..', '..', '.grouplinks-data');
const TMP_DATA_DIR = path.join('/tmp', '.data');
const DATA_DIR = isServerless ? TMP_DATA_DIR : CWD_DATA_DIR;
const GROUPS_FILE = path.join(DATA_DIR, 'nexus-groups.json');
const REPORTS_FILE = path.join(DATA_DIR, 'nexus-reports.json');
const KEYWORDS_FILE = path.join(DATA_DIR, 'nexus-keywords.json');

function getPersistentCandidateFiles(): string[] {
  const cwd = process.cwd();
  return [
    path.join(CWD_DATA_DIR, 'nexus-groups.json'),
    path.join(PARENT_PERSISTENT_DIR_1, 'nexus-groups.json'),
    path.join(PARENT_PERSISTENT_DIR_2, 'nexus-groups.json'),
    path.resolve(cwd, '..', 'grouplinks.app', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.join(TMP_DATA_DIR, 'nexus-groups.json'),
  ];
}

function getBundledBackupCandidateFiles(): string[] {
  const cwd = process.cwd();
  const candidates: string[] = [
    path.join(cwd, 'public', 'assets', 'aistudio', 'GroupLinks_Master_Backup_2026-11-28_1f5be63e.json'),
  ];
  try {
    const aistudioDir = path.join(cwd, 'public', 'assets', 'aistudio');
    if (fs.existsSync(aistudioDir)) {
      const files = fs
        .readdirSync(aistudioDir)
        .filter((f) => f.endsWith('.json') && f.toLowerCase().includes('backup'));
      for (const f of files) {
        const full = path.join(aistudioDir, f);
        if (!candidates.includes(full)) {
          candidates.push(full);
        }
      }
    }
  } catch {}
  return candidates;
}

function resolveGroupsReadFile(): string | null {
  const candidates = [
    ...getPersistentCandidateFiles(),
    ...getBundledBackupCandidateFiles(),
  ];
  let bestFile: string | null = null;
  let bestSize = 0;
  let bestMtime = 0;

  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const stat = fs.statSync(file);
        if (stat.size > 100) {
          // If the current bestFile is a tiny/reset file (< 100 KB, e.g. 1 group after a git reset) and this candidate has a full dataset (> 500 KB), always prefer the full dataset
          const isCandidateMuchLarger = stat.size > bestSize * 2 && bestSize < 500_000;
          const isComparableSizeAndNewer = stat.size >= bestSize * 0.7 && stat.mtimeMs > bestMtime;
          if (!bestFile || isCandidateMuchLarger || isComparableSizeAndNewer) {
            bestFile = file;
            bestSize = stat.size;
            bestMtime = stat.mtimeMs;
          }
        }
      }
    } catch {}
  }

  return bestFile;
}

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    // Fallback to /tmp if process.cwd() is read-only
    try {
      if (DATA_DIR !== TMP_DATA_DIR) {
        fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
      }
    } catch {}
  }
}

const globalPersistence = globalThis as unknown as {
  __glCachedDiskGroups?: { mtime: number; file: string; data: Group[] } | null;
  __glCachedDiskReports?: { mtime: number; data: any[] } | null;
  __glCachedDiskKeywords?: { mtime: number; data: string[] } | null;
};

/**
 * Returns the last modified timestamp of the groups file on disk.
 */
export function getGroupsDiskMtime(): number {
  try {
    const targetFile = resolveGroupsReadFile();
    if (!targetFile) return 0;
    return fs.statSync(targetFile).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Loads persisted groups from disk cache (shared across all Next.js route bundles via globalThis).
 * Auto-recovers from parent persistent folder or bundled master backup without triggering expensive JSON re-serialization.
 */
export function loadGroupsFromDisk(): Group[] | null {
  try {
    ensureDataDir();
    const targetFile = resolveGroupsReadFile();
    if (targetFile) {
      const stat = fs.statSync(targetFile);
      const existingCache = globalPersistence.__glCachedDiskGroups;
      if (
        existingCache &&
        existingCache.mtime === stat.mtimeMs &&
        existingCache.file === targetFile &&
        existingCache.data.length > 0
      ) {
        return existingCache.data;
      }
      const raw = fs.readFileSync(targetFile, 'utf-8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw);
        const groupsArray = Array.isArray(parsed)
          ? parsed
          : parsed && Array.isArray(parsed.groups)
          ? parsed.groups
          : null;
        if (Array.isArray(groupsArray) && groupsArray.length > 0) {
          globalPersistence.__glCachedDiskGroups = {
            mtime: stat.mtimeMs,
            file: targetFile,
            data: groupsArray,
          };

          // Lightweight byte-copy recovery to GROUPS_FILE ONLY if missing or wiped (< 100 KB) — zero JSON.stringify RAM spike
          if (targetFile !== GROUPS_FILE && !isServerless) {
            try {
              const localExists = fs.existsSync(GROUPS_FILE);
              const localSize = localExists ? fs.statSync(GROUPS_FILE).size : 0;
              if (!localExists || (localSize < 100_000 && stat.size > 500_000)) {
                if (Array.isArray(parsed)) {
                  fs.copyFileSync(targetFile, GROUPS_FILE);
                } else {
                  fs.writeFileSync(GROUPS_FILE, JSON.stringify(groupsArray), 'utf-8');
                }
              }
            } catch {}
          }
          return groupsArray;
        }
      }
    }

    // Fallback: If a GitHub deployment wiped .data and no parent mirror exists yet, bootstrap from bundled master backup
    for (const backupFile of getBundledBackupCandidateFiles()) {
      try {
        if (fs.existsSync(backupFile)) {
          const raw = fs.readFileSync(backupFile, 'utf-8');
          if (!raw.trim()) continue;
          const parsed = JSON.parse(raw);
          const groupsArray: Group[] | null = Array.isArray(parsed)
            ? parsed
            : parsed && Array.isArray(parsed.groups)
            ? parsed.groups
            : null;
          if (Array.isArray(groupsArray) && groupsArray.length > 0) {
            saveGroupsToDiskSync(groupsArray);
            return groupsArray;
          }
        }
      } catch {}
    }

    return null;
  } catch (err) {
    console.warn('[GROUPS PERSISTENCE] Notice reading groups from disk:', err);
    return null;
  }
}

/**
 * Persists groups array to local storage AND mirrors to parent directory outside Git checkout so GitHub pushes never wipe groups.
 */
export function saveGroupsToDiskSync(groups: Group[]): boolean {
  try {
    ensureDataDir();
    if (!Array.isArray(groups)) return false;

    // Guard against accidentally overwriting a full dataset (>500KB) with an empty/placeholder array (<5 groups)
    if (groups.length < 5) {
      const existingFile = resolveGroupsReadFile();
      if (existingFile) {
        try {
          if (fs.statSync(existingFile).size > 500_000) {
            return false;
          }
        } catch {}
      }
    }

    let filePath = GROUPS_FILE;
    const serialized = JSON.stringify(groups);
    try {
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      fs.renameSync(tmpPath, filePath);
    } catch (writeErr: any) {
      if (writeErr?.code === 'EROFS' || writeErr?.code === 'EACCES') {
        filePath = path.join(TMP_DATA_DIR, 'nexus-groups.json');
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, serialized, 'utf-8');
      } else {
        throw writeErr;
      }
    }

    // Mirror to primary parent persistent directory outside the Git repo folder on Hostinger
    if (!isServerless && groups.length > 0) {
      for (const parentDir of [PARENT_PERSISTENT_DIR_1]) {
        try {
          if (!fs.existsSync(parentDir)) {
            fs.mkdirSync(parentDir, { recursive: true });
          }
          const parentTarget = path.join(parentDir, 'nexus-groups.json');
          const parentTmp = `${parentTarget}.tmp`;
          fs.writeFileSync(parentTmp, serialized, 'utf-8');
          fs.renameSync(parentTmp, parentTarget);
        } catch {}
      }
    }

    try {
      const stat = fs.statSync(filePath);
      globalPersistence.__glCachedDiskGroups = {
        mtime: stat.mtimeMs,
        file: filePath,
        data: groups,
      };
    } catch {}
    return true;
  } catch (err) {
    // Never crash group submission on serverless environments if disk write fails
    console.warn('[GROUPS PERSISTENCE] Notice saving groups to disk:', err);
    return true;
  }
}

export function saveGroupsToDiskAsync(groups: Group[]): Promise<boolean> {
  return Promise.resolve(saveGroupsToDiskSync(groups));
}

export const saveGroupsToDisk = saveGroupsToDiskSync;

export function scheduleGroupsPersistence(groups: Group[], _immediate = false): void {
  saveGroupsToDiskSync(groups);
}

export function flushGroupsPersistenceSync(): boolean {
  return true;
}

export function loadReportsFromDisk(): any[] | null {
  try {
    ensureDataDir();
    const targetFile = fs.existsSync(REPORTS_FILE) ? REPORTS_FILE : path.join('/tmp', '.data', 'nexus-reports.json');
    if (!fs.existsSync(targetFile)) return null;
    const stat = fs.statSync(targetFile);
    if (globalPersistence.__glCachedDiskReports && globalPersistence.__glCachedDiskReports.mtime === stat.mtimeMs) {
      return globalPersistence.__glCachedDiskReports.data;
    }
    const raw = fs.readFileSync(targetFile, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      globalPersistence.__glCachedDiskReports = {
        mtime: stat.mtimeMs,
        data: parsed,
      };
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveReportsToDisk(reports: any[]): boolean {
  try {
    ensureDataDir();
    let filePath = REPORTS_FILE;
    try {
      fs.writeFileSync(filePath, JSON.stringify(reports), 'utf-8');
    } catch {
      filePath = path.join('/tmp', '.data', 'nexus-reports.json');
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(reports), 'utf-8');
    }
    try {
      const stat = fs.statSync(filePath);
      globalPersistence.__glCachedDiskReports = {
        mtime: stat.mtimeMs,
        data: reports,
      };
    } catch {}
    return true;
  } catch (err) {
    console.warn('[GROUPS PERSISTENCE] Notice saving reports to disk:', err);
    return true;
  }
}

export function loadKeywordsFromDisk(): string[] | null {
  try {
    ensureDataDir();
    const targetFile = fs.existsSync(KEYWORDS_FILE) ? KEYWORDS_FILE : path.join('/tmp', '.data', 'nexus-keywords.json');
    if (!fs.existsSync(targetFile)) return null;
    const stat = fs.statSync(targetFile);
    if (globalPersistence.__glCachedDiskKeywords && globalPersistence.__glCachedDiskKeywords.mtime === stat.mtimeMs) {
      return globalPersistence.__glCachedDiskKeywords.data;
    }
    const raw = fs.readFileSync(targetFile, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      globalPersistence.__glCachedDiskKeywords = {
        mtime: stat.mtimeMs,
        data: parsed,
      };
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveKeywordsToDisk(keywords: string[]): boolean {
  try {
    ensureDataDir();
    let filePath = KEYWORDS_FILE;
    try {
      fs.writeFileSync(filePath, JSON.stringify(keywords), 'utf-8');
    } catch {
      filePath = path.join('/tmp', '.data', 'nexus-keywords.json');
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(keywords), 'utf-8');
    }
    try {
      const stat = fs.statSync(filePath);
      globalPersistence.__glCachedDiskKeywords = {
        mtime: stat.mtimeMs,
        data: keywords,
      };
    } catch {}
    return true;
  } catch (err) {
    console.warn('[GROUPS PERSISTENCE] Notice saving keywords to disk:', err);
    return true;
  }
}

export function clearPersistenceCache(): void {
  globalPersistence.__glCachedDiskGroups = null;
  globalPersistence.__glCachedDiskReports = null;
  globalPersistence.__glCachedDiskKeywords = null;
}
