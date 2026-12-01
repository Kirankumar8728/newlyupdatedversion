import fs from 'fs';
import path from 'path';
import {
  PlatformRewardSettings,
  CustomPointsConfig,
  CustomPointsTier,
} from '@/src/types/user';
import { BOOST_PLANS, BoostPlan } from '@/src/utils/boostPlans';
import { POINTS_PACKAGES, PointsPackage } from '@/src/utils/pointsPackages';
import {
  PaymentSettings,
  getPaymentSettings,
  updatePaymentSettings,
  DEFAULT_PAYMENT_SETTINGS,
} from './payment-settings';

export interface PlatformEconomySettings {
  rewards: PlatformRewardSettings;
  pointsPackages: PointsPackage[];
  customPoints: CustomPointsConfig;
  boostPlans: BoostPlan[];
  payment: PaymentSettings;
  updatedAt: string;
}

export const DEFAULT_REWARD_SETTINGS: PlatformRewardSettings = {
  signupBonus: 50,
  referralReward: 5,
  referredUserExtraBonus: 0,

  upvoteReward: 1,
  shareReward: 1,
  ratingReward: 1,
  commentReward: 1,
  groupSubmitReward: 5,
  claimCommunityReward: 5,
  promotionVerifiedReward: 50,

  dailyCheckinReward: 2,
  joinPartnerChannelReward: 2,
  rateGroupsTaskReward: 3,
  shareDirectoryTaskReward: 1,
  reportLinkTaskReward: 1,
  reviewPlatformTaskReward: 1,

  visitorShareReward: 0.25,
  visitorShareRequiredPages: 4,
  referralValidVisitorReward: 0.01,
  referralDailyCap: 500,
  referralMonthlyCap: 10000,
  referralProgramEnabled: true,
};

export const DEFAULT_CUSTOM_POINTS_CONFIG: CustomPointsConfig = {
  minAmount: 20,
  pointsPerUnit: 1,
  tiers: [
    { minAmount: 80, bonusPercent: 15 },
    { minAmount: 150, bonusPercent: 20 },
    { minAmount: 350, bonusPercent: 30 },
    { minAmount: 800, bonusPercent: 40 },
  ],
};

const DATA_DIR = path.join(process.cwd(), '.data');
const ECONOMY_FILE = path.join(DATA_DIR, 'economy-settings.json');

interface PersistedEconomyDiskShape {
  rewards?: Partial<PlatformRewardSettings>;
  pointsPackages?: PointsPackage[];
  customPoints?: CustomPointsConfig;
  boostPlans?: BoostPlan[];
  updatedAt?: string;
}

const globalForEconomy = globalThis as unknown as {
  _economySettingsCache?: PersistedEconomyDiskShape;
  _economyFileMtimeMs?: number;
};

function clampNum(val: unknown, fallback: number, min: number, max: number, decimals = 2): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizeRewards(
  raw: Partial<PlatformRewardSettings> | undefined,
  base: PlatformRewardSettings = DEFAULT_REWARD_SETTINGS
): PlatformRewardSettings {
  const src = raw || {};
  return {
    signupBonus: clampNum(src.signupBonus, base.signupBonus, 0, 100000, 2),
    referralReward: clampNum(src.referralReward, base.referralReward, 0, 100000, 2),
    referredUserExtraBonus: clampNum(src.referredUserExtraBonus, base.referredUserExtraBonus, 0, 100000, 2),

    upvoteReward: clampNum(src.upvoteReward, base.upvoteReward, 0, 10000, 2),
    shareReward: clampNum(src.shareReward, base.shareReward, 0, 10000, 2),
    ratingReward: clampNum(src.ratingReward, base.ratingReward, 0, 10000, 2),
    commentReward: clampNum(src.commentReward, base.commentReward, 0, 10000, 2),
    groupSubmitReward: clampNum(src.groupSubmitReward, base.groupSubmitReward, 0, 10000, 2),
    claimCommunityReward: clampNum(src.claimCommunityReward, base.claimCommunityReward, 0, 10000, 2),
    promotionVerifiedReward: clampNum(src.promotionVerifiedReward, base.promotionVerifiedReward, 0, 100000, 2),

    dailyCheckinReward: clampNum(src.dailyCheckinReward, base.dailyCheckinReward, 0, 10000, 2),
    joinPartnerChannelReward: clampNum(src.joinPartnerChannelReward, base.joinPartnerChannelReward, 0, 10000, 2),
    rateGroupsTaskReward: clampNum(src.rateGroupsTaskReward, base.rateGroupsTaskReward, 0, 10000, 2),
    shareDirectoryTaskReward: clampNum(src.shareDirectoryTaskReward, base.shareDirectoryTaskReward, 0, 10000, 2),
    reportLinkTaskReward: clampNum(src.reportLinkTaskReward, base.reportLinkTaskReward, 0, 10000, 2),
    reviewPlatformTaskReward: clampNum(src.reviewPlatformTaskReward, base.reviewPlatformTaskReward, 0, 10000, 2),

    visitorShareReward: clampNum(src.visitorShareReward, base.visitorShareReward, 0, 1000, 2),
    visitorShareRequiredPages: clampInt(src.visitorShareRequiredPages, base.visitorShareRequiredPages, 1, 50),
    referralValidVisitorReward: clampNum(src.referralValidVisitorReward, base.referralValidVisitorReward, 0, 1000, 4),
    referralDailyCap: clampNum(src.referralDailyCap, base.referralDailyCap, 0, 1000000, 2),
    referralMonthlyCap: clampNum(src.referralMonthlyCap, base.referralMonthlyCap, 0, 10000000, 2),
    referralProgramEnabled: typeof src.referralProgramEnabled === 'boolean'
      ? src.referralProgramEnabled
      : base.referralProgramEnabled,
  };
}

