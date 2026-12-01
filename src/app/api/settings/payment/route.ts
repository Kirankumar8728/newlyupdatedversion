import { NextRequest, NextResponse } from 'next/server';
import { getPaymentSettings, updatePaymentSettings } from '@/src/lib/payment-settings';
import { requireAdmin, logAdminAction, ADMIN_EMAIL } from '@/src/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const settings = getPaymentSettings();
    return NextResponse.json({
      success: true,
      settings,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load payment settings' },
      { status: 500 }
    );
  }
}

async function handleAdminUpdate(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const body = await req.json();
    const {
      paymentMethodLabel,
      upiId,
      upiPayeeName,
      whatsappNumber,
      paymentInstructions,
      enabledMethods,
      currencyCode,
      currencySymbol,
      enableManualUpi,
      enableCreditsCheckout,
      enableCashfreeGateway,
    } = body || {};

    if (upiId !== undefined && typeof upiId === 'string' && upiId.trim().length > 0 && !upiId.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Please enter a valid UPI ID (e.g. yourname@ybl or business@okaxis).' },
        { status: 400 }
      );
    }

    if (whatsappNumber !== undefined && typeof whatsappNumber === 'string') {
      const digits = whatsappNumber.replace(/[^0-9]/g, '');
      if (digits.length < 10 || digits.length > 15) {
        return NextResponse.json(
          { success: false, error: 'Please enter a valid WhatsApp phone number with country code (10–15 digits).' },
          { status: 400 }
        );
      }
    }

    const updated = updatePaymentSettings({
      paymentMethodLabel,
      upiId,
      upiPayeeName,
      whatsappNumber,
      paymentInstructions,
      enabledMethods,
      currencyCode,
      currencySymbol,
      enableManualUpi,
      enableCreditsCheckout,
      enableCashfreeGateway,
    });

    await logAdminAction(
      ADMIN_EMAIL,
      'update_payment_settings',
      'settings',
      'payment',
      {
        paymentMethodLabel: updated.paymentMethodLabel,
        upiId: updated.upiId,
        whatsappNumber: updated.whatsappNumber,
      },
      req
    );

    return NextResponse.json({
      success: true,
      settings: updated,
      message: 'Payment settings updated successfully.',
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update payment settings' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return handleAdminUpdate(req);
}

export async function POST(req: NextRequest) {
  return handleAdminUpdate(req);
}
