#!/usr/bin/env node
/**
 * Direct cdn.grouplinks.app Image Migration Engine (ZERO Cloudflare R2)
 * Downloads group images, optimizes them to 400x400 WebP using sharp,
 * and writes them directly into your persistent cdn.grouplinks.app storage directory.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

sharp.cache(false);
sharp.concurrency(1);

const CDN_DOMAIN = (
  process.env.CDN_PUBLIC_DOMAIN ||
  process.env.NEXT_PUBLIC_CDN_DOMAIN ||
  'https://cdn.grouplinks.app'
).replace(/\/+$/, '');

const CDN_STORAGE_DIR = process.env.CDN_STORAGE_DIR
  ? path.resolve(process.env.CDN_STORAGE_DIR)
  : path.resolve(process.cwd(), '..', '.grouplinks-cdn');

const GROUPS_FILE = path.join(process.cwd(), '.data', 'nexus-groups.json');
const isDryRun = process.argv.includes('--dry-run');

function sanitizeSegment(val) {
  return String(val || 'group')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'group';
}

async function run() {
  console.log('🚀 DIRECT CDN IMAGE MIGRATION ENGINE (cdn.grouplinks.app)');
  console.log(`🌐 Public CDN Domain : ${CDN_DOMAIN}`);
  console.log(`📁 Target Directory  : ${CDN_STORAGE_DIR}`);
  console.log(`🧪 Mode              : ${isDryRun ? 'DRY RUN' : 'LIVE SAVE'}\n`);

  if (!fs.existsSync(GROUPS_FILE)) {
    console.error(`❌ Groups file not found at ${GROUPS_FILE}`);
    process.exit(1);
  }

  const groups = JSON.parse(fs.readFileSync(GROUPS_FILE, 'utf-8'));
  let alreadyLocal = 0;
  let migrated = 0;
  let skippedAdult = 0;
  let failed = 0;

  if (!isDryRun) {
    fs.mkdirSync(CDN_STORAGE_DIR, { recursive: true });
  }

  for (const group of groups) {
    if (!group || !group.imageUrl || group.imageUrl.startsWith('data:')) continue;
    if (group.isNsfw || group.category === 'Adult / 18+') {
      skippedAdult++;
      continue;
    }

    if (group.imageUrl.includes('cdn.grouplinks.app')) {
      try {
        const key = new URL(group.imageUrl).pathname.replace(/^\/+/, '');
        if (fs.existsSync(path.join(CDN_STORAGE_DIR, key))) {
          alreadyLocal++;
          continue;
        }
      } catch {}
    }

    if (isDryRun) {
      migrated++;
      continue;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(group.imageUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        failed++;
        continue;
      }

      const rawBuf = Buffer.from(await res.arrayBuffer());
      const webpBuf = await sharp(rawBuf)
        .resize(400, 400, { fit: 'cover' })
        .webp({ quality: 80 })
        .toBuffer();

      const hash8 = crypto.createHash('sha256').update(webpBuf).digest('hex').slice(0, 8);
      const relKey = `image/${sanitizeSegment(group.platform || 'whatsapp')}/upload/${sanitizeSegment(group.title)}-${hash8}.webp`;
      const destPath = path.join(CDN_STORAGE_DIR, relKey);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, webpBuf);

      const nextUrl = `${CDN_DOMAIN}/${relKey}`;
      group.imageUrl = nextUrl;
      group.bannerUrl = nextUrl;
      migrated++;
    } catch {
      failed++;
    }
  }

  if (!isDryRun && migrated > 0) {
    fs.writeFileSync(GROUPS_FILE, JSON.stringify(groups), 'utf-8');
  }

  console.log(`✅ Done! Already local: ${alreadyLocal}, Migrated: ${migrated}, Skipped Adult: ${skippedAdult}, Failed: ${failed}`);
}

run().catch((err) => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
