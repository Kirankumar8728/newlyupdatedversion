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

const GROUPS_META_FILENAME = 'nexus-groups.meta.json';

interface GroupsFileMeta {
  count: number;
  savedAt: number;
  latestGroupAt: number;
}

function getCustomPersistentDir(): string {
  const envDir = String(process.env.GROUPLINKS_DATA_DIR || '').trim();
  return envDir ? path.resolve(envDir) : '';
}

function getExternalMirrorDirs(): string[] {
  return Array.from(
    new Set(
      [getCustomPersistentDir(), PARENT_PERSISTENT_DIR_1, HOME_PERSISTENT_DIR].filter(Boolean)
    )
  );
}

function getExternalPersistentCandidateFiles(): string[] {
  const cwd = process.cwd();
  const candidates = [
    ...(getCustomPersistentDir() ? [path.join(getCustomPersistentDir(), 'nexus-groups.json')] : []),
    path.join(PARENT_PERSISTENT_DIR_1, 'nexus-groups.json'),
    path.join(PARENT_PERSISTENT_DIR_2, 'nexus-groups.json'),
    ...(HOME_PERSISTENT_DIR ? [path.join(HOME_PERSISTENT_DIR, 'nexus-groups.json')] : []),
    path.resolve(cwd, '..', 'grouplinks.app', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html', '.data', 'nexus-groups.json'),
  ];
  return Array.from(new Set(candidates));
}

function getLocalPersistentCandidateFiles(): string[] {
  const candidates = [
    path.join(CWD_DATA_DIR, 'nexus-groups.json'),
    path.join(TMP_DATA_DIR, 'nexus-groups.json'),
  ];
  return Array.from(new Set(candidates));
}

function getMetaPathForGroupsFile(groupsFile: string): string | null {
  if (path.basename(groupsFile) !== 'nexus-groups.json') return null;
  return path.join(path.dirname(groupsFile), GROUPS_META_FILENAME);
}

function readGroupsFileMeta(groupsFile: string): GroupsFileMeta | null {
  try {
    const metaPath = getMetaPathForGroupsFile(groupsFile);
    if (!metaPath || !fs.existsSync(metaPath)) return null;
    const raw = fs.readFileSync(metaPath, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.count === 'number' &&
      typeof parsed.savedAt === 'number'
    ) {
      return {
        count: parsed.count,
        savedAt: parsed.savedAt,
        latestGroupAt: typeof parsed.latestGroupAt === 'number' ? parsed.latestGroupAt : 0,
      };
    }
  } catch {}
  return null;
}

function computeGroupsMeta(groups: Group[], savedAt = Date.now()): GroupsFileMeta {
  let latestGroupAt = 0;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g) continue;
    const ts = Date.parse(String(g.updatedAt || g.createdAt || g.publishedAt || '')) || 0;
    if (ts > latestGroupAt) latestGroupAt = ts;
  }
  return {
    count: groups.length,
    savedAt,
    latestGroupAt,
  };
}

