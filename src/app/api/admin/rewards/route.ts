import { NextRequest, NextResponse } from 'next/server';
import {
  getEconomySettings,
  updateEconomySettings,
  resetEconomySection,
} from '@/src/lib/economy-settings';
import { requireAdmin, logAdminAction, ADMIN_EMAIL } from '@/src/lib/admin-auth';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const economy = getEconomySettings();
    return NextResponse.json(
      {
        success: true,
        settings: economy.rewards, // Backwards compatible field
        economy,
      },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load reward settings' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}

async function handleSave(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const body = await req.json();

    // Support resetting a specific section or all sections back to defaults
    if (body && typeof body.resetSection === 'string') {
      const allowedSections = ['rewards', 'pointsPackages', 'boostPlans', 'payment', 'all'] as const;
      if (allowedSections.includes(body.resetSection)) {
        const economy = resetEconomySection(body.resetSection);
        await logAdminAction(
          ADMIN_EMAIL,
          'reset_economy_settings',
          'settings',
          body.resetSection,
          { resetSection: body.resetSection },
          req
        );
        return NextResponse.json(
          {
            success: true,
            settings: economy.rewards,
            economy,
            message: `Reset "${body.resetSection}" settings back to defaults!`,
          },
          { headers: REALTIME_NO_CACHE_HEADERS }
        );
      }
    }

    // Validate payment fields if provided
    if (body?.payment) {
      const { upiId, whatsappNumber } = body.payment;
      if (upiId !== undefined && typeof upiId === 'string' && upiId.trim().length > 0 && !upiId.includes('@')) {
        return NextResponse.json(
          { success: false, error: 'Please enter a valid UPI ID (e.g. yourname@ybl or business@okaxis).' },
          { status: 400, headers: REALTIME_NO_CACHE_HEADERS }
        );
      }
      if (whatsappNumber !== undefined && typeof whatsappNumber === 'string' && whatsappNumber.trim().length > 0) {
        const digits = whatsappNumber.replace(/[^0-9]/g, '');
        if (digits.length < 10 || digits.length > 15) {
          return NextResponse.json(
            { success: false, error: 'Please enter a valid WhatsApp phone number with country code (10–15 digits).' },
            { status: 400, headers: REALTIME_NO_CACHE_HEADERS }
          );
        }
      }
    }

    // Support both structured payload { rewards, pointsPackages, customPoints, boostPlans, payment }
    // and legacy flat reward payload { signupBonus, upvoteReward, ... }
    const hasStructuredKeys = Boolean(
      body?.rewards || body?.pointsPackages || body?.customPoints || body?.boostPlans || body?.payment
    );

    const economy = updateEconomySettings(
      hasStructuredKeys
        ? {
            rewards: body.rewards,
            pointsPackages: body.pointsPackages,
            customPoints: body.customPoints,
            boostPlans: body.boostPlans,
            payment: body.payment,
          }
        : {
            rewards: body,
          }
    );

    await logAdminAction(
      ADMIN_EMAIL,
      'update_economy_settings',
      'settings',
      'rewards_pricing_payments',
      {
        signupBonus: economy.rewards.signupBonus,
        pointsPackagesCount: economy.pointsPackages.length,
        boostPlansCount: economy.boostPlans.length,
        upiId: economy.payment.upiId,
      },
      req
    );

    return NextResponse.json(
      {
        success: true,
        settings: economy.rewards,
        economy,
        message: 'All reward points, pricing plans, and payment settings saved live!',
      },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update reward settings' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleSave(req);
}

export async function PUT(req: NextRequest) {
  return handleSave(req);
}
