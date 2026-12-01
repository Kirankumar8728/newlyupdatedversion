'use client';
import React, { useState, useEffect, useCallback } from 'react';
import {
  Coins,
  Gift,
  Zap,
  CreditCard,
  Check,
  RefreshCw,
  Plus,
  Trash2,
  RotateCcw,
  AlertCircle,
  Sparkles,
  Users,
  MessageSquare,
  Share2,
  Star,
  ThumbsUp,
  Flag,
  Link2,
  ShieldCheck,
  Smartphone,
  Award,
  Layers,
  Save,
} from 'lucide-react';
import { PlatformRewardSettings, CustomPointsConfig } from '../types/user';
import { PointsPackage } from '../utils/pointsPackages';
import { BoostPlan } from '../utils/boostPlans';
import { getAdminAuthHeaders } from '../utils/adminAuth';

interface PaymentSettingsClient {
  paymentMethodLabel: string;
  upiId: string;
  upiPayeeName: string;
  whatsappNumber: string;
  paymentInstructions: string;
  enabledMethods: string[];
  currencyCode: string;
  currencySymbol: string;
  enableManualUpi: boolean;
  enableCreditsCheckout: boolean;
  enableCashfreeGateway: boolean;
  updatedAt?: string;
}

interface EconomyPayload {
  rewards: PlatformRewardSettings;
  pointsPackages: PointsPackage[];
  customPoints: CustomPointsConfig;
  boostPlans: BoostPlan[];
  payment: PaymentSettingsClient;
  updatedAt?: string;
}

type SubTab = 'rewards' | 'pointsPackages' | 'boostPlans' | 'payment';

