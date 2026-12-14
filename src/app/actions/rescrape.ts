'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getGroupBySlug, updateGroup, clearGroupsDalCache } from '@/src/lib/groups-dal';
import { scrapeGroupMetadataDirect } from '@/src/lib/metadata-scraper';
import { clearGroupsFromRam } from '@/src/lib/groups-store';
import {
  verifyAdminSessionToken,
  logAdminAction,
  getAdminCookieName,
  getPortalAdminConfig,
  AdminPortalScope,
} from '@/src/lib/admin-auth';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';
import { categoryToSlug, isAdultGroup } from '@/src/utils/helpers';
import { uploadImageToR2 } from '@/src/lib/r2-storage';

async function resolvePortalAdminAuth(adminToken?: string): Promise<{
  isAuth: boolean;
  portal: AdminPortalScope;
  adminEmail: string;
}> {
  const isAdultSub = await isAdultSubdomainRequest();
  const portal: AdminPortalScope = isAdultSub ? 'adult' : 'main';
  const cfg = getPortalAdminConfig(portal);

  if (adminToken && verifyAdminSessionToken(adminToken, portal)) {
    return { isAuth: true, portal, adminEmail: cfg.email };
  }

  try {
    const cookieStore = await cookies();
    const primaryCookie = cookieStore.get(getAdminCookieName(portal))?.value;
    if (primaryCookie && verifyAdminSessionToken(primaryCookie, portal)) {
      return { isAuth: true, portal, adminEmail: cfg.email };
    }
    if (portal === 'main') {
      const legacyCookie = cookieStore.get('nexus_admin_session')?.value;
      if (legacyCookie && verifyAdminSessionToken(legacyCookie, 'main')) {
        return { isAuth: true, portal, adminEmail: cfg.email };
      }
    }
  } catch {}

  return { isAuth: false, portal, adminEmail: cfg.email };
}

export async function triggerGroupRescrapeAction(groupIdOrSlug: string, adminToken?: string) {
  try {
    if (!groupIdOrSlug) {
      return { success: false, error: 'Group ID or slug is required.' };
    }

    const { isAuth, portal, adminEmail } = await resolvePortalAdminAuth(adminToken);

    if (!isAuth) {
      return { success: false, error: 'Unauthorized: Administrator session required.' };
    }

    const existingGroup = await getGroupBySlug(groupIdOrSlug);
    if (!existingGroup) {
      return { success: false, error: `Group "${groupIdOrSlug}" not found.` };
    }

    if ((portal === 'adult') !== isAdultGroup(existingGroup)) {
      return {
        success: false,
        error:
          portal === 'adult'
            ? 'This group belongs to the main grouplinks.app portal.'
            : 'Adult 18+ groups can only be managed from the adult.grouplinks.app admin portal.',
      };
    }

    const scraped = await scrapeGroupMetadataDirect(existingGroup.url || '');
    if (!scraped) {
      return { success: false, error: 'Failed to scrape metadata from source platform.' };
    }

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (scraped.title && scraped.title.trim()) {
      updates.title = scraped.title.trim();
    }

    if (scraped.imageUrl) {
      const cleanImg = scraped.imageUrl.trim().replace(/&amp;/g, '&');
      const isAdultTarget = Boolean(isAdultGroup(existingGroup) || scraped.suggestedCategory === 'Adult / 18+');
      
      let finalImg = cleanImg;
      if (!isAdultTarget) {
        try {
          const r2Res = await uploadImageToR2(cleanImg, scraped.title || existingGroup.title || 'group-icon');
          if (r2Res.success && r2Res.r2Url) {
            finalImg = r2Res.r2Url;
          }
        } catch (cdnErr) {
          console.warn('[CDN STORAGE ACTION] Mirror notice:', cdnErr);
        }
      }

      updates.imageUrl = finalImg;
      // Use the same icon or image for group background/banner as well
      updates.bannerUrl = finalImg;
    }

    if (scraped.description && scraped.description.trim()) {
      updates.description = scraped.description.trim();
    }

    if (scraped.memberCount && scraped.memberCount > 0) {
      updates.memberCount = scraped.memberCount;
    }

    if (scraped.isExpired) {
      updates.isExpired = true;
      updates.status = 'archived';
      updates.isActive = false;
    } else {
      updates.isExpired = false;
      if (existingGroup.status === 'archived' || !existingGroup.isActive) {
        updates.status = 'approved';
        updates.isActive = true;
      }
    }

    if (portal === 'adult') {
      updates.category = 'Adult / 18+';
      updates.isNsfw = true;
    } else if (
      scraped.suggestedCategory &&
      scraped.suggestedCategory !== existingGroup.category &&
      !isAdultGroup({ category: scraped.suggestedCategory })
    ) {
      updates.category = scraped.suggestedCategory;
    }
    if (scraped.suggestedLanguage && scraped.suggestedLanguage !== existingGroup.language) {
      updates.language = scraped.suggestedLanguage;
    }

    updates.isUserSubmission = true;
    updates.isManualEdit = true;

    const updatedGroup = await updateGroup(existingGroup.id, updates);

    // Invalidate in-memory caches
    try {
      clearGroupsFromRam();
      clearGroupsDalCache();
    } catch {}

    // Revalidate public caches for all users
    try {
      revalidatePath('/', 'layout');
      revalidatePath('/');
      if (existingGroup.platform) {
        revalidatePath(`/${existingGroup.platform}`);
        revalidatePath(`/${existingGroup.platform}-groups`);
      }
      if (existingGroup.slug) {
        revalidatePath(`/group/${existingGroup.slug}`);
      }
      if (existingGroup.id) {
        revalidatePath(`/group/${existingGroup.id}`);
      }
      if (existingGroup.category) {
        revalidatePath(`/category/${categoryToSlug(existingGroup.category)}`);
      }
      if (updates.category && updates.category !== existingGroup.category) {
        revalidatePath(`/category/${categoryToSlug(updates.category)}`);
      }
    } catch (revErr) {
      console.warn('[ACTION RESCRAPE] Cache revalidation notice:', revErr);
    }

    try {
      await logAdminAction(
        adminEmail,
        'server_action_rescrape_group',
        'group',
        existingGroup.id,
        { groupId: existingGroup.id, title: updates.title, isExpired: updates.isExpired, portal }
      );
    } catch {
      // ignore
    }

    return {
      success: true,
      message: 'Group metadata & icon re-scraped and updated live.',
      updatedGroup: updatedGroup || { ...existingGroup, ...updates },
    };
  } catch (err: any) {
    console.error('Error in triggerGroupRescrapeAction:', err);
    return { success: false, error: err.message || 'Server action error during re-scrape.' };
  }
}

