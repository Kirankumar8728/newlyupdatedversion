import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Group } from '../types';

// Only default to /tmp on strictly read-only serverless runtimes (Vercel); on Hostinger/VPS production use persistent process.cwd()/.data, parent ../.grouplinks-data, AND $HOME/.grouplinks-data (which survive GitHub redeployments)
const isServerless = process.env.VERCEL === '1';
const CWD_DATA_DIR = path.join(process.cwd(), '.data');
const PARENT_PERSISTENT_DIR_1 = path.resolve(process.cwd(), '..', '.grouplinks-data');
const PARENT_PERSISTENT_DIR_2 = path.resolve(process.cwd(), '..', '..', '.grouplinks-data');
const HOME_PERSISTENT_DIR = (() => {
  try {
    const home = os.homedir();
    return home ? path.join(home, '.grouplinks-data') : '';
  } catch {
    return '';
  }
})();
const TMP_DATA_DIR = path.join('/tmp', '.data');
const DATA_DIR = isServerless ? TMP_DATA_DIR : CWD_DATA_DIR;
const GROUPS_FILE = path.join(DATA_DIR, 'nexus-groups.json');
const AISTUDIO_PREVIEW_FILE = path.join(DATA_DIR, 'aistudio-preview-groups.json');
const AISTUDIO_PREVIEW_LIMIT = 20;
const REPORTS_FILE = path.join(DATA_DIR, 'nexus-reports.json');
const KEYWORDS_FILE = path.join(DATA_DIR, 'nexus-keywords.json');

/**
 * Returns true ONLY while editing/previewing inside AI Studio.
 * On Hostinger or any production deployment, returns false so all 15,000+ groups load normally.
 */
export function isAiStudioPreviewMode(): boolean {
  if (process.env.FORCE_FULL_GROUPS === 'true') return false;
  const appUrl = String(process.env.APP_URL || '').toLowerCase();
  return Boolean(
    process.env.APPLET_ID ||
    appUrl.includes('ais-dev-') ||
    appUrl.includes('ais-pre-')
  );
}

function isAdultRecord(g: Group | null | undefined): boolean {
  if (!g) return false;
  if (g.isNsfw) return true;
  const cat = String(g.category || '').trim().toLowerCase();
  return ['adult / 18+', 'adult', '18+', 'nsfw', 'adult / nsfw', 'adult 18+'].includes(cat);
}

/**
 * Picks up to 20 diverse, active, high-quality groups across platforms (15 main + 5 adult)
 * for lightweight AI Studio editing so both grouplinks.app and adult.grouplinks.app preview cleanly.
 */
function pickDiversePreviewGroups(allGroups: Group[], limit = AISTUDIO_PREVIEW_LIMIT): Group[] {
  const active = allGroups.filter(
    (g) => g && g.isActive !== false && !g.isExpired && g.status !== 'rejected'
  );
  const pool = active.length >= limit ? active : allGroups.filter(Boolean);

  const pickByPlatform = (subset: Group[], maxCount: number, seenIds: Set<string>): Group[] => {
    const byPlatform = new Map<string, Group[]>();
    for (const g of subset) {
      const plat = String(g.platform || 'other').toLowerCase();
      const list = byPlatform.get(plat) || [];
      list.push(g);
      byPlatform.set(plat, list);
    }
    for (const list of byPlatform.values()) {
      list.sort((a, b) => {
        const scoreA = (a.verified ? 2 : 0) + ((a.description || '').trim().length >= 60 ? 2 : 0) + (a.featured ? 1 : 0);
        const scoreB = (b.verified ? 2 : 0) + ((b.description || '').trim().length >= 60 ? 2 : 0) + (b.featured ? 1 : 0);
        return scoreB - scoreA;
      });
    }
    const picked: Group[] = [];
    const platformKeys = Array.from(byPlatform.keys());
    let round = 0;
    while (picked.length < maxCount && platformKeys.length > 0) {
      let addedInRound = false;
      for (const key of platformKeys) {
        if (picked.length >= maxCount) break;
        const list = byPlatform.get(key) || [];
        if (round < list.length) {
          const candidate = list[round];
          if (candidate && !seenIds.has(candidate.id)) {
            seenIds.add(candidate.id);
            picked.push(candidate);
            addedInRound = true;
          }
        }
      }
      if (!addedInRound) break;
      round++;
    }
    return picked;
  };

  const seenIds = new Set<string>();
  const adultPool = pool.filter((g) => isAdultRecord(g));
  const mainPool = pool.filter((g) => !isAdultRecord(g));

  const adultTarget = Math.min(5, adultPool.length);
  const mainTarget = Math.max(0, limit - adultTarget);

  const pickedMain = pickByPlatform(mainPool, mainTarget, seenIds);
  const pickedAdult = pickByPlatform(adultPool, adultTarget, seenIds);

  return [...pickedMain, ...pickedAdult].slice(0, limit);
}