function writeGroupsFileMeta(groupsFile: string, meta: GroupsFileMeta): void {
  try {
    const metaPath = getMetaPathForGroupsFile(groupsFile);
    if (!metaPath) return;
    const tmpPath = `${metaPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(meta), 'utf-8');
    fs.renameSync(tmpPath, metaPath);
  } catch {}
}

function parseGroupsJson(raw: string): { groups: Group[] | null; isRawArray: boolean } {
  if (!raw || !raw.trim()) return { groups: null, isRawArray: false };
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) {
    return { groups: parsed as Group[], isRawArray: true };
  }
  if (parsed && Array.isArray(parsed.groups)) {
    return { groups: parsed.groups as Group[], isRawArray: false };
  }
  return { groups: null, isRawArray: false };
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

interface CandidateInfo {
  file: string;
  size: number;
  mtimeMs: number;
  meta: GroupsFileMeta | null;
  isExternal: boolean;
}

function inspectCandidate(file: string, isExternal: boolean): CandidateInfo | null {
  try {
    if (!fs.existsSync(file)) return null;
    const stat = fs.statSync(file);
    if (stat.size <= 100) return null;
    return {
      file,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      meta: readGroupsFileMeta(file),
      isExternal,
    };
  } catch {
    return null;
  }
}

function pickBestCandidate(candidates: CandidateInfo[]): CandidateInfo | null {
  let best: CandidateInfo | null = null;
  for (const cand of candidates) {
    if (!best) {
      best = cand;
      continue;
    }

    // Prefer a real dataset (> 500 KB) over a tiny placeholder (< 100 KB)
    if (cand.size > 500_000 && best.size < 100_000) {
      best = cand;
      continue;
    }
    if (best.size > 500_000 && cand.size < 100_000) {
      continue;
    }

    // When both have sidecar metadata written by saveGroupsToDiskSync, trust true savedAt (immune to git deploy mtime resets!)
    if (cand.meta && best.meta) {
      if (cand.meta.savedAt > best.meta.savedAt) {
        best = cand;
      } else if (cand.meta.savedAt === best.meta.savedAt && cand.meta.count > best.meta.count) {
        best = cand;
      }
      continue;
    }

    // A file WITH live sidecar metadata always outranks a file without sidecar metadata (e.g., git-extracted file)
    if (cand.meta && !best.meta) {
      best = cand;
      continue;
    }
    if (!cand.meta && best.meta) {
      continue;
    }

    // Fallback when neither has a sidecar yet: prefer external persistent mirror over in-repo file (immune to git deploy mtime!), then larger/newer
    if (cand.isExternal && !best.isExternal) {
      if (cand.size >= best.size * 0.7) {
        best = cand;
      }
      continue;
    }
    if (!cand.isExternal && best.isExternal) {
      continue;
    }

    const isMuchLarger = cand.size > best.size * 2 && best.size < 500_000;
    const isComparableAndNewer = cand.size >= best.size * 0.7 && cand.mtimeMs > best.mtimeMs;
    if (isMuchLarger || isComparableAndNewer) {
      best = cand;
    }
  }
  return best;
}

/**
 * Resolves the authoritative groups file to read.
 *
 * CRITICAL DEPLOY SAFETY:
 * - Tier 1A (External Persistent Storage outside Git checkout: ../.grouplinks-data, $HOME/.grouplinks-data, GROUPLINKS_DATA_DIR)
 *   is immune to GitHub/Hostinger redeployments resetting files or mtimes inside process.cwd().
 * - Tier 1B (In-repo .data/nexus-groups.json) can ONLY outrank Tier 1A if it carries a live sidecar
 *   nexus-groups.meta.json with a strictly newer savedAt timestamp.
 * - Tier 2 (Bundled Master Backup) is ONLY used as a last-resort first-boot bootstrap when NO live
 *   persistent file (>= 100 KB) exists anywhere on the server.
 */
function resolveGroupsReadFile(): string | null {
  const externalCandidates = getExternalPersistentCandidateFiles()
    .map((f) => inspectCandidate(f, true))
    .filter((c): c is CandidateInfo => c !== null);

  const localCandidates = getLocalPersistentCandidateFiles()
    .map((f) => inspectCandidate(f, false))
    .filter((c): c is CandidateInfo => c !== null);

  const liveRealCandidates = [...externalCandidates, ...localCandidates].filter((c) => c.size >= 100_000);
  const bestLive = pickBestCandidate(liveRealCandidates);
  if (bestLive) {
    return bestLive.file;
  }

  // Tier 2: Last-resort fallback to bundled master backup ONLY if no real live dataset exists yet
  const backupCandidates = getBundledBackupCandidateFiles()
    .map((f) => inspectCandidate(f, false))
    .filter((c): c is CandidateInfo => c !== null);
  const bestBackup = pickBestCandidate(backupCandidates);
  if (bestBackup) {
    return bestBackup.file;
  }

  const anyLive = pickBestCandidate([...externalCandidates, ...localCandidates]);
  return anyLive ? anyLive.file : null;
}

function hydrateMissingMirrorsFromFile(
  sourceFile: string,
  groupsArray: Group[],
  isRawArray: boolean,
  sourceSize: number
): void {
  if (isServerless || groupsArray.length === 0) return;

  const meta = readGroupsFileMeta(sourceFile) || computeGroupsMeta(groupsArray);
  const allTargets = Array.from(
    new Set([
      GROUPS_FILE,
      ...getExternalMirrorDirs().map((dir) => path.join(dir, 'nexus-groups.json')),
    ])
  );

  for (const target of allTargets) {
    if (path.resolve(target) === path.resolve(sourceFile)) {
      if (!readGroupsFileMeta(target)) {
        writeGroupsFileMeta(target, meta);
      }
      continue;
    }
    try {
      const targetExists = fs.existsSync(target);
      const targetSize = targetExists ? fs.statSync(target).size : 0;
      const shouldHydrate =
        !targetExists ||
        (targetSize < 100_000 && (sourceSize > 500_000 || groupsArray.length >= 100));
      if (!shouldHydrate) continue;

      const targetDir = path.dirname(target);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      const tmpTarget = `${target}.tmp`;
      if (isRawArray) {
        fs.copyFileSync(sourceFile, tmpTarget);
      } else {
        fs.writeFileSync(tmpTarget, JSON.stringify(groupsArray), 'utf-8');
      }
      fs.renameSync(tmpTarget, target);
      writeGroupsFileMeta(target, meta);
    } catch {}
  }
}

/**
 * Non-destructively union-merges any diverged live persistent files (e.g. if .data/ and ../.grouplinks-data/
 * each received writes across a restart/deploy) so NO newly added group from either file is ever dropped.
 */
function mergeOtherLivePersistentFiles(primaryFile: string, primaryGroups: Group[]): { groups: Group[]; didMerge: boolean } {
  if (isServerless) return { groups: primaryGroups, didMerge: false };

  const primaryResolved = path.resolve(primaryFile);
  const isBundledBackup = getBundledBackupCandidateFiles().some(
    (b) => path.resolve(b) === primaryResolved
  );
  if (isBundledBackup) return { groups: primaryGroups, didMerge: false };

  const primaryMeta = readGroupsFileMeta(primaryFile);
  const primaryStatSize = (() => {
    try {
      return fs.statSync(primaryFile).size;
    } catch {
      return 0;
    }
  })();

  const otherLiveFiles = Array.from(
    new Set([...getExternalPersistentCandidateFiles(), ...getLocalPersistentCandidateFiles()])
  ).filter((f) => {
    if (path.resolve(f) === primaryResolved) return false;
    try {
      if (!fs.existsSync(f)) return false;
      const st = fs.statSync(f);
      if (st.size < 100_000) return false;
      const otherMeta = readGroupsFileMeta(f);
      // Fast skip if identical size & identical metadata
      if (
        st.size === primaryStatSize &&
        primaryMeta &&
        otherMeta &&
        primaryMeta.savedAt === otherMeta.savedAt &&
        primaryMeta.count === otherMeta.count
      ) {
        return false;
      }
      // Only inspect other live files that have live metadata OR are external mirrors
      const isExternal = getExternalPersistentCandidateFiles().some((e) => path.resolve(e) === path.resolve(f));
      return Boolean(otherMeta || isExternal);
    } catch {
      return false;
    }
  });

  if (otherLiveFiles.length === 0) {
    return { groups: primaryGroups, didMerge: false };
  }

  const byId = new Map<string, Group>();
  for (const g of primaryGroups) {
    if (g && g.id) byId.set(g.id, g);
  }

  let didMerge = false;
  for (const otherFile of otherLiveFiles) {
    try {
      const raw = fs.readFileSync(otherFile, 'utf-8');
      const { groups: otherGroups } = parseGroupsJson(raw);
      if (!otherGroups || otherGroups.length === 0) continue;

      for (const og of otherGroups) {
        if (!og || !og.id) continue;
        const existing = byId.get(og.id);
        if (!existing) {
          byId.set(og.id, og);
          didMerge = true;
        } else {
          const existingTs = Date.parse(String(existing.updatedAt || existing.createdAt || '')) || 0;
          const otherTs = Date.parse(String(og.updatedAt || og.createdAt || '')) || 0;
          if (otherTs > existingTs) {
            byId.set(og.id, og);
            didMerge = true;
          }
        }
      }
    } catch {}
  }

  if (!didMerge) {
    return { groups: primaryGroups, didMerge: false };
  }

  return { groups: Array.from(byId.values()), didMerge: true };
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
          const { groups: arr } = parseGroupsJson(raw);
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
          const { groups: fullArray } = parseGroupsJson(raw);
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
        const { groups: parsedGroups, isRawArray } = parseGroupsJson(raw);
        if (Array.isArray(parsedGroups) && parsedGroups.length > 0) {
          // Non-destructively merge any diverged live persistent files so zero newly added groups are ever dropped
          const { groups: finalGroups, didMerge } = mergeOtherLivePersistentFiles(targetFile, parsedGroups);

          if (didMerge) {
            saveGroupsToDiskSync(finalGroups);
            return finalGroups;
          }

          globalPersistence.__glCachedDiskGroups = {
            mtime: stat.mtimeMs,
            file: targetFile,
            data: finalGroups,
          };

          // Immediately hydrate local .data/ AND external persistent mirrors (../.grouplinks-data, $HOME/.grouplinks-data)
          // using lightweight byte-copy when any mirror is missing or wiped (< 100 KB) — zero JSON.stringify RAM spike!
          hydrateMissingMirrorsFromFile(targetFile, finalGroups, isRawArray, stat.size);

          return finalGroups;
        }
      }
    }

    // Fallback: If a GitHub deployment wiped .data and no parent mirror exists yet, bootstrap from bundled master backup
    for (const backupFile of getBundledBackupCandidateFiles()) {
      try {
        if (fs.existsSync(backupFile)) {
          const raw = fs.readFileSync(backupFile, 'utf-8');
          if (!raw.trim()) continue;
          const { groups: groupsArray } = parseGroupsJson(raw);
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

export interface SaveGroupsOptions {
  allowShrink?: boolean;
}

/**
 * Persists groups array to local storage AND mirrors to external persistent directories outside the Git checkout
 * (../.grouplinks-data, $HOME/.grouplinks-data, GROUPLINKS_DATA_DIR) alongside a nexus-groups.meta.json sidecar
 * so GitHub/Hostinger redeployments NEVER wipe or outrank newly added groups.
 */
export function saveGroupsToDiskSync(groups: Group[], options: SaveGroupsOptions = {}): boolean {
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

    // Anti-wipe / anti-truncation guard: never accidentally overwrite a live full dataset with an empty or truncated array
    if (!options.allowShrink) {
      const existingFile = resolveGroupsReadFile();
      if (existingFile) {
        try {
          const existingStat = fs.statSync(existingFile);
          const existingMeta = readGroupsFileMeta(existingFile);
          const existingCount = existingMeta?.count || 0;
          if (existingCount >= 100 && groups.length < Math.max(5, Math.floor(existingCount * 0.5))) {
            console.warn(
              `[GROUPS PERSISTENCE] Blocked accidental shrink from ${existingCount} to ${groups.length} groups.`
            );
            return false;
          }
          if (groups.length < 5 && existingStat.size > 500_000) {
            return false;
          }
        } catch {}
      }
    }

    const nowMs = Date.now();
    const meta = computeGroupsMeta(groups, nowMs);
    let filePath = GROUPS_FILE;
    const serialized = JSON.stringify(groups);
    try {
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      fs.renameSync(tmpPath, filePath);
      writeGroupsFileMeta(filePath, meta);
    } catch (writeErr: any) {
      if (writeErr?.code === 'EROFS' || writeErr?.code === 'EACCES') {
        filePath = path.join(TMP_DATA_DIR, 'nexus-groups.json');
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, serialized, 'utf-8');
        writeGroupsFileMeta(filePath, meta);
      } else {
        throw writeErr;
      }
    }

    // Mirror atomically to persistent directories outside the Git repo folder on Hostinger
    let primaryCachedFile = filePath;
    if (!isServerless && groups.length > 0) {
      const mirrorDirs = getExternalMirrorDirs();
      for (const parentDir of mirrorDirs) {
        try {
          if (!fs.existsSync(parentDir)) {
            fs.mkdirSync(parentDir, { recursive: true });
          }
          const parentTarget = path.join(parentDir, 'nexus-groups.json');
          const parentTmp = `${parentTarget}.tmp`;
          fs.writeFileSync(parentTmp, serialized, 'utf-8');
          fs.renameSync(parentTmp, parentTarget);
          writeGroupsFileMeta(parentTarget, meta);
          if (primaryCachedFile === filePath) {
            primaryCachedFile = parentTarget;
          }
        } catch {}
      }
    }

    try {
      const resolvedFile = resolveGroupsReadFile() || primaryCachedFile;
      const stat = fs.statSync(resolvedFile);
      globalPersistence.__glCachedDiskGroups = {
        mtime: stat.mtimeMs,
        file: resolvedFile,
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

export function saveGroupsToDiskAsync(groups: Group[], options?: SaveGroupsOptions): Promise<boolean> {
  return Promise.resolve(saveGroupsToDiskSync(groups, options));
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