/**
 * Unlinks and removes the custom group image (e.g. if flagged for adult content),
 * reverting the community to its deterministic category/platform fallback avatar.
 */
export async function unlinkGroupImageAction(groupIdOrSlug: string, adminToken?: string) {
  try {
    if (!groupIdOrSlug) {
      return { success: false, error: 'Group ID or slug is required.' };
    }

    const { isAuth, portal, adminEmail } = await resolvePortalAdminAuth(adminToken);
    if (!isAuth) {
      return { success: false, error: 'Unauthorized: Administrator session required.' };
    }

    const existingGroup = await getGroupBySlug(groupIdOrSlug);
    if (!existingGroup) {
      return { success: false, error: `Group "${groupIdOrSlug}" not found.` };
    }

    if ((portal === 'adult') !== isAdultGroup(existingGroup)) {
      return {
        success: false,
        error:
          portal === 'adult'
            ? 'This group belongs to the main grouplinks.app portal.'
            : 'Adult 18+ groups can only be managed from the adult.grouplinks.app admin portal.',
      };
    }

    const updates = {
      imageUrl: '',
      bannerUrl: '',
      replacedImageUrl: '',
      updatedAt: new Date().toISOString(),
      isManualEdit: true,
    };

    const updatedGroup = await updateGroup(existingGroup.id, updates);

    try {
      clearGroupsFromRam();
      clearGroupsDalCache();
    } catch {}

    try {
      revalidatePath('/', 'layout');
      revalidatePath('/');
      if (existingGroup.platform) {
        revalidatePath(`/${existingGroup.platform}`);
      }
      if (existingGroup.slug) {
        revalidatePath(`/group/${existingGroup.slug}`);
      }
      if (existingGroup.id) {
        revalidatePath(`/group/${existingGroup.id}`);
      }
    } catch {}

    try {
      await logAdminAction(
        adminEmail,
        'server_action_unlink_group_image',
        'group',
        existingGroup.id,
        { groupId: existingGroup.id, title: existingGroup.title, portal }
      );
    } catch {}

    return {
      success: true,
      message: 'Custom image successfully unlinked and reverted to fallback avatar.',
      updatedGroup: updatedGroup || { ...existingGroup, ...updates },
    };
  } catch (err: any) {
    console.error('Error in unlinkGroupImageAction:', err);
    return { success: false, error: err.message || 'Server action error while unlinking image.' };
  }
}

/**
 * Administrative action to toggle locking / unlocking user & visitor updates on a group.
 */