function getPersistentCandidateFiles(): string[] {
  const cwd = process.cwd();
  const candidates = [
    path.join(CWD_DATA_DIR, 'nexus-groups.json'),
    path.join(PARENT_PERSISTENT_DIR_1, 'nexus-groups.json'),
    path.join(PARENT_PERSISTENT_DIR_2, 'nexus-groups.json'),
    ...(HOME_PERSISTENT_DIR ? [path.join(HOME_PERSISTENT_DIR, 'nexus-groups.json')] : []),
    path.resolve(cwd, '..', 'grouplinks.app', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.join(TMP_DATA_DIR, 'nexus-groups.json'),
  ];
  return Array.from(new Set(candidates));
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

/**
 * Resolves the authoritative groups file to read.
 *
 * CRITICAL DEPLOY SAFETY:
 * - Tier 1 (Live Persistent Storage) ALWAYS takes priority over the static bundled backup!
 *   Previously, comparing bundled backup mtime against live persistent files caused every GitHub
 *   deploy (which extracts the static backup with a brand-new mtime) to overwrite newly added
 *   production groups on Hostinger.
 * - Tier 2 (Bundled Master Backup) is ONLY used as a last-resort bootstrap when NO live persistent
 *   file with real data (>= 100 KB) exists on the server.
 */
function resolveGroupsReadFile(): string | null {
  const pickBestFromList = (files: string[]): { file: string | null; size: number } => {
    let bestFile: string | null = null;
    let bestSize = 0;
    let bestMtime = 0;

    for (const file of files) {
      try {
        if (fs.existsSync(file)) {
          const stat = fs.statSync(file);
          if (stat.size > 100) {
            // If current best is a tiny git-reset placeholder (< 100 KB) and this candidate has a real dataset (> 500 KB), prefer the full dataset
            const isCandidateMuchLarger = stat.size > bestSize * 2 && bestSize < 500_000;
            // Among real persistent datasets of comparable size, prefer the most recently modified live file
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

    return { file: bestFile, size: bestSize };
  };

  // Tier 1: Live persistent files outside/inside project (.data, ../.grouplinks-data, $HOME/.grouplinks-data)
  const live = pickBestFromList(getPersistentCandidateFiles());
  if (live.file && live.size >= 100_000) {
    return live.file;
  }

  // Tier 2: Last-resort fallback to bundled master backup ONLY if no real live dataset exists yet
  const backup = pickBestFromList(getBundledBackupCandidateFiles());
  if (backup.file) {
    return backup.file;
  }

  return live.file;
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
    if (isAiStudioPreviewMode() && fs.existsSync(AISTUDIO_PREVIEW_FILE)) {
      return fs.statSync(AISTUDIO_PREVIEW_FILE).mtimeMs;
    }
    const targetFile = resolveGroupsReadFile();
    if (!targetFile) return 0;
    return fs.statSync(targetFile).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Loads persisted groups from disk cache (shared across all Next.js route bundles via globalThis).
 * - In AI Studio preview/editing: loads a fast 20-group preview file (.data/aistudio-preview-groups.json).
 * - On Hostinger production: loads the full 15,000+ group dataset with auto-recovery from persistent storage / backup.
 */
export function loadGroupsFromDisk(): Group[] | null {
  try {
    ensureDataDir();

    // Lightweight 20-group mode while editing on AI Studio (never runs on Hostinger production)
    if (isAiStudioPreviewMode()) {
      if (fs.existsSync(AISTUDIO_PREVIEW_FILE)) {
        const stat = fs.statSync(AISTUDIO_PREVIEW_FILE);
        const existingCache = globalPersistence.__glCachedDiskGroups;
        if (
          existingCache &&
          existingCache.mtime === stat.mtimeMs &&
          existingCache.file === AISTUDIO_PREVIEW_FILE &&
          existingCache.data.length > 0
        ) {
          return existingCache.data;
        }
        const raw = fs.readFileSync(AISTUDIO_PREVIEW_FILE, 'utf-8');
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          const arr: Group[] | null = Array.isArray(parsed)
            ? parsed
            : parsed && Array.isArray(parsed.groups)
            ? parsed.groups
            : null;
          if (Array.isArray(arr) && arr.length > 0 && arr.some((g) => isAdultRecord(g))) {
            globalPersistence.__glCachedDiskGroups = {
              mtime: stat.mtimeMs,
              file: AISTUDIO_PREVIEW_FILE,
              data: arr,
            };
            return arr;
          }
        }
      }

      // First-time bootstrap in AI Studio: extract 20 diverse groups once from full dataset into AISTUDIO_PREVIEW_FILE
      const sourceFile = resolveGroupsReadFile();
      if (sourceFile && fs.existsSync(sourceFile)) {
        const raw = fs.readFileSync(sourceFile, 'utf-8');
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          const fullArray: Group[] | null = Array.isArray(parsed)
            ? parsed
            : parsed && Array.isArray(parsed.groups)
            ? parsed.groups
            : null;
          if (Array.isArray(fullArray) && fullArray.length > 0) {
            const sample = pickDiversePreviewGroups(fullArray, AISTUDIO_PREVIEW_LIMIT);
            try {
              fs.writeFileSync(AISTUDIO_PREVIEW_FILE, JSON.stringify(sample, null, 2), 'utf-8');
              const stat = fs.statSync(AISTUDIO_PREVIEW_FILE);
              globalPersistence.__glCachedDiskGroups = {
                mtime: stat.mtimeMs,
                file: AISTUDIO_PREVIEW_FILE,
                data: sample,
              };
            } catch {}
            return sample;
          }
        }
      }
      return null;
    }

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

    // In AI Studio preview mode, persist edits only to the lightweight preview file (never touch production 15k files)
    if (isAiStudioPreviewMode()) {
      const serialized = JSON.stringify(groups, null, 2);
      const tmpPath = `${AISTUDIO_PREVIEW_FILE}.tmp`;
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      fs.renameSync(tmpPath, AISTUDIO_PREVIEW_FILE);
      try {
        const stat = fs.statSync(AISTUDIO_PREVIEW_FILE);
        globalPersistence.__glCachedDiskGroups = {
          mtime: stat.mtimeMs,
          file: AISTUDIO_PREVIEW_FILE,
          data: groups,
        };
      } catch {}
      return true;
    }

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

    // Mirror to persistent directories outside the Git repo folder on Hostinger (parent dir + $HOME/.grouplinks-data)
    if (!isServerless && groups.length > 0) {
      const mirrorDirs = Array.from(
        new Set([PARENT_PERSISTENT_DIR_1, HOME_PERSISTENT_DIR].filter(Boolean))
      );
      for (const parentDir of mirrorDirs) {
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
