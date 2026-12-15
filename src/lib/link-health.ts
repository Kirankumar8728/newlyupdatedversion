import { Group } from '@/src/types';
import { getGroupsDatabase, persistCurrentGroups } from '@/src/lib/groups-store';

export interface LinkHealthResult {
  groupId: string;
  url: string;
  isActive: boolean;
  status: 'active' | 'revoked' | 'expired' | 'dead' | 'unverified';
  statusCode?: number;
  reason?: string;
  checkedAt: string;
}

/**
 * Pings a single group's invite URL to determine if it is active, expired, or revoked.
 */
export async function checkGroupLinkHealth(group: Group): Promise<LinkHealthResult> {
  const now = new Date().toISOString();
  const url = (group.url || '').trim();

  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return {
      groupId: group.id,
      url,
      isActive: false,
      status: 'dead',
      reason: 'Invalid or missing HTTP/HTTPS protocol',
      checkedAt: now,
    };
  }

  try {
    // Specialized mobile deep links & client-side apps that return 404/redirect to headless bots:
    if (
      url.includes('signal.group') ||
      url.includes('snapchat.com/t/') ||
      url.includes('matrix.to') ||
      url.includes('facebook.com/groups/')
    ) {
      return {
        groupId: group.id,
        url,
        isActive: true,
        status: 'active',
        statusCode: 200,
        checkedAt: now,
      };
    }

    // Specialized Discord invite validation (official v10 API — never fall through to JS-only HTML on 429/timeout)
    if (url.includes('discord.gg/') || url.includes('discord.com/invite/') || url.includes('discordapp.com/invite/')) {
      const match = url.match(/(?:discord\.(?:gg|io|me|li)\/|discord\.com\/invite\/|discordapp\.com\/invite\/)([a-zA-Z0-9_-]+)/i);
      if (match && match[1]) {
        try {
          const dController = new AbortController();
          const dTimeout = setTimeout(() => dController.abort(), 4500);
          const dRes = await fetch(`https://discord.com/api/v10/invites/${match[1]}?with_counts=true`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
              Accept: 'application/json',
            },
            signal: dController.signal,
          });
          clearTimeout(dTimeout);

          if (dRes.status === 404 || dRes.status === 410) {
            return {
              groupId: group.id,
              url,
              isActive: false,
              status: 'expired',
              statusCode: dRes.status,
              reason: 'Discord invite code has expired or is invalid',
              checkedAt: now,
            };
          }
          if (dRes.ok) {
            const json: any = await dRes.json().catch(() => null);
            if (json && json.code === 10006) {
              return {
                groupId: group.id,
                url,
                isActive: false,
                status: 'expired',
                statusCode: 404,
                reason: 'Discord invite code is unknown or expired',
                checkedAt: now,
              };
            }
            return {
              groupId: group.id,
              url,
              isActive: true,
              status: 'active',
              statusCode: 200,
              checkedAt: now,
            };
          }
          // 429 / 5xx / transient status from Discord API -> treat as active (never falsely mark inactive)
          return {
            groupId: group.id,
            url,
            isActive: true,
            status: 'active',
            statusCode: dRes.status,
            reason: `Discord API returned transient status ${dRes.status} (assumed active)`,
            checkedAt: now,
          };
        } catch {
          return {
            groupId: group.id,
            url,
            isActive: true,
            status: 'active',
            reason: 'Discord API check timed out (assumed active)',
            checkedAt: now,
          };
        }
      }
    }

    // Specialized Reddit subreddit validation via about.json first (avoids false positives from post bodies or 403 bot walls)
    if (url.includes('reddit.com/r/')) {
      const rMatch = url.match(/reddit\.com\/r\/([a-zA-Z0-9_]+)/i);
      if (rMatch && rMatch[1]) {
        const sub = rMatch[1];
        try {
          const rController = new AbortController();
          const rTimeout = setTimeout(() => rController.abort(), 4500);
          const rRes = await fetch(`https://www.reddit.com/r/${encodeURIComponent(sub)}/about.json`, {
            headers: {
              'User-Agent': 'web:grouplinks.app:v1.0 (by /u/grouplinks)',
              Accept: 'application/json',
            },
            signal: rController.signal,
          });
          clearTimeout(rTimeout);

          if (rRes.status === 404) {
            return {
              groupId: group.id,
              url,
              isActive: false,
              status: 'revoked',
              statusCode: 404,
              reason: 'Reddit community was not found',
              checkedAt: now,
            };
          }
          if (rRes.status === 403) {
            const json: any = await rRes.json().catch(() => null);
            if (json?.reason === 'banned' || json?.reason === 'private') {
              return {
                groupId: group.id,
                url,
                isActive: false,
                status: 'revoked',
                statusCode: 403,
                reason: `Reddit community is ${json.reason}`,
                checkedAt: now,
              };
            }
            // Datacenter WAF 403 without banned/private JSON -> assumed active
            return {
              groupId: group.id,
              url,
              isActive: true,
              status: 'active',
              statusCode: 403,
              reason: 'Reddit bot protection returned 403 (assumed active)',
              checkedAt: now,
            };
          }
          if (rRes.ok) {
            const json: any = await rRes.json().catch(() => null);
            if (json?.data?.display_name || json?.kind === 't5') {
              return {
                groupId: group.id,
                url,
                isActive: true,
                status: 'active',
                statusCode: 200,
                checkedAt: now,
              };
            }
          }
        } catch {
          // Fall through to gentle HTML check
        }
      }
    }

    // Normalize WhatsApp /invite/ URLs so chat.whatsapp.com/invite/CODE fetches cleanly
    let fetchTargetUrl = url;
    if (url.includes('chat.whatsapp.com/invite/')) {
      fetchTargetUrl = url.replace(/chat\.whatsapp\.com\/invite\//i, 'chat.whatsapp.com/');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    // Use platform-optimal User-Agent (WhatsApp & Telegram reliably serve full OpenGraph metadata to facebookexternalhit/1.1)
    const userAgent =
      fetchTargetUrl.includes('whatsapp.com') || fetchTargetUrl.includes('t.me') || fetchTargetUrl.includes('telegram.me')
        ? 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
        : 'Twitterbot/1.0';

    const headers: Record<string, string> = {
      'User-Agent': userAgent,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Cache-Control': 'no-cache',
    };

    const res = await fetch(fetchTargetUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
      redirect: 'follow',
    });

    clearTimeout(timeout);

    // HTTP 429 Rate Limited or 403 WAF block: indicates upstream host/CDN is live, do NOT mark inactive
    if (res.status === 429 || res.status === 403) {
      return {
        groupId: group.id,
        url,
        isActive: true,
        status: 'active',
        statusCode: res.status,
        reason: `Upstream host returned HTTP ${res.status} bot protection (link assumed active)`,
        checkedAt: now,
      };
    }

    // 404, 410 usually indicate dead/removed links
    if (res.status === 404 || res.status === 410) {
      return {
        groupId: group.id,
        url,
        isActive: false,
        status: 'expired',
        statusCode: res.status,
        reason: `HTTP ${res.status} Not Found / Gone`,
        checkedAt: now,
      };
    }

    if (!res.ok && res.status >= 500) {
      return {
        groupId: group.id,
        url,
        isActive: true,
        status: 'active',
        statusCode: res.status,
        reason: `Server returned status ${res.status}`,
        checkedAt: now,
      };
    }

    const html = await res.text().catch(() => '');
    const headHtml = html.slice(0, 12000).toLowerCase();
    const lowerHtml = html.toLowerCase();

    // Check Telegram revoked/expired indicators ONLY in page metadata/header (never posted channel messages!)
    if (fetchTargetUrl.includes('t.me/') || fetchTargetUrl.includes('telegram.me/')) {
      const hasCommunityProof =
        lowerHtml.includes('tgme_page_extra') ||
        lowerHtml.includes('tgme_channel_info') ||
        lowerHtml.includes('tgme_widget_message');

      if (
        !hasCommunityProof &&
        (
          headHtml.includes('the invite link has expired') ||
          headHtml.includes('this invite link has expired') ||
          headHtml.includes('this link has expired') ||
          headHtml.includes('channel does not exist') ||
          headHtml.includes('no channel with this link') ||
          headHtml.includes('this user does not exist')
        )
      ) {
        return {
          groupId: group.id,
          url,
          isActive: false,
          status: 'expired',
          statusCode: res.status,
          reason: 'Telegram invite has expired or channel does not exist',
          checkedAt: now,
        };
      }
    }

    // Check WhatsApp revoked/invalid indicators
    if (fetchTargetUrl.includes('chat.whatsapp.com/')) {
      if (
        lowerHtml.includes('this invite link was revoked') ||
        lowerHtml.includes('link has been revoked') ||
        lowerHtml.includes("couldn't find this group") ||
        lowerHtml.includes('this link was reset') ||
        lowerHtml.includes('reset invite link') ||
        lowerHtml.includes('this invite link is no longer valid') ||
        lowerHtml.includes("you can't join this group because this invite link was reset")
      ) {
        return {
          groupId: group.id,
          url,
          isActive: false,
          status: 'revoked',
          statusCode: res.status,
          reason: 'WhatsApp invite link was revoked or reset',
          checkedAt: now,
        };
      }
    }

    // Check Reddit banned/private subreddit indicators ONLY in page head (never random post text!)
    if (fetchTargetUrl.includes('reddit.com/r/')) {
      const hasSubMeta = headHtml.includes('og:description') || headHtml.includes('communityicon');
      if (
        !hasSubMeta &&
        (
          headHtml.includes("we couldn't find that community") ||
          headHtml.includes('community not found') ||
          headHtml.includes('community has been banned') ||
          headHtml.includes('this community is private')
        )
      ) {
        return {
          groupId: group.id,
          url,
          isActive: false,
          status: 'revoked',
          statusCode: res.status,
          reason: 'Reddit community was not found, banned, or set to private',
          checkedAt: now,
        };
      }
    }

    return {
      groupId: group.id,
      url,
      isActive: true,
      status: 'active',
      statusCode: res.status,
      checkedAt: now,
    };
  } catch (err: any) {
    // Network timeouts / bot protection can happen
    return {
      groupId: group.id,
      url,
      isActive: true, // Do not prematurely deactivate on simple network timeouts
      status: 'active',
      reason: err.message || 'Network check timeout',
      checkedAt: now,
    };
  }
}

/**
 * Runs the link health checker across all groups (or batch) and updates database state.
 */
export async function runBatchLinkHealthCheck(limit: number = 50): Promise<{
  totalChecked: number;
  activeCount: number;
  inactiveCount: number;
  results: LinkHealthResult[];
}> {
  const db = getGroupsDatabase();
  const targetGroups = db.slice(0, limit);
  const results: LinkHealthResult[] = [];

  let activeCount = 0;
  let inactiveCount = 0;

  for (const group of targetGroups) {
    const result = await checkGroupLinkHealth(group);
    results.push(result);

    // Update group health state in database
    group.isActive = result.isActive;
    group.is_active = result.isActive;
    group.healthStatus = result.status;
    group.lastHealthCheckedAt = result.checkedAt;
    if (!result.isActive) {
      group.isExpired = true;
      group.expiredReason = result.reason || 'Invite link is expired or invalid.';
    } else {
      group.isExpired = false;
      group.expiredReason = undefined;
    }

    if (result.isActive) {
      activeCount++;
    } else {
      inactiveCount++;
    }
  }

  persistCurrentGroups();

  return {
    totalChecked: targetGroups.length,
    activeCount,
    inactiveCount,
    results,
  };
}
