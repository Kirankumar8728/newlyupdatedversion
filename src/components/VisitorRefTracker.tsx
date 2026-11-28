'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

const STORAGE_REF_KEY = 'gl_vref_code';
const STORAGE_VISITOR_KEY = 'gl_vref_visitor_id';

function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_VISITOR_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(STORAGE_VISITOR_KEY, generated);
    return generated;
  } catch {
    return `vis_${Date.now().toString(36)}`;
  }
}

export function VisitorRefTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastTrackedRef = useRef<string>('');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const urlRef = searchParams?.get('vref') || searchParams?.get('ref');
    let activeRef = '';
    try {
      if (urlRef && urlRef.trim()) {
        activeRef = urlRef.trim();
        sessionStorage.setItem(STORAGE_REF_KEY, activeRef);
        localStorage.setItem(STORAGE_REF_KEY, activeRef);
      } else {
        activeRef = sessionStorage.getItem(STORAGE_REF_KEY) || localStorage.getItem(STORAGE_REF_KEY) || '';
      }
    } catch {
      activeRef = urlRef?.trim() || '';
    }

    if (!activeRef) return;

    const currentPath = pathname || '/';
    const dedupeKey = `${activeRef}:${currentPath}`;
    if (lastTrackedRef.current === dedupeKey) return;
    lastTrackedRef.current = dedupeKey;

    const visitorId = getOrCreateVisitorId();

    fetch('/api/user/visitor-share/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refCode: activeRef,
        visitorId,
        pagePath: currentPath,
      }),
    }).catch(() => {});
  }, [pathname, searchParams]);

  return null;
}