const DEFAULT_REWARDS_UI: PlatformRewardSettings = {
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

const DEFAULT_PAYMENT_UI: PaymentSettingsClient = {
  paymentMethodLabel: 'UPI QR / Direct UPI',
  upiId: '872808728@ybl',
  upiPayeeName: 'GroupLinks',
  whatsappNumber: '+918328208263',
  paymentInstructions:
    'Scan QR or pay via GPay, PhonePe, Paytm, or BHIM, then send your payment receipt on WhatsApp for instant activation.',
  enabledMethods: ['UPI QR Code', 'Direct UPI ID', 'GPay / PhonePe / Paytm / BHIM'],
  currencyCode: 'INR',
  currencySymbol: '₹',
  enableManualUpi: true,
  enableCreditsCheckout: true,
  enableCashfreeGateway: true,
};

export const AdminRewardsPricingManager: React.FC = () => {
  const [subTab, setSubTab] = useState<SubTab>('rewards');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [rewards, setRewards] = useState<PlatformRewardSettings>(DEFAULT_REWARDS_UI);
  const [pointsPackages, setPointsPackages] = useState<PointsPackage[]>([]);
  const [customPoints, setCustomPoints] = useState<CustomPointsConfig>({
    minAmount: 20,
    pointsPerUnit: 1,
    tiers: [
      { minAmount: 80, bonusPercent: 15 },
      { minAmount: 150, bonusPercent: 20 },
      { minAmount: 350, bonusPercent: 30 },
      { minAmount: 800, bonusPercent: 40 },
    ],
  });
  const [boostPlans, setBoostPlans] = useState<BoostPlan[]>([]);
  const [payment, setPayment] = useState<PaymentSettingsClient>(DEFAULT_PAYMENT_UI);
  const [enabledMethodsText, setEnabledMethodsText] = useState(
    DEFAULT_PAYMENT_UI.enabledMethods.join(', ')
  );

  const hydrateFromEconomy = useCallback((economy: EconomyPayload) => {
    if (economy.rewards) setRewards({ ...DEFAULT_REWARDS_UI, ...economy.rewards });
    if (Array.isArray(economy.pointsPackages)) setPointsPackages(economy.pointsPackages);
    if (economy.customPoints) setCustomPoints(economy.customPoints);
    if (Array.isArray(economy.boostPlans)) setBoostPlans(economy.boostPlans);
    if (economy.payment) {
      const mergedPayment = { ...DEFAULT_PAYMENT_UI, ...economy.payment };
      setPayment(mergedPayment);
      setEnabledMethodsText((mergedPayment.enabledMethods || []).join(', '));
    }
    setHasUnsavedChanges(false);
  }, []);

  const fetchEconomy = useCallback(async () => {
    setIsLoading(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/rewards', {
        headers: getAdminAuthHeaders(),
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to fetch reward and pricing settings.');
      }
      if (data.economy) {
        hydrateFromEconomy(data.economy);
      } else if (data.settings) {
        setRewards({ ...DEFAULT_REWARDS_UI, ...data.settings });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Could not load settings.' });
    } finally {
      setIsLoading(false);
    }
  }, [hydrateFromEconomy]);

  useEffect(() => {
    fetchEconomy();
  }, [fetchEconomy]);

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    setStatusBanner(null);
    try {
      const parsedMethods = enabledMethodsText
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/admin/rewards', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          rewards,
          pointsPackages,
          customPoints,
          boostPlans,
          payment: {
            ...payment,
            enabledMethods: parsedMethods.length > 0 ? parsedMethods : DEFAULT_PAYMENT_UI.enabledMethods,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save changes.');
      }
      if (data.economy) {
        hydrateFromEconomy(data.economy);
      }
      setStatusBanner({
        type: 'success',
        text: data.message || 'All reward points, packages, boost prices, and payment settings saved live!',
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Failed to save settings.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetSection = async (section: SubTab) => {
    setIsResetting(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/rewards', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({ resetSection: section }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to reset section.');
      }
      if (data.economy) {
        hydrateFromEconomy(data.economy);
      }
      setStatusBanner({
        type: 'success',
        text: data.message || 'Section restored to default values.',
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err.message || 'Reset failed.' });
    } finally {
      setIsResetting(false);
    }
  };

  const updateRewardField = <K extends keyof PlatformRewardSettings>(
    key: K,
    value: PlatformRewardSettings[K]
  ) => {
    setRewards(prev => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
  };

  const updatePointsPack = (index: number, patch: Partial<PointsPackage>) => {
    setPointsPackages(prev =>
      prev.map((pkg, idx) => (idx === index ? { ...pkg, ...patch } : pkg))
    );
    setHasUnsavedChanges(true);
  };

  const addPointsPack = () => {
    const newId = `pack_custom_${Date.now().toString(36)}`;
    setPointsPackages(prev => [
      ...prev,
      {
        id: newId,
        name: 'New Points Pack',
        points: 100,
        bonusPoints: 10,
        price: 99,
        savingsPercentage: 10,
        badge: 'New',
        description: 'Custom credit package created from Master Admin.',
        popular: false,
        bestValue: false,
      },
    ]);
    setHasUnsavedChanges(true);
  };

  const removePointsPack = (index: number) => {
    if (pointsPackages.length <= 1) return;
    setPointsPackages(prev => prev.filter((_, idx) => idx !== index));
    setHasUnsavedChanges(true);
  };

  const updateCustomTier = (index: number, field: 'minAmount' | 'bonusPercent', value: number) => {
    setCustomPoints(prev => ({
      ...prev,
      tiers: prev.tiers.map((t, idx) => (idx === index ? { ...t, [field]: value } : t)),
    }));
    setHasUnsavedChanges(true);
  };

  const addCustomTier = () => {
    setCustomPoints(prev => ({
      ...prev,
      tiers: [...prev.tiers, { minAmount: 1000, bonusPercent: 50 }],
    }));
    setHasUnsavedChanges(true);
  };

  const removeCustomTier = (index: number) => {
    setCustomPoints(prev => ({
      ...prev,
      tiers: prev.tiers.filter((_, idx) => idx !== index),
    }));
    setHasUnsavedChanges(true);
  };

  const updateBoostPlan = (index: number, patch: Partial<BoostPlan>) => {
    setBoostPlans(prev =>
      prev.map((plan, idx) => {
        if (idx !== index) return plan;
        const next = { ...plan, ...patch };
        if (patch.durationMinutes !== undefined) {
          next.durationMs = Math.max(1, patch.durationMinutes) * 60 * 1000;
        }
        return next;
      })
    );
    setHasUnsavedChanges(true);
  };

  const addBoostPlan = () => {
    const newId = `plan_custom_${Date.now().toString(36)}`;
    setBoostPlans(prev => [
      ...prev,
      {
        id: newId,
        name: 'Custom Boost Tier',
        durationLabel: '3 hours',
        durationMinutes: 180,
        durationMs: 180 * 60 * 1000,
        price: 699,
        creditCost: 699,
        originalPrice: 900,
        discountPercentage: 22,
        category: 'hourly',
        badge: 'Special',
        popular: false,
      },
    ]);
    setHasUnsavedChanges(true);
  };

  const removeBoostPlan = (index: number) => {
    if (boostPlans.length <= 1) return;
    setBoostPlans(prev => prev.filter((_, idx) => idx !== index));
    setHasUnsavedChanges(true);
  };

  const updatePaymentField = <K extends keyof PaymentSettingsClient>(
    key: K,
    value: PaymentSettingsClient[K]
  ) => {
    setPayment(prev => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
  };

  const currencySym = payment.currencySymbol || '₹';

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-contain p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h3 className="text-lg sm:text-xl font-black text-neutral-900 dark:text-white flex items-center gap-2.5">
            <Coins className="w-6 h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Master Rewards, Points Pricing &amp; Payments Control Center</span>
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            Edit every user reward point (from welcome signup bonus to daily tasks &amp; referrals), customize Buy Points packs, set Boost plan prices &amp; credit costs, and manage live UPI / checkout settings.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {hasUnsavedChanges && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold">
              Unsaved Changes
            </span>
          )}
          <button
            type="button"
            onClick={fetchEconomy}
            disabled={isLoading || isSaving}
            className="px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={() => handleResetSection(subTab)}
            disabled={isResetting || isSaving}
            className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} />
            <span>Reset Tab</span>
          </button>
          <button
            type="button"
            onClick={() => handleSaveAll()}
            disabled={isSaving || isLoading}
            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-extrabold shadow-md flex items-center gap-1.5 cursor-pointer"
          >
            {isSaving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Save All Changes</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Status Alert */}
      {statusBanner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2.5 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {statusBanner.type === 'success' ? (
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
        {[
          { id: 'rewards' as SubTab, label: 'All User Rewards & Tasks', icon: Gift, count: '19 rules' },
          { id: 'pointsPackages' as SubTab, label: 'Points Packs & Top-Up', icon: Coins, count: `${pointsPackages.length} packs` },
          { id: 'boostPlans' as SubTab, label: 'Boost Plans & Prices', icon: Zap, count: `${boostPlans.length} plans` },
          { id: 'payment' as SubTab, label: 'Payments & Checkout', icon: CreditCard, count: payment.currencyCode },
        ].map(tab => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-2.5 rounded-xl text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                active
                  ? 'bg-white dark:bg-neutral-800 text-indigo-600 dark:text-indigo-400 shadow-sm border border-neutral-200/80 dark:border-neutral-700'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold truncate">{tab.label}</div>
                <div className="text-[10px] text-neutral-400 font-semibold">{tab.count}</div>
              </div>
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-neutral-400 text-xs flex flex-col items-center gap-2">
          <RefreshCw className="w-6 h-6 animate-spin text-indigo-500" />
          <span>Loading live reward points, pricing catalog, and payment configuration...</span>
        </div>
      ) : (
        <form onSubmit={handleSaveAll} className="space-y-6">
          {/* ================================================================ */}
          {/* SUB-TAB 1: EVERY USER REWARD POINT (WELCOME BONUS TO THE END)    */}
          {/* ================================================================ */}
          {subTab === 'rewards' && (
            <div className="space-y-6">
              {/* Section 1: Welcome & Signup Onboarding */}
              <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                      1. Welcome Signup &amp; Referral Onboarding Bonuses
                    </h4>
                    <p className="text-[11px] text-neutral-500">
                      Applied automatically on Email, Google, Firebase, and Magic Link signups.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Welcome Signup Bonus (Credits)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100000"
                      value={rewards.signupBonus}
                      onChange={e => updateRewardField('signupBonus', Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[10px] text-neutral-400">Credited instantly to every brand-new user account.</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Referral Signup Bonus (For Inviter)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100000"
                      value={rewards.referralReward}
                      onChange={e => updateRewardField('referralReward', Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[10px] text-neutral-400">Awarded to the referrer when an invited friend signs up.</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Extra Bonus for Referred New User
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100000"
                      value={rewards.referredUserExtraBonus}
                      onChange={e => updateRewardField('referredUserExtraBonus', Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[10px] text-neutral-400">Optional extra credits on top of welcome bonus when using a ref link.</p>
                  </div>
                </div>
              </div>

              {/* Section 2: Live Community Actions */}
              <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <ThumbsUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                      2. Community Engagement &amp; Contribution Points
                    </h4>
                    <p className="text-[11px] text-neutral-500">
                      Points earned automatically when signed-in users interact with groups across the site.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    { key: 'upvoteReward' as const, label: 'Upvote Group', hint: 'Per unique group upvote', icon: ThumbsUp },
                    { key: 'commentReward' as const, label: 'Post Comment', hint: 'Per valid comment posted', icon: MessageSquare },
                    { key: 'ratingReward' as const, label: 'Star Rating', hint: 'Per community star rating', icon: Star },
                    { key: 'shareReward' as const, label: 'Share Group', hint: 'Per community share click', icon: Share2 },
                    { key: 'groupSubmitReward' as const, label: 'Submit New Group', hint: 'When user lists a new group', icon: Plus },
                    { key: 'claimCommunityReward' as const, label: 'Claim Ownership', hint: 'When user claims a community', icon: ShieldCheck },
                    { key: 'promotionVerifiedReward' as const, label: 'Verified Promo Proof', hint: 'Submit Promotion Proof reward', icon: Award },
                  ].map(item => {
                    const Icon = item.icon;
                    return (
                      <div key={item.key} className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200/80 dark:border-neutral-700/80 space-y-2">
                        <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                          <Icon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span>{item.label}</span>
                        </label>
                        <input
                          type="number"
                          step="0.25"
                          min="0"
                          max="100000"
                          value={rewards[item.key]}
                          onChange={e => updateRewardField(item.key, Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white text-sm font-mono font-bold focus:ring-2 focus:ring-indigo-500"
                        />
                        <p className="text-[10px] text-neutral-400">{item.hint}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Earn Credits Hub Tasks */}
              <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                    <Gift className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                      3. User Dashboard &ldquo;Earn Credits Hub&rdquo; Tasks
                    </h4>
                    <p className="text-[11px] text-neutral-500">
                      Every daily and one-time task card inside the user dashboard immediately reflects these point values.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[
                    { key: 'dailyCheckinReward' as const, label: 'Daily Check-In', badge: 'Daily', hint: 'Daily loyalty check-in button' },
                    { key: 'joinPartnerChannelReward' as const, label: 'Join Partner Channel', badge: 'One-Time', hint: 'Official WhatsApp partner channel' },
                    { key: 'rateGroupsTaskReward' as const, label: 'Rate & Comment 5 Groups', badge: 'Daily', hint: 'Directory quality reviewer task' },
                    { key: 'shareDirectoryTaskReward' as const, label: 'Share Directory Page', badge: 'Daily', hint: 'Social media directory share task' },
                    { key: 'reportLinkTaskReward' as const, label: 'Report Broken / Spam Links', badge: 'Daily', hint: 'Moderation patrol QA task' },
                    { key: 'reviewPlatformTaskReward' as const, label: 'Submit Platform Feedback', badge: 'One-Time', hint: 'Platform / Trustpilot review task' },
                  ].map(item => (
                    <div key={item.key} className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200/80 dark:border-neutral-700/80 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                          {item.label}
                        </label>
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                          {item.badge}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        max="10000"
                        value={rewards[item.key]}
                        onChange={e => updateRewardField(item.key, Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white text-sm font-mono font-bold focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="text-[10px] text-neutral-400">{item.hint}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 4: Visitor Link Share & Referral Traffic */}
              <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                      <Link2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                        4. Visitor Link Share (?vref=) &amp; Referral Traffic (?ref=) Rewards
                      </h4>
                      <p className="text-[11px] text-neutral-500">
                        Control per-visitor payouts, minimum pages viewed, and anti-abuse daily/monthly caps.
                      </p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rewards.referralProgramEnabled}
                      onChange={e => updateRewardField('referralProgramEnabled', e.target.checked)}
                      className="w-4 h-4 rounded accent-indigo-600"
                    />
                    <span>Referral Traffic Rewards Enabled</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Visitor Share (?vref) Credits
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="1000"
                      value={rewards.visitorShareReward}
                      onChange={e => updateRewardField('visitorShareReward', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold"
                    />
                    <p className="text-[10px] text-neutral-400">Default: 0.25 credits / visitor</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Required Pages Viewed
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      max="50"
                      value={rewards.visitorShareRequiredPages}
                      onChange={e => updateRewardField('visitorShareRequiredPages', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold"
                    />
                    <p className="text-[10px] text-neutral-400">Distinct pages to qualify (default 4)</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Referral Visitor (?ref) Credits
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="1000"
                      value={rewards.referralValidVisitorReward}
                      onChange={e => updateRewardField('referralValidVisitorReward', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold"
                    />
                    <p className="text-[10px] text-neutral-400">Default: 0.01 credits / visitor</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Daily Referral Cap
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="1000000"
                      value={rewards.referralDailyCap}
                      onChange={e => updateRewardField('referralDailyCap', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold"
                    />
                    <p className="text-[10px] text-neutral-400">Max credits/day per referrer</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Monthly Referral Cap
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="10000000"
                      value={rewards.referralMonthlyCap}
                      onChange={e => updateRewardField('referralMonthlyCap', Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white text-sm font-mono font-bold"
                    />
                    <p className="text-[10px] text-neutral-400">Max credits/month per referrer</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 2: BUY POINTS PACKAGES & CUSTOM AMOUNT TOP-UP RULES      */}
          {/* ================================================================ */}
          {subTab === 'pointsPackages' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 dark:text-white flex items-center gap-2">
                      <Coins className="w-4 h-4 text-amber-500" />
                      <span>Buy Points Packages Catalog ({pointsPackages.length})</span>
                    </h4>
                    <p className="text-[11px] text-neutral-500">
                      Edit points, bonus points, prices, badges, and descriptions shown in User Dashboard &amp; Buy Points checkout.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addPointsPack}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Points Pack</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {pointsPackages.map((pack, idx) => {
                    const totalPts = (Number(pack.points) || 0) + (Number(pack.bonusPoints) || 0);
                    return (
                      <div
                        key={pack.id}
                        className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-neutral-200 dark:bg-neutral-700 text-[10px] font-mono font-bold text-neutral-600 dark:text-neutral-300">
                              {pack.id}
                            </span>
                            <span className="text-xs font-black text-amber-600 dark:text-amber-400 font-mono">
                              Total: {totalPts.toLocaleString()} Credits for {currencySym}{pack.price}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(pack.popular)}
                                onChange={e => updatePointsPack(idx, { popular: e.target.checked })}
                                className="accent-amber-500"
                              />
                              <span>Popular</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(pack.bestValue)}
                                onChange={e => updatePointsPack(idx, { bestValue: e.target.checked })}
                                className="accent-indigo-500"
                              />
                              <span>Best Value</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => removePointsPack(idx)}
                              disabled={pointsPackages.length <= 1}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 disabled:opacity-30 cursor-pointer"
                              title="Delete package"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                          <div className="col-span-2 sm:col-span-1">
                            <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Pack Name</label>
                            <input
                              type="text"
                              value={pack.name}
                              onChange={e => updatePointsPack(idx, { name: e.target.value })}
                              className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-neutral-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Base Points</label>
                            <input
                              type="number"
                              min="1"
                              value={pack.points}
                              onChange={e => updatePointsPack(idx, { points: Number(e.target.value) })}
                              className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Bonus Points</label>
                            <input
                              type="number"
                              min="0"
                              value={pack.bonusPoints}
                              onChange={e => updatePointsPack(idx, { bonusPoints: Number(e.target.value) })}
                              className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Price ({currencySym})</label>
                            <input
                              type="number"
                              min="1"
                              value={pack.price}
                              onChange={e => updatePointsPack(idx, { price: Number(e.target.value) })}
                              className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Savings %</label>
                            <input
                              type="number"
                              min="0"
                              max="99"
                              value={pack.savingsPercentage}
                              onChange={e => updatePointsPack(idx, { savingsPercentage: Number(e.target.value) })}
                              className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Badge Label</label>
                            <input
                              type="text"
                              value={pack.badge || ''}
                              onChange={e => updatePointsPack(idx, { badge: e.target.value })}
                              placeholder="e.g. Best Value"
                              className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-medium text-neutral-900 dark:text-white"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Description</label>
                          <input
                            type="text"
                            value={pack.description}
                            onChange={e => updatePointsPack(idx, { description: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs text-neutral-800 dark:text-neutral-200"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Custom Amount Conversion & Bonus Tiers */}
              <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <div>
                    <h4 className="text-sm font-black text-neutral-900 dark:text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-indigo-500" />
                      <span>Custom Amount Top-Up Conversion &amp; Bonus Tiers</span>
                    </h4>
                    <p className="text-[11px] text-neutral-500">
                      Configure the minimum custom payment, base points per {currencySym}1, and volume bonus tiers.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addCustomTier}
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Bonus Tier</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Minimum Custom Amount ({currencySym})
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100000"
                      value={customPoints.minAmount}
                      onChange={e => {
                        setCustomPoints(prev => ({ ...prev, minAmount: Number(e.target.value) }));
                        setHasUnsavedChanges(true);
                      }}
                      className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-sm font-mono font-bold text-neutral-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                      Base Points Per {currencySym}1
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.01"
                      max="1000"
                      value={customPoints.pointsPerUnit}
                      onChange={e => {
                        setCustomPoints(prev => ({ ...prev, pointsPerUnit: Number(e.target.value) }));
                        setHasUnsavedChanges(true);
                      }}
                      className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-sm font-mono font-bold text-neutral-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {customPoints.tiers.map((tier, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 flex items-end gap-2"
                    >
                      <div className="flex-1">
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                          Min ({currencySym})
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={tier.minAmount}
                          onChange={e => updateCustomTier(idx, 'minAmount', Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold"
                        />
                      </div>
                      <div className="flex-1">
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                          Bonus %
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="500"
                          value={tier.bonusPercent}
                          onChange={e => updateCustomTier(idx, 'bonusPercent', Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeCustomTier(idx)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        title="Remove tier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 3: BOOST / PROMOTION PLANS, CASH PRICES & CREDIT COSTS   */}
          {/* ================================================================ */}
          {subTab === 'boostPlans' && (
            <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                <div>
                  <h4 className="text-sm font-black text-neutral-900 dark:text-white flex items-center gap-2">
                    <Zap className="w-4 h-4 text-amber-500" />
                    <span>Group Boost &amp; Sticky Promotion Plans ({boostPlans.length})</span>
                  </h4>
                  <p className="text-[11px] text-neutral-500">
                    Customize duration, cash price ({currencySym}), user points/credits cost, strike-through original price, discount %, and badges.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addBoostPlan}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Boost Plan</span>
                </button>
              </div>

              <div className="space-y-3">
                {boostPlans.map((plan, idx) => (
                  <div
                    key={plan.id}
                    className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-neutral-200 dark:bg-neutral-700 text-[10px] font-mono font-bold text-neutral-600 dark:text-neutral-300">
                          {plan.id}
                        </span>
                        <span className="text-xs font-black text-neutral-900 dark:text-white">
                          {plan.name}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-amber-600 dark:text-amber-400">
                          Cash: {currencySym}{plan.price} • Points: {plan.creditCost ?? plan.price} Credits
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(plan.popular)}
                            onChange={e => updateBoostPlan(idx, { popular: e.target.checked })}
                            className="accent-amber-500"
                          />
                          <span>Popular</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => removeBoostPlan(idx)}
                          disabled={boostPlans.length <= 1}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 disabled:opacity-30 cursor-pointer"
                          title="Delete plan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                      <div className="col-span-2">
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Plan Name</label>
                        <input
                          type="text"
                          value={plan.name}
                          onChange={e => updateBoostPlan(idx, { name: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-neutral-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Category</label>
                        <select
                          value={plan.category}
                          onChange={e =>
                            updateBoostPlan(idx, { category: e.target.value as 'quick' | 'hourly' | 'extended' })
                          }
                          className="w-full px-2 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-neutral-900 dark:text-white"
                        >
                          <option value="quick">Quick</option>
                          <option value="hourly">Hourly</option>
                          <option value="extended">Extended</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Minutes</label>
                        <input
                          type="number"
                          min="1"
                          value={plan.durationMinutes}
                          onChange={e => updateBoostPlan(idx, { durationMinutes: Number(e.target.value) })}
                          className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Duration Label</label>
                        <input
                          type="text"
                          value={plan.durationLabel}
                          onChange={e => updateBoostPlan(idx, { durationLabel: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Cash Price ({currencySym})</label>
                        <input
                          type="number"
                          min="1"
                          value={plan.price}
                          onChange={e => updateBoostPlan(idx, { price: Number(e.target.value) })}
                          className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Credits Cost</label>
                        <input
                          type="number"
                          min="1"
                          value={plan.creditCost ?? plan.price}
                          onChange={e => updateBoostPlan(idx, { creditCost: Number(e.target.value) })}
                          className="w-full px-2.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono font-bold text-amber-600 dark:text-amber-400"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">Orig Price / Badge</label>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min="1"
                            value={plan.originalPrice}
                            onChange={e => updateBoostPlan(idx, { originalPrice: Number(e.target.value) })}
                            title="Original strike-through price"
                            className="w-1/2 px-2 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
                          />
                          <input
                            type="text"
                            value={plan.badge || ''}
                            onChange={e => updateBoostPlan(idx, { badge: e.target.value })}
                            placeholder="Badge"
                            className="w-1/2 px-2 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 4: PAYMENTS, UPI QR, CURRENCY & CHECKOUT SETTINGS        */}
          {/* ================================================================ */}
          {subTab === 'payment' && (
            <div className="bg-white dark:bg-neutral-900 p-5 sm:p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-5">
              <div className="flex items-center gap-2.5 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-neutral-900 dark:text-white">
                    Live Payment Methods, UPI QR, WhatsApp Verification &amp; Currency
                  </h4>
                  <p className="text-[11px] text-neutral-500">
                    Synced across Buy Points checkout, Boost Promotion modal, and Manual Payments verification.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                    Payment Method Display Label
                  </label>
                  <input
                    type="text"
                    value={payment.paymentMethodLabel}
                    onChange={e => updatePaymentField('paymentMethodLabel', e.target.value)}
                    placeholder="e.g. UPI QR / Direct UPI"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-bold text-neutral-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                    UPI ID (Receiver VPA)
                  </label>
                  <input
                    type="text"
                    value={payment.upiId}
                    onChange={e => updatePaymentField('upiId', e.target.value)}
                    placeholder="yourname@ybl"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                    UPI Payee / Merchant Name
                  </label>
                  <input
                    type="text"
                    value={payment.upiPayeeName}
                    onChange={e => updatePaymentField('upiPayeeName', e.target.value)}
                    placeholder="GroupLinks"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-bold text-neutral-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                    WhatsApp Receipt Verification Number
                  </label>
                  <input
                    type="text"
                    value={payment.whatsappNumber}
                    onChange={e => updatePaymentField('whatsappNumber', e.target.value)}
                    placeholder="+918328208263"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                    Currency Code &amp; Symbol
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={payment.currencyCode}
                      onChange={e => updatePaymentField('currencyCode', e.target.value.toUpperCase())}
                      placeholder="INR"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                    />
                    <input
                      type="text"
                      value={payment.currencySymbol}
                      onChange={e => updatePaymentField('currencySymbol', e.target.value)}
                      placeholder="₹"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono font-bold text-neutral-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                    Supported Payment Method Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={enabledMethodsText}
                    onChange={e => {
                      setEnabledMethodsText(e.target.value);
                      setHasUnsavedChanges(true);
                    }}
                    placeholder="UPI QR Code, Direct UPI ID, GPay / PhonePe / Paytm / BHIM"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-medium text-neutral-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 block">
                  Checkout Payment Instructions
                </label>
                <textarea
                  rows={3}
                  value={payment.paymentInstructions}
                  onChange={e => updatePaymentField('paymentInstructions', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                {[
                  {
                    key: 'enableManualUpi' as const,
                    title: 'Manual UPI QR Checkout',
                    desc: 'Show scannable UPI QR & WhatsApp receipt flow',
                  },
                  {
                    key: 'enableCreditsCheckout' as const,
                    title: 'Promote with User Points',
                    desc: 'Allow users to spend earned/bought credits',
                  },
                  {
                    key: 'enableCashfreeGateway' as const,
                    title: 'Cashfree Payment Gateway',
                    desc: 'Enable automated online gateway when configured',
                  },
                ].map(toggle => (
                  <label
                    key={toggle.key}
                    className="p-3.5 rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50 flex items-start gap-3 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(payment[toggle.key])}
                      onChange={e => updatePaymentField(toggle.key, e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-indigo-600"
                    />
                    <div>
                      <div className="text-xs font-extrabold text-neutral-900 dark:text-white">
                        {toggle.title}
                      </div>
                      <div className="text-[10px] text-neutral-500 mt-0.5">{toggle.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Save Bar */}
          <div className="flex items-center justify-between pt-2">
            <p className="text-[11px] text-neutral-500">
              All changes take effect immediately across new signups, Earn Credits tasks, Buy Points, Boost plans, and payment checkout.
            </p>
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer shrink-0"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Saving All Changes...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Save All Rewards, Prices &amp; Payments</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
      </div>
    </div>
  );
};
