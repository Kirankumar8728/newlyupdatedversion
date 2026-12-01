import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthContext } from '@/src/lib/auth-helpers';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAuthenticated || !auth.userId) {
      return NextResponse.json(
        { success: false, error: 'Authentication required to check payment status.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const orderId = searchParams.get('order_id') || searchParams.get('orderId');

    if (!orderId) {
      return NextResponse.json(
        { success: false, error: 'order_id parameter is required.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const userPrefixFragment = auth.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
    if (orderId.startsWith('pts_') && !orderId.includes(userPrefixFragment) && !auth.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Order does not belong to your account.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }

    const cashfreeAppId = process.env.CASHFREE_APP_ID;
    const cashfreeSecretKey = process.env.CASHFREE_SECRET_KEY;
    const cashfreeEnv = process.env.CASHFREE_ENV || 'sandbox';

    if (!cashfreeAppId || !cashfreeSecretKey) {
      return NextResponse.json(
        { success: false, error: 'Payment gateway is not configured on the server.' },
        { status: 503, headers: NO_CACHE_HEADERS }
      );
    }

    const cashfreeBaseUrl =
      cashfreeEnv === 'production'
        ? 'https://api.cashfree.com/pg'
        : 'https://sandbox.cashfree.com/pg';

    const cfRes = await fetch(`${cashfreeBaseUrl}/orders/${encodeURIComponent(orderId)}`, {
      headers: {
        'x-api-version': '2023-08-01',
        'x-client-id': cashfreeAppId || '',
        'x-client-secret': cashfreeSecretKey || '',
      },
    });

    if (!cfRes.ok) {
      return NextResponse.json(
        { success: false, error: 'Unable to verify payment order with gateway.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const cfOrder: any = await cfRes.json();
    const orderUserId = cfOrder.order_tags?.userId || cfOrder.customer_details?.customer_id?.replace(/^cust_/, '');
    if (orderUserId && orderUserId !== auth.userId && !auth.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Payment order belongs to a different account.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }

    const orderStatus = (cfOrder.order_status || '').toLowerCase();
    const isPaid = orderStatus === 'paid' || orderStatus === 'success';

    return NextResponse.json({
      success: true,
      orderId,
      status: isPaid ? 'success' : orderStatus || 'pending',
      isPaid,
      amount: cfOrder.order_amount,
      currency: cfOrder.order_currency,
    }, { headers: NO_CACHE_HEADERS });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to check payment status' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
