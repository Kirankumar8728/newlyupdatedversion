import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getPool } from './db';
import { roundCredits } from './user-dal';
import { getFullRewardSettings } from './economy-settings';

export type EarnTaskType =
  | 'daily_checkin'
  | 'join_group'
  | 'rate_group'
  | 'share_social'
  | 'report_link'
  | 'review_platform';

export interface EarnTaskConfig {
  taskType: EarnTaskType;
  label: string;
  reward: number;
  cadence: 'once' | 'daily';
  reasonTemplate: (groupTitle?: string) => string;
}

export const EARN_TASK_CONFIGS: Record<EarnTaskType, EarnTaskConfig> = {
  daily_checkin: {
    taskType: 'daily_checkin',
    label: 'Daily Check-In',
    reward: 2,
    cadence: 'daily',
    reasonTemplate: () => 'Daily check-in loyalty credit reward [daily_checkin]',
  },
  join_group: {
    taskType: 'join_group',
    label: 'Join Our Official Partner Channel',
    reward: 2,
    cadence: 'once',
    reasonTemplate: (groupTitle) =>
      `One-time bonus credits for joining partner channel: "${groupTitle || 'Official Partner Channel'}" [join_group]`,
  },
  rate_group: {
    taskType: 'rate_group',
    label: 'Rate and Comment on 5 Groups',
    reward: 3,
    cadence: 'daily',
    reasonTemplate: (groupTitle) =>
      `Daily rating & comment contribution credits: "${groupTitle || 'Directory Communities'}" [rate_group]`,
  },
  share_social: {
    taskType: 'share_social',
    label: 'Share Directory Page',
    reward: 1,
    cadence: 'daily',
    reasonTemplate: () => 'Daily bonus: Shared GroupLinks directory page [share_social]',
  },
  report_link: {
    taskType: 'report_link',
    label: 'Report Broken / Spam Invite Links',
    reward: 1,
    cadence: 'daily',
    reasonTemplate: () => 'Daily QA bonus: Reported broken or spam invite link [report_link]',
  },
  review_platform: {
    taskType: 'review_platform',
    label: 'Submit Platform Feedback',
    reward: 1,
    cadence: 'once',
    reasonTemplate: () => 'One-time bonus: Submitted GroupLinks platform feedback [review_platform]',
  },
};

export const VISITOR_SHARE_REWARD_CREDITS = 0.25;
export const VISITOR_SHARE_MIN_PAGES_EXCEEDED = 3; // Default: Must view MORE than 3 pages (>= 4 distinct pages)

export function getEarnTaskConfig(taskType: EarnTaskType): EarnTaskConfig {
  const base = EARN_TASK_CONFIGS[taskType];
  const rewards = getFullRewardSettings();
  const rewardMap: Record<EarnTaskType, number> = {
    daily_checkin: rewards.dailyCheckinReward,
    join_group: rewards.joinPartnerChannelReward,
    rate_group: rewards.rateGroupsTaskReward,
    share_social: rewards.shareDirectoryTaskReward,
    report_link: rewards.reportLinkTaskReward,
    review_platform: rewards.reviewPlatformTaskReward,
  };
  return {
    ...base,
    reward: rewardMap[taskType] ?? base.reward,
  };
}

export function getVisitorShareConfig(): { rewardPerVisitor: number; requiredPages: number } {
  const rewards = getFullRewardSettings();
  return {
    rewardPerVisitor: rewards.visitorShareReward,
    requiredPages: Math.max(1, Math.round(rewards.visitorShareRequiredPages || 4)),
  };
}

interface UserTaskClaimEntry {
  claimedAt: string;
  dayKey: string;
  reward: number;
}

type EarnTasksFileShape = Record<string, Partial<Record<EarnTaskType, UserTaskClaimEntry>>>;

interface VisitorShareRecord {
  id: string;
  referrerUserId: string;
  referrerCode: string;
  visitorId: string;
  ipHash: string;
  dayKey: string;
  pagesViewed: string[];
  converted: boolean;
  rewardAmount: number;
  createdAt: string;
  convertedAt?: string;
}

interface VisitorSharesFileShape {
  records: VisitorShareRecord[];
}

const DATA_DIR = path.join(process.cwd(), '.data');
const EARN_TASKS_FILE = path.join(DATA_DIR, 'earn-tasks.json');
const VISITOR_SHARES_FILE = path.join(DATA_DIR, 'visitor-shares.json');

const globalForEarnTasks = globalThis as unknown as {
  _earnTasksCache?: EarnTasksFileShape;
  _visitorSharesCache?: VisitorSharesFileShape;
};

/**
 * Returns YYYY-MM-DD in Asia/Kolkata so daily resets align cleanly with IST.
 */
