import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthContext } from '@/src/lib/auth-helpers';
import { getUserById, updateUserProfile } from '@/src/lib/user-dal';
import { getGroupById } from '@/src/lib/groups-dal';
import { Group } from '@/src/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAuthenticated || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const user = await getUserById(auth.userId);
    const savedIds = Array.isArray(user?.savedGroupIds) ? user!.savedGroupIds : [];

    const groups: Group[] = [];
    for (const id of savedIds) {
      const g = await getGroupById(id);
      if (g) groups.push(g);
    }

    return NextResponse.json({
      success: true,
      savedGroupIds: savedIds,
      groups,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch saved groups' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAuthenticated || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Please log in to save communities.' }, { status: 401 });
    }

    const body = await req.json();
    const { groupId, action = 'toggle' } = body || {};

    if (!groupId || typeof groupId !== 'string') {
      return NextResponse.json({ success: false, error: 'Group ID is required.' }, { status: 400 });
    }

    const user = await getUserById(auth.userId);
    const currentIds = Array.isArray(user?.savedGroupIds) ? [...user!.savedGroupIds] : [];
    const exists = currentIds.includes(groupId);

    let nextIds: string[];
    let isSaved: boolean;

    if (action === 'add') {
      nextIds = exists ? currentIds : [groupId, ...currentIds];
      isSaved = true;
    } else if (action === 'remove') {
      nextIds = currentIds.filter(id => id !== groupId);
      isSaved = false;
    } else {
      if (exists) {
        nextIds = currentIds.filter(id => id !== groupId);
        isSaved = false;
      } else {
        nextIds = [groupId, ...currentIds];
        isSaved = true;
      }
    }

    await updateUserProfile(auth.userId, { savedGroupIds: nextIds });

    return NextResponse.json({
      success: true,
      isSaved,
      savedGroupIds: nextIds,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update saved groups' },
      { status: 500 }
    );
  }
}
