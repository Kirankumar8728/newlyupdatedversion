import { NextRequest, NextResponse } from 'next/server';
import { processAndStoreImageLocally } from '@/src/lib/local-image-processor';
import { getGroupById, updateGroup } from '@/src/lib/groups-dal';
import { resolveAuthContext } from '@/src/lib/auth-helpers';
import { isSafeExternalHttpUrl, verifySameOrigin } from '@/src/lib/security';

export async function POST(req: NextRequest) {
  const originCheck = verifySameOrigin(req);
  if (!originCheck.valid) {
    return originCheck.response!;
  }

  const auth = await resolveAuthContext(req);
  if (!auth.isAuthenticated || !auth.userId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const { url, platform, groupTitle, isAdult, groupId } = await req.json();

    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'Valid image url is required' }, { status: 400 });
    }

    const trimmedUrl = url.trim();
    if (!trimmedUrl.startsWith('data:image/') && !isSafeExternalHttpUrl(trimmedUrl)) {
      return NextResponse.json({ error: 'Unsafe or invalid external image URL' }, { status: 400 });
    }

    if (groupId) {
      const targetGroup = await getGroupById(String(groupId), { includePrivateFields: true });
      if (!targetGroup) {
        return NextResponse.json({ error: 'Group not found' }, { status: 404 });
      }
      const isOwner =
        auth.isAdmin ||
        (targetGroup as any).ownerId === auth.userId ||
        (targetGroup as any).claimedByUserId === auth.userId ||
        (auth.user?.email &&
          (targetGroup as any).authorEmail &&
          (targetGroup as any).authorEmail.toLowerCase() === auth.user.email.toLowerCase());

      if (!isOwner) {
        return NextResponse.json({ error: 'Forbidden: You do not own this group' }, { status: 403 });
      }
    }

    if (isAdult) {
      return NextResponse.json({ url: trimmedUrl });
    }

    const result = await processAndStoreImageLocally(trimmedUrl, platform, groupTitle, false);
    if (result.success && result.imageUrl) {
      if (groupId) {
        await updateGroup(String(groupId), { imageUrl: result.imageUrl });
      }
      return NextResponse.json({ url: result.imageUrl });
    }
    throw new Error(result.error || 'Failed to process image');
  } catch (error) {
    console.error('Error processing image:', error);
    return NextResponse.json({ error: 'Failed to process image' }, { status: 500 });
  }
}