function sanitizePointsPackages(raw: unknown): PointsPackage[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return POINTS_PACKAGES.map(p => ({ ...p }));
  }

  const seenIds = new Set<string>();
  const cleaned: PointsPackage[] = [];

  for (let i = 0; i < raw.length && cleaned.length < 24; i++) {
    const item: any = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rawId = String(item.id || `pack_custom_${i + 1}`)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 48);
    const id = seenIds.has(rawId) ? `${rawId}_${i + 1}` : rawId;
    seenIds.add(id);

    const points = clampNum(item.points, 50, 1, 10000000, 2);
    const bonusPoints = clampNum(item.bonusPoints, 0, 0, 10000000, 2);
    const price = clampNum(item.price, 49, 1, 10000000, 2);
    const totalPoints = points + bonusPoints;
    const computedSavings = totalPoints > 0 && price > 0
      ? Math.max(0, Math.min(99, Math.round(((totalPoints - price) / totalPoints) * 100)))
      : 0;
    const savingsPercentage = item.savingsPercentage !== undefined
      ? clampInt(item.savingsPercentage, computedSavings, 0, 99)
      : computedSavings;

    cleaned.push({
      id,
      name: String(item.name || 'Points Pack').trim().slice(0, 80) || 'Points Pack',
      points,
      bonusPoints,
      price,
      popular: Boolean(item.popular),
      bestValue: Boolean(item.bestValue),
      description: String(item.description || '').trim().slice(0, 220),
      savingsPercentage,
      badge: item.badge ? String(item.badge).trim().slice(0, 40) : undefined,
      iconName: item.iconName ? String(item.iconName).trim().slice(0, 40) : undefined,
    });
  }

  return cleaned.length > 0 ? cleaned : POINTS_PACKAGES.map(p => ({ ...p }));
}

function sanitizeCustomPoints(raw: unknown): CustomPointsConfig {
  const src: any = raw && typeof raw === 'object' ? raw : {};
  const minAmount = clampInt(src.minAmount, DEFAULT_CUSTOM_POINTS_CONFIG.minAmount, 1, 100000);
  const pointsPerUnit = clampNum(src.pointsPerUnit, DEFAULT_CUSTOM_POINTS_CONFIG.pointsPerUnit, 0.01, 1000, 2);

  let tiers: CustomPointsTier[] = DEFAULT_CUSTOM_POINTS_CONFIG.tiers.map(t => ({ ...t }));
  if (Array.isArray(src.tiers)) {
    const parsedTiers = src.tiers
      .filter((t: any) => t && typeof t === 'object')
      .map((t: any) => ({
        minAmount: clampInt(t.minAmount, 50, 1, 1000000),
        bonusPercent: clampNum(t.bonusPercent, 0, 0, 500, 2),
      }))
      .sort((a: CustomPointsTier, b: CustomPointsTier) => a.minAmount - b.minAmount)
      .slice(0, 12);
    tiers = parsedTiers;
  }

  return { minAmount, pointsPerUnit, tiers };
}

