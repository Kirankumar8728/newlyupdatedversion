export type AuthProviderType = 'google' | 'firebase' | 'email' | 'magic_link';

export interface LinkedAccount {
  provider: AuthProviderType;
  providerId: string; // Hashed/obscured on public outputs
  email?: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  linkedAt: string;
}

export interface UserProfile {
  id: string; // 'usr_' format
  displayName: string;
  email?: string;
  maskedEmail?: string;
  avatarUrl?: string;
  role?: 'admin' | 'user' | string;
  credits?: number;
  creditsBalance: number; // Computed from ledger
  totalCreditsEarned: number;
  totalCreditsSpent: number;
  reputationScore?: number;
  referralCode: string;
  referredBy?: string;
  linkedAccounts: LinkedAccount[];
  claimedCommunityIds?: string[];
  savedGroupIds?: string[];
  createdAt: string;
  updatedAt: string;
  isBanned?: boolean;
}

export type LedgerActionType = 
  | 'COMMENT_REWARD'          // Comment reward
  | 'RATING_REWARD'           // Rating reward
  | 'SHARE_REWARD'            // Share reward
  | 'UPVOTE_REWARD'           // Upvote reward
  | 'SIGNUP_BONUS'            // Welcome bonus on signup
  | 'GROUP_SUBMIT_REWARD'     // Group submission reward
  | 'PROMOTION_VERIFIED'      // External promotion proof reward
  | 'REFERRAL_BONUS'          // Legacy signup bonus
  | 'REFERRAL_SIGNUP'         // Referral signup reward
  | 'REFERRAL_VISITOR_REWARD' // Referral valid visitor reward
  | 'VISITOR_SHARE_REWARD'    // Visitor link share (?vref) reward
  | 'PURCHASED_CREDITS'       // +Credits/points bought via payment gateway
  | 'PROMOTION_SPEND'         // -Credits (e.g. 25, 49, 99...)
  | 'ADMIN_GRANT'             // Admin custom credit adjustment
  | 'ADMIN_ADJUSTMENT'        // +/-
  | 'CLAIM_REWARD'
  | 'REWARD';

export type LedgerStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface CreditTransaction {
  id: string; // 'tx_' format
  userId: string;
  type: LedgerActionType;
  amount: number; // Positive for earnings, negative for spends
  status: LedgerStatus;
  communityId?: string;
  communityTitle?: string;
  metadata?: {
    platform?: string;
    provider?: string;
    proofUrl?: string;
    trackingCode?: string;
    boostPlanId?: string;
    boostPlanName?: string;
    commentId?: string;
    referralUserId?: string;
    notes?: string;
    verifiedBy?: string;
    orderId?: string;
    cfOrderId?: string;
    pointsPackageId?: string;
    pointsAwarded?: number;
    amountPaid?: number;
    currency?: string;
    paymentMethod?: string;
    [key: string]: any;
  };
  reason: string;
  idempotencyKey?: string;
  createdAt: string;
}

export type ClaimVerificationMethod = 'discord_bot' | 'bio_code' | 'public_post' | 'screenshot_proof' | 'direct_claim';

export interface CommunityClaim {
  id: string;
  communityId: string;
  communityTitle?: string;
  communityPlatform?: string;
  userId: string;
  verificationMethod: ClaimVerificationMethod;
  verificationCode: string;
  proofUrl?: string;
  proofDetails?: string;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  claimedAt?: string;
  createdAt?: string;
  verifiedAt?: string;
  rejectionReason?: string;
}

export interface PromotionVerificationRequest {
  id: string;
  userId: string;
  trackingCode: string;
  channelOrGroupUrl: string;
  platform: 'telegram' | 'discord' | 'whatsapp' | 'facebook' | 'reddit' | 'website' | 'other';
  proofUrl?: string;
  screenshotUrl?: string;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  creditsAwarded: number;
  submittedAt: string;
  verifiedAt?: string;
  notes?: string;
}