export function getTodayDayKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year')?.value || '2026';
  const m = parts.find(p => p.type === 'month')?.value || '01';
  const d = parts.find(p => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadEarnTasks(): EarnTasksFileShape {
  if (globalForEarnTasks._earnTasksCache) return globalForEarnTasks._earnTasksCache;
  try {
    if (fs.existsSync(EARN_TASKS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(EARN_TASKS_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        globalForEarnTasks._earnTasksCache = parsed;
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[earn-tasks-store] Failed to load earn-tasks.json:', err);
  }
  globalForEarnTasks._earnTasksCache = {};
  return globalForEarnTasks._earnTasksCache;
}

function saveEarnTasks(data: EarnTasksFileShape): void {
  globalForEarnTasks._earnTasksCache = data;
  try {
    ensureDataDir();
    fs.writeFileSync(EARN_TASKS_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[earn-tasks-store] Failed to save earn-tasks.json:', err);
  }
}

function loadVisitorShares(): VisitorSharesFileShape {
  if (globalForEarnTasks._visitorSharesCache) return globalForEarnTasks._visitorSharesCache;
  try {
    if (fs.existsSync(VISITOR_SHARES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VISITOR_SHARES_FILE, 'utf-8'));
      if (parsed && Array.isArray(parsed.records)) {
        globalForEarnTasks._visitorSharesCache = parsed;
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[earn-tasks-store] Failed to load visitor-shares.json:', err);
  }
  globalForEarnTasks._visitorSharesCache = { records: [] };
  return globalForEarnTasks._visitorSharesCache;
}

function saveVisitorShares(data: VisitorSharesFileShape): void {
  globalForEarnTasks._visitorSharesCache = data;
  try {
    ensureDataDir();
    fs.writeFileSync(VISITOR_SHARES_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[earn-tasks-store] Failed to save visitor-shares.json:', err);
  }
}

/**
 * Checks whether a user has already claimed a task (checks disk store AND MySQL ledger).
 */
export async function hasUserClaimedTask(userId: string, taskType: EarnTaskType): Promise<boolean> {
  if (!(taskType in EARN_TASK_CONFIGS)) return true;
  const cfg = getEarnTaskConfig(taskType);
  if (!cfg) return true;
  const today = getTodayDayKey();

  // 1. Check disk/memory store
  const store = loadEarnTasks();
  const userEntry = store[userId]?.[taskType];
  if (userEntry) {
    if (cfg.cadence === 'once') return true;
    if (cfg.cadence === 'daily' && userEntry.dayKey === today) return true;
  }

  // 2. Also verify against MySQL credit_ledger so restarts/DB persistence cannot grant duplicate rewards
  const pool = getPool();
  if (pool) {
    try {
      const sql =
        cfg.cadence === 'once'
          ? 'SELECT id, created_at FROM credit_ledger WHERE user_id = ? AND reason LIKE ? LIMIT 1'
          : 'SELECT id, created_at FROM credit_ledger WHERE user_id = ? AND reason LIKE ? AND created_at >= NOW() - INTERVAL 1 DAY LIMIT 1';
      const [rows]: any = await pool.query(sql, [userId, `%[${taskType}]%`]);
      if (Array.isArray(rows) && rows.length > 0) {
        // Hydrate local store so subsequent checks are instant
        recordTaskClaimed(userId, taskType, cfg.reward);
        return true;
      }
    } catch (err) {
      console.warn('[earn-tasks-store] MySQL check notice:', err);
    }
  }

  return false;
}

export function recordTaskClaimed(userId: string, taskType: EarnTaskType, reward: number): void {
  const store = loadEarnTasks();
  if (!store[userId]) {
    store[userId] = {};
  }
  store[userId][taskType] = {
    claimedAt: new Date().toISOString(),
    dayKey: getTodayDayKey(),
    reward,
  };
  saveEarnTasks(store);
}

export interface TaskClaimStatusMap {
  [taskType: string]: {
    claimed: boolean;
    cadence: 'once' | 'daily';
    reward: number;
    lastClaimedAt?: string;
  };
}

export async function getUserTaskClaimStatus(userId: string): Promise<TaskClaimStatusMap> {
  const result: TaskClaimStatusMap = {};
  const store = loadEarnTasks();
  const userTasks = store[userId] || {};

  const taskTypes = Object.keys(EARN_TASK_CONFIGS) as EarnTaskType[];
  for (const t of taskTypes) {
    const cfg = getEarnTaskConfig(t);
    const claimed = await hasUserClaimedTask(userId, t);
    result[t] = {
      claimed,
      cadence: cfg.cadence,
      reward: cfg.reward,
      lastClaimedAt: userTasks[t]?.claimedAt,
    };
  }
  return result;
}

export function hashVisitorIp(ip: string): string {
  return crypto.createHash('sha256').update(`gl_vshare:${ip}`).digest('hex').slice(0, 24);
}

export function normalizeVisitedPage(pagePath: string): string {
  if (!pagePath || typeof pagePath !== 'string') return '/';
  const cleaned = pagePath.split('?')[0].split('#')[0].trim().toLowerCase();
  if (!cleaned.startsWith('/')) return `/${cleaned}`;
  return cleaned.length > 1 ? cleaned.replace(/\/+$/, '') : '/';
}

/**
 * Tracks a page view from a visitor who arrived via a user's Visitor Link Share (`?vref=<code>`).
 * When the visitor views MORE than 3 distinct pages (>= 4 distinct pages), qualifies them as a
 * successful visitor and signals that +0.25 credits should be awarded to the referrer.
 */
export function trackVisitorSharePageView(params: {
  referrerUserId: string;
  referrerCode: string;
  visitorId: string;
  ip: string;
  pagePath: string;
  currentUserId?: string | null;
}): {
  tracked: boolean;
  pagesCount: number;
  newlyQualified: boolean;
  alreadyQualified: boolean;
  rewardAmount: number;
  blockedReason?: string;
} {
  const { referrerUserId, referrerCode, visitorId, ip, pagePath, currentUserId } = params;

  if (currentUserId && currentUserId === referrerUserId) {
    return {
      tracked: false,
      pagesCount: 0,
      newlyQualified: false,
      alreadyQualified: false,
      rewardAmount: 0,
      blockedReason: 'Self-referrals are not counted.',
    };
  }

  const normalizedPath = normalizeVisitedPage(pagePath);
  const ipHash = hashVisitorIp(ip);
  const dayKey = getTodayDayKey();
  const data = loadVisitorShares();

  let record = data.records.find(
    r => r.referrerUserId === referrerUserId && r.visitorId === visitorId
  );

  if (!record) {
    record = {
      id: `vs_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      referrerUserId,
      referrerCode,
      visitorId,
      ipHash,
      dayKey,
      pagesViewed: [normalizedPath],
      converted: false,
      rewardAmount: 0,
      createdAt: new Date().toISOString(),
    };
    data.records.push(record);
  } else {
    if (!record.pagesViewed.includes(normalizedPath)) {
      record.pagesViewed.push(normalizedPath);
    }
  }

  if (record.converted) {
    saveVisitorShares(data);
    return {
      tracked: true,
      pagesCount: record.pagesViewed.length,
      newlyQualified: false,
      alreadyQualified: true,
      rewardAmount: 0,
    };
  }

  const visitorCfg = getVisitorShareConfig();

  // Must view at least requiredPages distinct pages (default >= 4 pages)
  if (record.pagesViewed.length >= visitorCfg.requiredPages) {
    // Anti-abuse: max 1 converted visitor per IP per day per referrer
    const duplicateIpToday = data.records.some(
      r =>
        r.id !== record!.id &&
        r.referrerUserId === referrerUserId &&
        r.ipHash === ipHash &&
        r.dayKey === dayKey &&
        r.converted
    );

    if (duplicateIpToday) {
      saveVisitorShares(data);
      return {
        tracked: true,
        pagesCount: record.pagesViewed.length,
        newlyQualified: false,
        alreadyQualified: false,
        rewardAmount: 0,
        blockedReason: 'Duplicate IP conversion limit for today.',
      };
    }

    record.converted = true;
    record.rewardAmount = visitorCfg.rewardPerVisitor;
    record.convertedAt = new Date().toISOString();
    saveVisitorShares(data);

    return {
      tracked: true,
      pagesCount: record.pagesViewed.length,
      newlyQualified: true,
      alreadyQualified: false,
      rewardAmount: visitorCfg.rewardPerVisitor,
    };
  }

  saveVisitorShares(data);
  return {
    tracked: true,
    pagesCount: record.pagesViewed.length,
    newlyQualified: false,
    alreadyQualified: false,
    rewardAmount: 0,
  };
}

export interface VisitorShareStats {
  totalClicks: number;
  successfulVisitors: number;
  pendingVisitors: number;
  totalCreditsEarned: number;
  todaySuccessfulVisitors: number;
  rewardPerVisitor: number;
  requiredPages: number;
}

export function getVisitorShareStats(userId: string): VisitorShareStats {
  const data = loadVisitorShares();
  const today = getTodayDayKey();
  const mine = data.records.filter(r => r.referrerUserId === userId);
  const converted = mine.filter(r => r.converted);
  const todayConverted = converted.filter(r => r.dayKey === today);
  const visitorCfg = getVisitorShareConfig();
  const totalCredits = roundCredits(
    converted.reduce((sum, r) => sum + (Number(r.rewardAmount) || visitorCfg.rewardPerVisitor), 0)
  );

  return {
    totalClicks: mine.length,
    successfulVisitors: converted.length,
    pendingVisitors: Math.max(0, mine.length - converted.length),
    totalCreditsEarned: totalCredits,
    todaySuccessfulVisitors: todayConverted.length,
    rewardPerVisitor: visitorCfg.rewardPerVisitor,
    requiredPages: visitorCfg.requiredPages,
  };
}
