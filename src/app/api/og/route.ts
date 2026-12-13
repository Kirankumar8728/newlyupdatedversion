import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { readCdnFileBuffer } from '@/src/lib/r2';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

try {
  sharp.cache(false);
  sharp.concurrency(1);
} catch {}

const WIDTH = 1200;
const HEIGHT = 630;

interface PlatformPalette {
  label: string;
  accent: string;
  accentSoft: string;
  bgStart: string;
  bgEnd: string;
}

const PLATFORM_PALETTES: Record<string, PlatformPalette> = {
  whatsapp: {
    label: 'WHATSAPP COMMUNITY',
    accent: '#10b981',
    accentSoft: '#064e3b',
    bgStart: '#021a14',
    bgEnd: '#042f2e',
  },
  telegram: {
    label: 'TELEGRAM GROUP & CHANNEL',
    accent: '#38bdf8',
    accentSoft: '#0c4a6e',
    bgStart: '#031525',
    bgEnd: '#0f172a',
  },
  discord: {
    label: 'DISCORD SERVER',
    accent: '#818cf8',
    accentSoft: '#312e81',
    bgStart: '#0b0e24',
    bgEnd: '#1e1b4b',
  },
  reddit: {
    label: 'REDDIT COMMUNITY',
    accent: '#fb923c',
    accentSoft: '#7c2d12',
    bgStart: '#1f1008',
    bgEnd: '#18181b',
  },
  facebook: {
    label: 'FACEBOOK GROUP',
    accent: '#60a5fa',
    accentSoft: '#1e3a8a',
    bgStart: '#071326',
    bgEnd: '#0f172a',
  },
  signal: {
    label: 'SIGNAL GROUP',
    accent: '#3b82f6',
    accentSoft: '#1d4ed8',
    bgStart: '#071226',
    bgEnd: '#0f172a',
  },
  snapchat: {
    label: 'SNAPCHAT GROUP',
    accent: '#facc15',
    accentSoft: '#713f12',
    bgStart: '#1a1504',
    bgEnd: '#18181b',
  },
  instagram: {
    label: 'INSTAGRAM CHANNEL',
    accent: '#f472b6',
    accentSoft: '#831843',
    bgStart: '#1c0a18',
    bgEnd: '#0f172a',
  },
  blog: {
    label: 'EDITORIAL GUIDE',
    accent: '#a78bfa',
    accentSoft: '#4c1d95',
    bgStart: '#0b0a1f',
    bgEnd: '#0f172a',
  },
  default: {
    label: 'ACTIVE GROUP DIRECTORY',
    accent: '#34d399',
    accentSoft: '#065f46',
    bgStart: '#020617',
    bgEnd: '#0f172a',
  },
};

function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripUnsafeChars(input: string): string {
  // Remove control chars & unpaired surrogates that can break librsvg XML parsing
  return String(input || '')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = stripUnsafeChars(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine - 1) + '…' : word;
      continue;
    }
    if ((current + ' ' + word).length <= maxCharsPerLine) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(1, maxCharsPerLine - 1)) + '…';
        return lines;
      }
      current = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine - 1) + '…' : word;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function formatCompactMembers(raw: string | null): string {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M+ Members`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K+ Members`;
  return `${n.toLocaleString('en-US')} Members`;
}

function getInitials(title: string): string {
  const words = stripUnsafeChars(title)
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return 'GL';
}