function sanitizeBoostPlans(raw: unknown): BoostPlan[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return BOOST_PLANS.map(p => ({ ...p, creditCost: p.creditCost ?? p.price }));
  }

  const seenIds = new Set<string>();
  const cleaned: BoostPlan[] = [];

  for (let i = 0; i < raw.length && cleaned.length < 30; i++) {
    const item: any = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rawId = String(item.id || `plan_custom_${i + 1}`)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 48);
    const id = seenIds.has(rawId) ? `${rawId}_${i + 1}` : rawId;
    seenIds.add(id);

    const durationMinutes = clampInt(item.durationMinutes, 60, 1, 525600);
    const durationMs = durationMinutes * 60 * 1000;
    const price = clampNum(item.price, 25, 1, 10000000, 2);
    const creditCost = item.creditCost !== undefined && item.creditCost !== ''
      ? clampNum(item.creditCost, price, 1, 10000000, 2)
      : price;
    const originalPrice = clampNum(item.originalPrice, Math.max(price, 25), price, 100000000, 2);
    const derivedDiscount = originalPrice > price
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;
    const discountPercentage = item.discountPercentage !== undefined
      ? clampInt(item.discountPercentage, derivedDiscount, 0, 99)
      : derivedDiscount;

    const category: 'quick' | 'hourly' | 'extended' =
      item.category === 'quick' || item.category === 'hourly' || item.category === 'extended'
        ? item.category
        : durationMinutes < 60
          ? 'quick'
          : durationMinutes < 1440
            ? 'hourly'
            : 'extended';

    const autoDurationLabel =
      durationMinutes < 60
        ? `${durationMinutes} min`
        : durationMinutes < 1440
          ? `${Math.round((durationMinutes / 60) * 10) / 10} hour`
          : `${Math.round((durationMinutes / 1440) * 10) / 10} day${durationMinutes >= 2880 ? 's' : ''}`;

    cleaned.push({
      id,
      name: String(item.name || 'Boost Plan').trim().slice(0, 80) || 'Boost Plan',
      durationLabel: String(item.durationLabel || autoDurationLabel).trim().slice(0, 32) || autoDurationLabel,
      durationMinutes,
      durationMs,
      price,
      creditCost,
      originalPrice,
      discountPercentage: discountPercentage > 0 ? discountPercentage : undefined,
      badge: item.badge ? String(item.badge).trim().slice(0, 40) : undefined,
      category,
      popular: Boolean(item.popular),
    });
  }

  return cleaned.length > 0 ? cleaned : BOOST_PLANS.map(p => ({ ...p, creditCost: p.creditCost ?? p.price }));
}