export async function toggleGroupLockAction(groupIdOrSlug: string, isLocked?: boolean, adminToken?: string) {
  try {
    if (!groupIdOrSlug) {
      return { success: false, error: 'Group ID or slug is required.' };
    }

    const { isAuth, portal, adminEmail } = await resolvePortalAdminAuth(adminToken);
    if (!isAuth) {
      return { success: false, error: 'Unauthorized: Administrator session required.' };
    }

    const existingGroup = await getGroupBySlug(groupIdOrSlug);
    if (!existingGroup) {
      return { success: false, error: `Group "${groupIdOrSlug}" not found.` };
    }

    if ((portal === 'adult') !== isAdultGroup(existingGroup)) {
      return {
        success: false,
        error:
          portal === 'adult'
            ? 'This group belongs to the main grouplinks.app portal.'
            : 'Adult 18+ groups can only be managed from the adult.grouplinks.app admin portal.',
      };
    }

    const targetLock = typeof isLocked === 'boolean' ? isLocked : !Boolean(existingGroup.isUpdateLocked);
    const updates = {
      isUpdateLocked: targetLock,
      allowUserUpdates: !targetLock,
      updatedAt: new Date().toISOString(),
    };

    const updatedGroup = await updateGroup(existingGroup.id, updates);

    try {
      clearGroupsFromRam();
      clearGroupsDalCache();
      revalidatePath('/', 'layout');
      revalidatePath('/');
      if (existingGroup.platform) revalidatePath(`/${existingGroup.platform}`);
      if (existingGroup.slug) revalidatePath(`/group/${existingGroup.slug}`);
      if (existingGroup.id) revalidatePath(`/group/${existingGroup.id}`);
    } catch {}

    try {
      await logAdminAction(
        adminEmail,
        'server_action_toggle_group_lock',
        'group',
        existingGroup.id,
        { groupId: existingGroup.id, isUpdateLocked: targetLock, portal }
      );
    } catch {}

    return {
      success: true,
      message: targetLock ? '🔒 Community updates disabled for visitors' : '🔓 Community updates enabled for visitors',
      isUpdateLocked: targetLock,
      updatedGroup: updatedGroup || { ...existingGroup, ...updates },
    };
  } catch (err: any) {
    console.error('Error in toggleGroupLockAction:', err);
    return { success: false, error: err.message || 'Server action error while toggling group lock.' };
  }
}

/**
 * Administrative action to update a group image with automatic cdn.grouplinks.app optimization.
 */
export async function changeGroupImageAction(groupIdOrSlug: string, newImageUrl: string, adminToken?: string) {
  try {
    if (!groupIdOrSlug || !newImageUrl) {
      return { success: false, error: 'Group ID and new image URL are required.' };
    }

    const { isAuth, portal, adminEmail } = await resolvePortalAdminAuth(adminToken);
    if (!isAuth) {
      return { success: false, error: 'Unauthorized: Administrator session required.' };
    }

    const existingGroup = await getGroupBySlug(groupIdOrSlug);
    if (!existingGroup) {
      return { success: false, error: `Group "${groupIdOrSlug}" not found.` };
    }

    if ((portal === 'adult') !== isAdultGroup(existingGroup)) {
      return {
        success: false,
        error:
          portal === 'adult'
            ? 'This group belongs to the main grouplinks.app portal.'
            : 'Adult 18+ groups can only be managed from the adult.grouplinks.app admin portal.',
      };
    }

    let finalImg = newImageUrl.trim();
    const isAdultTarget = isAdultGroup(existingGroup);
    if (!isAdultTarget) {
      try {
        const r2Res = await uploadImageToR2(finalImg, existingGroup.title || 'group-icon');
        if (r2Res.success && r2Res.r2Url) {
          finalImg = r2Res.r2Url;
        }
      } catch (cdnErr) {
        console.warn('[ADMIN CHANGE IMAGE ACTION] CDN notice:', cdnErr);
      }
    }

    const updates = {
      imageUrl: finalImg,
      bannerUrl: finalImg,
      updatedAt: new Date().toISOString(),
      isManualEdit: true,
    };

    const updatedGroup = await updateGroup(existingGroup.id, updates);

    try {
      clearGroupsFromRam();
      clearGroupsDalCache();
      revalidatePath('/', 'layout');
      revalidatePath('/');
      if (existingGroup.platform) revalidatePath(`/${existingGroup.platform}`);
      if (existingGroup.slug) revalidatePath(`/group/${existingGroup.slug}`);
      if (existingGroup.id) revalidatePath(`/group/${existingGroup.id}`);
    } catch {}

    try {
      await logAdminAction(
        adminEmail,
        'server_action_change_group_image',
        'group',
        existingGroup.id,
        { groupId: existingGroup.id, imageUrl: finalImg, portal }
      );
    } catch {}

    return {
      success: true,
      message: 'Group image updated successfully.',
      imageUrl: finalImg,
      updatedGroup: updatedGroup || { ...existingGroup, ...updates },
    };
  } catch (err: any) {
    console.error('Error in changeGroupImageAction:', err);
    return { success: false, error: err.message || 'Server action error while changing group image.' };
  }
}