function loadLocalIconByKey(iconKey: string | null): Buffer | null {
  if (!iconKey) return null;
  try {
    let key = iconKey.trim();
    if (key.startsWith('http://') || key.startsWith('https://')) {
      const parsed = new URL(key);
      if (parsed.hostname.toLowerCase() !== 'cdn.grouplinks.app') {
        return null;
      }
      key = parsed.pathname;
    }
    const local = readCdnFileBuffer(key);
    if (local && local.buffer.length > 100 && local.buffer.length < 3_000_000) {
      return local.buffer;
    }
  } catch {}
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const type = (searchParams.get('type') || 'home').toLowerCase();
    const platformKey = (searchParams.get('platform') || (type === 'blog' ? 'blog' : 'default')).toLowerCase();
    const palette = PLATFORM_PALETTES[platformKey] || PLATFORM_PALETTES.default;

    const rawTitle =
      searchParams.get('title') ||
      (type === 'home'
        ? 'Active WhatsApp, Telegram & Discord Groups'
        : 'Verified Online Communities Directory');
    const rawSubtitle =
      searchParams.get('subtitle') ||
      (type === 'home'
        ? 'Discover thousands of verified communities by category, country, and language on GroupLinks.'
        : 'Find the best and active groups of Telegram, WhatsApp, Discord and more on GroupLinks.');
    const rawCategory = searchParams.get('category') || (type === 'blog' ? 'Guides & Insights' : 'Verified Directory');
    const membersLabel = formatCompactMembers(searchParams.get('members'));
    const iconParam = searchParams.get('icon');

    const titleLines = wrapText(rawTitle, 26, 2);
    const subtitleLines = wrapText(rawSubtitle, 54, 2);
    const badgeLabel = escapeXml(stripUnsafeChars(palette.label).slice(0, 32));
    const categoryLabel = escapeXml(stripUnsafeChars(rawCategory).slice(0, 28));
    const initials = escapeXml(getInitials(rawTitle));

    const iconBuf = loadLocalIconByKey(iconParam);
    const hasIcon = Boolean(iconBuf);

    const titleTextX = 76;
    const titleStartY = titleLines.length === 1 ? 268 : 238;

    const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.bgStart}"/>
      <stop offset="100%" stop-color="${palette.bgEnd}"/>
    </linearGradient>
    <radialGradient id="glowTop" cx="85%" cy="18%" r="55%">
      <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="${palette.accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowBottom" cx="12%" cy="92%" r="48%">
      <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${palette.accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="iconGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${palette.accent}"/>
      <stop offset="100%" stop-color="${palette.accentSoft}"/>
    </linearGradient>
  </defs>

  <!-- Background -->
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bgGrad)"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glowTop)"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glowBottom)"/>

  <!-- Subtle Structural Grid Border -->
  <rect x="32" y="32" width="${WIDTH - 64}" height="${HEIGHT - 64}" rx="28" fill="none" stroke="#ffffff" stroke-opacity="0.10" stroke-width="1.5"/>

  <!-- Top Eyebrow Row -->
  <rect x="${titleTextX}" y="78" width="320" height="40" rx="20" fill="${palette.accent}" fill-opacity="0.16" stroke="${palette.accent}" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="${titleTextX + 20}" y="104" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="16" font-weight="700" letter-spacing="1.4" fill="${palette.accent}">${badgeLabel}</text>

  <!-- Right Side Visual Icon Frame -->
  <rect x="888" y="132" width="236" height="236" rx="44" fill="#0f172a" stroke="${palette.accent}" stroke-opacity="0.45" stroke-width="3"/>
  ${
    hasIcon
      ? ''
      : `<rect x="904" y="148" width="204" height="204" rx="34" fill="url(#iconGrad)"/>
  <text x="1006" y="274" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="84" font-weight="800" fill="#ffffff">${initials}</text>`
  }

  <!-- Main Headline (up to 2 lines) -->
  ${titleLines
    .map(
      (line, idx) =>
        `<text x="${titleTextX}" y="${titleStartY + idx * 72}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="56" font-weight="800" fill="#f8fafc">${escapeXml(line)}</text>`
    )
    .join('\n  ')}

  <!-- Description Snippet (up to 2 lines) -->
  ${subtitleLines
    .map(
      (line, idx) =>
        `<text x="${titleTextX}" y="${392 + idx * 36}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="24" font-weight="400" fill="#cbd5e1">${escapeXml(line)}</text>`
    )
    .join('\n  ')}

  <!-- Divider -->
  <line x1="${titleTextX}" y1="494" x2="${WIDTH - 76}" y2="494" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.5"/>

  <!-- Bottom Footer Bar -->
  <text x="${titleTextX}" y="548" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="28" font-weight="800" fill="#ffffff">Group<tspan fill="${palette.accent}">Links</tspan>.app</text>
  <text x="${titleTextX + 270}" y="546" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="20" font-weight="600" fill="#94a3b8">${categoryLabel}${membersLabel ? `  •  ${escapeXml(membersLabel)}` : ''}</text>

  <!-- Verified Pill on Right Footer -->
  <rect x="910" y="514" width="214" height="48" rx="14" fill="${palette.accent}"/>
  <text x="1017" y="545" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="20" font-weight="800" fill="#020617">JOIN COMMUNITY</text>
</svg>`.trim();

    let pipeline = sharp(Buffer.from(svg)).resize(WIDTH, HEIGHT);

    if (iconBuf) {
      try {
        const roundedMask = Buffer.from(
          `<svg width="204" height="204"><rect x="0" y="0" width="204" height="204" rx="34" ry="34" fill="#ffffff"/></svg>`
        );
        const processedIcon = await sharp(iconBuf)
          .resize(204, 204, { fit: 'cover' })
          .composite([{ input: roundedMask, blend: 'dest-in' }])
          .png()
          .toBuffer();

        pipeline = pipeline.composite([{ input: processedIcon, top: 148, left: 904 }]);
      } catch {
        // If icon decoding fails, keep the clean base SVG without crashing
      }
    }

    const pngBuffer = await pipeline.png({ compressionLevel: 8, quality: 90 }).toBuffer();

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(pngBuffer.length),
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.warn('[API /api/og] Falling back to minimal Discover card:', err);
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#020617"/><text x="600" y="310" text-anchor="middle" font-family="Arial, sans-serif" font-size="64" font-weight="800" fill="#ffffff">GroupLinks.app</text><text x="600" y="375" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" fill="#34d399">Active WhatsApp, Telegram &amp; Discord Communities</text></svg>`;
    const fallbackPng = await sharp(Buffer.from(fallbackSvg)).png().toBuffer();
    return new NextResponse(new Uint8Array(fallbackPng), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }
}