function readDiskShape(): PersistedEconomyDiskShape {
  try {
    if (fs.existsSync(ECONOMY_FILE)) {
      const stat = fs.statSync(ECONOMY_FILE);
      if (
        globalForEconomy._economySettingsCache &&
        globalForEconomy._economyFileMtimeMs === stat.mtimeMs
      ) {
        return globalForEconomy._economySettingsCache;
      }
      const raw = fs.readFileSync(ECONOMY_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        globalForEconomy._economySettingsCache = parsed;
        globalForEconomy._economyFileMtimeMs = stat.mtimeMs;
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[economy-settings] Failed to load economy-settings.json:', err);
  }
  return globalForEconomy._economySettingsCache || {};
}

function writeDiskShape(shape: PersistedEconomyDiskShape): void {
  globalForEconomy._economySettingsCache = shape;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tempFile = `${ECONOMY_FILE}.tmp.${Date.now()}`;
    fs.writeFileSync(tempFile, JSON.stringify(shape, null, 2), 'utf-8');
    fs.renameSync(tempFile, ECONOMY_FILE);
    const stat = fs.statSync(ECONOMY_FILE);
    globalForEconomy._economyFileMtimeMs = stat.mtimeMs;
  } catch (err) {
    console.error('[economy-settings] Failed to save economy-settings.json:', err);
    throw new Error('Failed to save platform economy settings to disk');
  }
}

export function getEconomySettings(): PlatformEconomySettings {
  const disk = readDiskShape();
  const payment = getPaymentSettings();
  return {
    rewards: sanitizeRewards(disk.rewards, DEFAULT_REWARD_SETTINGS),
    pointsPackages: sanitizePointsPackages(disk.pointsPackages),
    customPoints: sanitizeCustomPoints(disk.customPoints),
    boostPlans: sanitizeBoostPlans(disk.boostPlans),
    payment,
    updatedAt: disk.updatedAt || payment.updatedAt || new Date(0).toISOString(),
  };
}

export function getFullRewardSettings(): PlatformRewardSettings {
  return getEconomySettings().rewards;
}

export function getDynamicPointsPackages(): PointsPackage[] {
  return getEconomySettings().pointsPackages;
}

export function getDynamicPointsPackageById(id: string): PointsPackage | undefined {
  return getDynamicPointsPackages().find(p => p.id === id);
}

export function getDynamicCustomPointsConfig(): CustomPointsConfig {
  return getEconomySettings().customPoints;
}

export function calculateDynamicCustomPoints(inrAmount: number): {
  points: number;
  bonusPoints: number;
  totalPoints: number;
  bonusPercent: number;
  minAmount: number;
} {
  const cfg = getDynamicCustomPointsConfig();
  const safeAmount = Math.max(cfg.minAmount, Math.floor(Number(inrAmount) || 0));
  const basePoints = Math.round(safeAmount * cfg.pointsPerUnit * 100) / 100;

  let bonusPercent = 0;
  for (const tier of cfg.tiers) {
    if (safeAmount >= tier.minAmount) {
      bonusPercent = tier.bonusPercent;
    }
  }

  const bonusPoints = Math.round(basePoints * (bonusPercent / 100));
  const totalPoints = Math.round((basePoints + bonusPoints) * 100) / 100;
  return {
    points: basePoints,
    bonusPoints,
    totalPoints,
    bonusPercent,
    minAmount: cfg.minAmount,
  };
}

export function getDynamicBoostPlans(): BoostPlan[] {
  return getEconomySettings().boostPlans;
}

export function getDynamicBoostPlanById(planId: string): BoostPlan | undefined {
  return getDynamicBoostPlans().find(p => p.id === planId);
}

export function updateEconomySettings(partial: {
  rewards?: Partial<PlatformRewardSettings>;
  pointsPackages?: PointsPackage[];
  customPoints?: CustomPointsConfig;
  boostPlans?: BoostPlan[];
  payment?: Partial<PaymentSettings>;
}): PlatformEconomySettings {
  const current = getEconomySettings();
  const nextRewards = partial.rewards
    ? sanitizeRewards(partial.rewards, current.rewards)
    : current.rewards;
  const nextPointsPackages = partial.pointsPackages
    ? sanitizePointsPackages(partial.pointsPackages)
    : current.pointsPackages;
  const nextCustomPoints = partial.customPoints
    ? sanitizeCustomPoints(partial.customPoints)
    : current.customPoints;
  const nextBoostPlans = partial.boostPlans
    ? sanitizeBoostPlans(partial.boostPlans)
    : current.boostPlans;

  const updatedAt = new Date().toISOString();
  writeDiskShape({
    rewards: nextRewards,
    pointsPackages: nextPointsPackages,
    customPoints: nextCustomPoints,
    boostPlans: nextBoostPlans,
    updatedAt,
  });

  const nextPayment = partial.payment
    ? updatePaymentSettings(partial.payment)
    : current.payment;

  return {
    rewards: nextRewards,
    pointsPackages: nextPointsPackages,
    customPoints: nextCustomPoints,
    boostPlans: nextBoostPlans,
    payment: nextPayment,
    updatedAt,
  };
}

export function resetEconomySection(
  section: 'rewards' | 'pointsPackages' | 'boostPlans' | 'payment' | 'all'
): PlatformEconomySettings {
  const current = getEconomySettings();
  const patch: Parameters<typeof updateEconomySettings>[0] = {};

  if (section === 'rewards' || section === 'all') {
    patch.rewards = { ...DEFAULT_REWARD_SETTINGS };
  }
  if (section === 'pointsPackages' || section === 'all') {
    patch.pointsPackages = POINTS_PACKAGES.map(p => ({ ...p }));
    patch.customPoints = {
      ...DEFAULT_CUSTOM_POINTS_CONFIG,
      tiers: DEFAULT_CUSTOM_POINTS_CONFIG.tiers.map(t => ({ ...t })),
    };
  }
  if (section === 'boostPlans' || section === 'all') {
    patch.boostPlans = BOOST_PLANS.map(p => ({ ...p, creditCost: p.creditCost ?? p.price }));
  }
  if (section === 'payment' || section === 'all') {
    patch.payment = { ...DEFAULT_PAYMENT_SETTINGS };
  }

  if (Object.keys(patch).length === 0) return current;
  return updateEconomySettings(patch);
}