export interface UserTrackingLink {
  id: string;
  userId: string;
  code: string; // e.g. "kiran8728", "gl-9f3a"
  url: string; // "grouplinks.app/go/code"
  clicks: number;
  verifiedConversions: number;
  createdAt: string;
}

export type ReferralStatus = 'ATTRIBUTED' | 'QUALIFIED' | 'REJECTED';

export interface ReferralAttribution {
  id: string; // 'ref_attr_' format
  visitorId: string; // Anonymous unique visitor ID (e.g. 'rv_...')
  referralCode?: string;
  referrerUserId: string;
  referredUserId?: string;
  landingPath?: string;
  status: ReferralStatus | string;
  qualifiedAt?: string;
  qualifyingPath?: string;
  rewardAmount?: number; // 0.01
  rewardAwarded?: boolean;
  ledgerTxId?: string;
  ipHash?: string;
  userAgent?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ReferralEvent {
  id: string; // 'refev_' format
  visitorId: string;
  referralCode: string;
  referrerUserId: string;
  eventType: 'VISIT' | 'QUALIFY' | 'REPEAT_VISIT';
  path: string;
  timestamp: string;
}

export interface ReferralProgramSettings {
  rewardPerValidVisitor: number; // default: 0.01
  isEnabled: boolean;
  dailyCapPerReferrer: number; // default: 500
  monthlyCapPerReferrer: number; // default: 10000
}

export interface PlatformRewardSettings {
  // Welcome & Referral Signup Bonuses
  signupBonus: number;                // Welcome bonus for every new user signup (Email / Google / Magic Link)
  referralReward: number;             // Bonus for inviter when referred user signs up
  referredUserExtraBonus: number;     // Extra welcome bonus for new user who joins via referral link

  // Live Community Interaction Rewards
  upvoteReward: number;               // Per community upvote (deduplicated per group)
  shareReward: number;                // Per community share
  ratingReward: number;               // Per star review / rating
  commentReward: number;              // Per valid comment posted
  groupSubmitReward: number;          // Bonus for submitting a new group/community
  claimCommunityReward: number;       // Bonus for claiming/verifying community ownership
  promotionVerifiedReward: number;    // Verified external promotion proof reward

  // Earn Credits Hub Tasks (Daily & One-Time)
  dailyCheckinReward: number;         // Daily Check-In loyalty reward (daily)
  joinPartnerChannelReward: number;   // Join Official Partner Channel one-time reward
  rateGroupsTaskReward: number;       // Rate & Comment on 5 Groups daily task
  shareDirectoryTaskReward: number;   // Share Directory Page daily task
  reportLinkTaskReward: number;       // Report Broken / Spam Invite Links daily task
  reviewPlatformTaskReward: number;   // Submit Platform Feedback one-time task

  // Visitor Share (?vref=) & Referral Traffic (?ref=) Rewards
  visitorShareReward: number;         // Credits per qualified unique visitor via ?vref=
  visitorShareRequiredPages: number;  // Distinct pages visitor must view to qualify
  referralValidVisitorReward: number; // Credits per valid visitor via ?ref=
  referralDailyCap: number;           // Max daily referral credits per referrer
  referralMonthlyCap: number;         // Max monthly referral credits per referrer
  referralProgramEnabled: boolean;    // Master toggle for referral visitor rewards
}

export interface CustomPointsTier {
  minAmount: number;
  bonusPercent: number; // e.g. 15 means +15%
}

export interface CustomPointsConfig {
  minAmount: number;
  pointsPerUnit: number;
  tiers: CustomPointsTier[];
}

export interface ReferralStatsSummary {
  totalVisitors?: number;
  validVisitors?: number;
  conversionRate?: number;
  totalPointsEarned?: number;
  todayVisitors?: number;
  todayValidVisitors?: number;
  todayPointsEarned?: number;
  totalReferrals?: number;
  activeReferrals?: number;
  totalEarnedCredits?: number;
  pendingCredits?: number;
  referralLink?: string;
}

export type ReferralStats = ReferralStatsSummary;
