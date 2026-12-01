import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { 
  getGroupsDatabase, 
  replaceGroupsDatabase, 
  mergeGroupsDatabase,
  getRestrictedKeywordsServer,
  addRestrictedKeywordServer
} from '@/src/lib/groups-store';
import { 
  getCustomScriptsServer, 
  saveCustomScriptsServer,
  getAdsTxtServer,
  saveAdsTxtServer
} from '@/src/lib/server-scripts-persistence';
import { requireAdmin } from '@/src/lib/admin-auth';
import { isSafeExternalHttpUrl, verifySameOrigin } from '@/src/lib/security';
import { Group, GroupComment } from '@/src/types';
import { getPool } from '@/src/lib/db';
import { parseMysqlGroupRow } from '@/src/lib/groups-dal';
import { listBlogPosts, upsertBlogPostsBatch } from '@/src/lib/blog-dal';
import { generateSlug, isAdultGroup } from '@/src/utils/helpers';
import { uploadRawToR2 } from '@/src/lib/r2-storage';
import { revalidatePath } from 'next/cache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  const { searchParams } = new URL(req.url);
  const isFullBackup = searchParams.get('full') === 'true';
  const includeBlogs = searchParams.get('includeBlogs') !== 'false';
  const isAdultPortal = auth.portal === 'adult';

  try {
    const pool = getPool();
    let db: Group[] = [];

    // 1. Query raw MySQL database directly
    if (pool) {
      try {
        const [rows]: any = await pool.query('SELECT * FROM groups_dir ORDER BY createdAt DESC');
        if (Array.isArray(rows) && rows.length > 0) {
          db = rows.map((r: any) => parseMysqlGroupRow(r));
        }
      } catch (err: any) {
        console.warn('[MySQL backup GET notice]:', err?.message);
      }
    }

    // 2. Resilient fallback to memory store if MySQL returned 0 rows
    if (db.length === 0) {
      db = getGroupsDatabase();
    }

    // Scope exported groups to the active admin portal (main vs adult)
    db = db.filter((g) => (isAdultPortal ? isAdultGroup(g) : !isAdultGroup(g)));

    const restrictedKeywords = getRestrictedKeywordsServer();
    const customScripts = getCustomScriptsServer();
    const adsTxt = getAdsTxtServer();
    const blogPosts = includeBlogs
      ? await listBlogPosts({ status: 'all', domainScope: auth.portal }).catch(() => [])
      : [];

    let totalComments = 0;
    const allFlatComments: (GroupComment & { groupTitle: string; groupPlatform: string })[] = [];

    db.forEach(g => {
      if (Array.isArray(g.comments)) {
        totalComments += g.comments.length;
        g.comments.forEach(c => {
          allFlatComments.push({
            ...c,
            groupTitle: g.title,
            groupPlatform: g.platform,
          });
        });
      }
    });

    const backupData = {
      success: true,
      appName: isAdultPortal
        ? 'Adult Group Links Community Master Backup'
        : 'Group Links Community Master Backup',
      version: '4.1.0',
      portalScope: auth.portal,
      storageEngine: pool ? 'MySQL (Native)' : 'In-Memory Fallback',
      exportedAt: new Date().toISOString(),
      totalGroups: db.length,
      totalBlogPosts: blogPosts.length,
      totalComments,
      restrictedKeywords,
      customScripts,
      adsTxt,
      groups: db,
      blogPosts,
      allComments: allFlatComments,
    };

    if (isFullBackup) {
      const zip = new AdmZip();
      
      // Add the JSON data
      zip.addFile('backup_data.json', Buffer.from(JSON.stringify(backupData, null, 2)));
      
      // Add physical images by downloading from source (Hostinger/R2)
      // We will create a map of image URLs to their content in the zip
      for (const group of db) {
        if (group.imageUrl && isSafeExternalHttpUrl(group.imageUrl)) {
          try {
            const res = await fetch(group.imageUrl);
            if (res.ok) {
              const buffer = await res.arrayBuffer();
              const rawName = group.imageUrl.split('/').pop() || `${group.id}.webp`;
              const safeName = path.basename(rawName.split('?')[0]).replace(/[^a-zA-Z0-9._-]/g, '') || `${group.id}.webp`;
              zip.addFile(`images/${safeName}`, Buffer.from(buffer));
            }
          } catch (err) {
            console.warn(`[Backup] Failed to download image for group ${group.id}:`, group.imageUrl);
          }
        }
      }
      
      const zipBuffer = zip.toBuffer();
      const fileName = `grouplinks_backup_full_${new Date().toISOString().split('T')[0]}.zip`;

      return new Response(zipBuffer as any, {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          ...NO_CACHE_HEADERS
        }
      });
    }

    return NextResponse.json(backupData, { headers: NO_CACHE_HEADERS });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500, headers: NO_CACHE_HEADERS });
  }
}

