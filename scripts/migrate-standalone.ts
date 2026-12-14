import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';

sharp.cache(false);
sharp.concurrency(1);

interface Group {
  id: string;
  platform?: string;
  imageUrl?: string;
  bannerUrl?: string;
  category?: string;
  isNsfw?: boolean;
  title: string;
}

const GROUPS_FILE = path.join(process.cwd(), '.data', 'nexus-groups.json');
const CDN_DOMAIN = (process.env.CDN_PUBLIC_DOMAIN || 'https://cdn.grouplinks.app').replace(/\/+$/, '');
const CDN_STORAGE_DIR = process.env.CDN_STORAGE_DIR
  ? path.resolve(process.env.CDN_STORAGE_DIR)
  : path.resolve(process.cwd(), '..', '.grouplinks-cdn');

function sanitizeSegment(val: string): string {
  return (val || 'group')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'group';
}

async function migrate() {
  console.log(`[CDN MIGRATION] Target domain: ${CDN_DOMAIN}`);
  console.log(`[CDN MIGRATION] Target storage directory: ${CDN_STORAGE_DIR}`);

  if (!fs.existsSync(GROUPS_FILE)) {
    console.error(`[CDN MIGRATION] Groups file not found at ${GROUPS_FILE}`);
    return;
  }

  fs.mkdirSync(CDN_STORAGE_DIR, { recursive: true });
  const groups = JSON.parse(fs.readFileSync(GROUPS_FILE, 'utf-8')) as Group[];
  let migrated = 0;

  for (const group of groups) {
    if (!group.imageUrl || group.imageUrl.startsWith('data:')) continue;
    if (group.isNsfw || group.category === 'Adult / 18+') continue;

    // Skip if already present on local cdn.grouplinks.app disk
    if (group.imageUrl.includes('cdn.grouplinks.app')) {
      try {
        const key = new URL(group.imageUrl).pathname.replace(/^\/+/, '');
        if (fs.existsSync(path.join(CDN_STORAGE_DIR, key))) continue;
      } catch {}
    }

    try {
      const res = await fetch(group.imageUrl);
      if (!res.ok) continue;
      const rawBuf = Buffer.from(await res.arrayBuffer());
      const webpBuf = await sharp(rawBuf)
        .resize(400, 400, { fit: 'cover' })
        .webp({ quality: 80 })
        .toBuffer();

      const hash8 = crypto.createHash('sha256').update(webpBuf).digest('hex').slice(0, 8);
      const platform = sanitizeSegment(group.platform || 'whatsapp');
      const titleSlug = sanitizeSegment(group.title);
      const relKey = `image/${platform}/upload/${titleSlug}-${hash8}.webp`;
      const destPath = path.join(CDN_STORAGE_DIR, relKey);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, webpBuf);

      const cdnUrl = `${CDN_DOMAIN}/${relKey}`;
      group.imageUrl = cdnUrl;
      group.bannerUrl = cdnUrl;
      migrated++;
    } catch (e: any) {
      console.warn(`[CDN MIGRATION] Skipped ${group.id}:`, e?.message);
    }
  }

  if (migrated > 0) {
    fs.writeFileSync(GROUPS_FILE, JSON.stringify(groups), 'utf-8');
  }
  console.log(`[CDN MIGRATION] Complete. Migrated ${migrated} images directly to ${CDN_DOMAIN}.`);
}

migrate();