export async function POST(req: NextRequest) {
  const originCheck = verifySameOrigin(req);
  if (!originCheck.valid) {
    return originCheck.response!;
  }

  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    let body: any = null;
    let mode: 'merge' | 'replace' = 'merge';

    if (contentType.includes('application/zip')) {
      const arrayBuffer = await req.arrayBuffer();
      const zip = new AdmZip(Buffer.from(arrayBuffer));
      const zipEntries = zip.getEntries();
      
      const dataEntry = zipEntries.find(e => e.entryName === 'backup_data.json');
      if (!dataEntry) {
        return NextResponse.json({ success: false, error: 'Invalid ZIP: backup_data.json missing' }, { status: 400 });
      }
      
      body = JSON.parse(dataEntry.getData().toString('utf8'));
      mode = body.mode === 'replace' ? 'replace' : 'merge';

      // Restore physical images
      
      for (const entry of zipEntries) {
        if (entry.entryName.startsWith('images/') && !entry.isDirectory) {
          const safeFileName = path.basename(entry.entryName).replace(/[^a-zA-Z0-9._-]/g, '');
          if (!safeFileName || safeFileName === '.' || safeFileName === '..') continue;
          await uploadRawToR2(`groups/${safeFileName}`, entry.getData());
        }
      }
    } else {
      body = await req.json();
      mode = body.mode === 'replace' ? 'replace' : 'merge';
    }

    let incomingGroups: Group[] = [];
    if (Array.isArray(body)) {
      incomingGroups = body;
    } else if (body && Array.isArray(body.groups)) {
      incomingGroups = body.groups;
    } else {
      return NextResponse.json(
        { success: false, error: 'Invalid backup file format. Expected a "groups" array or an array of groups.' },
        { status: 400 }
      );
    }

    // Restore restricted keywords if provided
    if (body && Array.isArray(body.restrictedKeywords) && body.restrictedKeywords.length > 0) {
      body.restrictedKeywords.forEach((kw: string) => {
        if (typeof kw === 'string' && kw.trim()) {
          addRestrictedKeywordServer(kw.trim());
        }
      });
    }

    // Restore custom scripts if provided
    if (body && body.customScripts && typeof body.customScripts === 'object') {
      saveCustomScriptsServer(body.customScripts);
    }

    // Restore ads.txt if provided
    if (body && typeof body.adsTxt === 'string') {
      saveAdsTxtServer(body.adsTxt);
    }

    // Restore blog posts if included in the backup bundle (strictly scoped to active portal)
    let blogRestored: { created: number; updated: number; skipped: number } | null = null;
    if (body && Array.isArray(body.blogPosts) && body.blogPosts.length > 0) {
      try {
        const scopedBlogPosts = body.blogPosts.map((p: any) => ({
          ...p,
          domainScope: auth.portal,
        }));
        const bRes = await upsertBlogPostsBatch(scopedBlogPosts, {
          mode: mode === 'replace' ? 'overwrite' : 'skip',
        });
        blogRestored = {
          created: bRes.created,
          updated: bRes.updated,
          skipped: bRes.skipped,
        };
        try {
          revalidatePath('/blog');
          revalidatePath('/sitemap.xml');
        } catch {}
      } catch (blogErr: any) {
        console.warn('[Backup POST blog restore notice]:', blogErr?.message);
      }
    }

    const pool = getPool();

    if (mode === 'replace') {
      let totalInserted = 0;
      if (pool && incomingGroups.length > 0) {
        try {
          await pool.query('DELETE FROM groups_dir');
          const CHUNK_SIZE = 50;
          for (let i = 0; i < incomingGroups.length; i += CHUNK_SIZE) {
            const chunk = incomingGroups.slice(i, i + CHUNK_SIZE);
            const placeholders: string[] = [];
            const values: any[] = [];
            for (const g of chunk) {
              placeholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
              const id = g.id || `grp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
              const slug = g.slug || generateSlug(g.title || id);
              const nowIso = new Date().toISOString();
              values.push(
                id,
                slug,
                g.title || 'Untitled Community',
                g.description || '',
                g.url || '#',
                (g.platform || 'whatsapp').toLowerCase(),
                g.category || 'General',
                g.language || 'English',
                g.region || 'Global',
                JSON.stringify(Array.isArray(g.customTags) ? g.customTags : []),
                g.imageUrl || '',
                Number(g.memberCount) || 0,
                g.verified ? 1 : 0,
                g.isNsfw ? 1 : 0,
                g.status || 'approved',
                g.isActive !== false ? 1 : 0,
                Number(g.safetyScore) || 95,
                Number(g.growthRate) || 12,
                Number(g.clicks) || 0,
                Number(g.upvotes) || 0,
                Number(g.bookmarks) || 0,
                g.createdAt || nowIso,
                g.publishedAt || nowIso,
                nowIso,
                JSON.stringify(Array.isArray(g.comments) ? g.comments : [])
              );
            }
            const batchSql = `
              INSERT IGNORE INTO groups_dir (
                id, slug, title, description, url, platform, category,
                language, region, customTags, imageUrl, memberCount,
                verified, isNsfw, status, isActive, safetyScore,
                growthRate, clicks, upvotes, bookmarks, createdAt,
                publishedAt, updatedAt, comments
              ) VALUES ${placeholders.join(', ')}
            `;
            await pool.query(batchSql, values);
            totalInserted += chunk.length;
          }
        } catch (err: any) {
          console.warn('[MySQL backup restore notice]:', err?.message);
        }
      }

      const res = replaceGroupsDatabase(incomingGroups);
      return NextResponse.json({
        success: true,
        mode: 'replace',
        total: totalInserted > 0 ? totalInserted : res.total,
        totalComments: res.totalComments,
        blogRestored,
        message: `Database replaced successfully: ${totalInserted > 0 ? totalInserted : res.total} groups restored${blogRestored ? ` (+ ${blogRestored.created} created, ${blogRestored.updated} updated blog posts)` : ''}.`,
      });
    } else {
      let totalInserted = 0;
      if (pool && incomingGroups.length > 0) {
        try {
          const CHUNK_SIZE = 50;
          for (let i = 0; i < incomingGroups.length; i += CHUNK_SIZE) {
            const chunk = incomingGroups.slice(i, i + CHUNK_SIZE);
            const placeholders: string[] = [];
            const values: any[] = [];
            for (const g of chunk) {
              placeholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
              const id = g.id || `grp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
              const slug = g.slug || generateSlug(g.title || id);
              const nowIso = new Date().toISOString();
              values.push(
                id,
                slug,
                g.title || 'Untitled Community',
                g.description || '',
                g.url || '#',
                (g.platform || 'whatsapp').toLowerCase(),
                g.category || 'General',
                g.language || 'English',
                g.region || 'Global',
                JSON.stringify(Array.isArray(g.customTags) ? g.customTags : []),
                g.imageUrl || '',
                Number(g.memberCount) || 0,
                g.verified ? 1 : 0,
                g.isNsfw ? 1 : 0,
                g.status || 'approved',
                g.isActive !== false ? 1 : 0,
                Number(g.safetyScore) || 95,
                Number(g.growthRate) || 12,
                Number(g.clicks) || 0,
                Number(g.upvotes) || 0,
                Number(g.bookmarks) || 0,
                g.createdAt || nowIso,
                g.publishedAt || nowIso,
                nowIso,
                JSON.stringify(Array.isArray(g.comments) ? g.comments : [])
              );
            }
            const batchSql = `
              INSERT IGNORE INTO groups_dir (
                id, slug, title, description, url, platform, category,
                language, region, customTags, imageUrl, memberCount,
                verified, isNsfw, status, isActive, safetyScore,
                growthRate, clicks, upvotes, bookmarks, createdAt,
                publishedAt, updatedAt, comments
              ) VALUES ${placeholders.join(', ')}
            `;
            await pool.query(batchSql, values);
            totalInserted += chunk.length;
          }
        } catch (err: any) {
          console.warn('[MySQL backup merge notice]:', err?.message);
        }
      }

      const res = mergeGroupsDatabase(incomingGroups);
      return NextResponse.json({
        success: true,
        mode: 'merge',
        added: res.added,
        updated: res.updated,
        total: res.total,
        totalComments: res.totalComments,
        blogRestored,
        message: `Successfully merged backup: ${res.added} added, ${res.updated} updated (${res.total} total groups)${blogRestored ? `, plus ${blogRestored.created} added / ${blogRestored.updated} updated blog posts` : ''}.`,
      });
    }
  } catch (error: any) {
    console.error('[Backup POST error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
