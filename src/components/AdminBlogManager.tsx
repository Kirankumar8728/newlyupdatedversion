'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { sanitizeBlogHtml } from '../lib/blog-seo';
import {
  FileText,
  Plus,
  Search,
  Edit3,
  Trash2,
  ExternalLink,
  Eye,
  Save,
  Send,
  ArrowLeft,
  Image as ImageIcon,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Link2,
  Bold,
  Italic,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Pilcrow,
  Code,
  Loader2,
  Sparkles,
  Globe,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Lock,
  Unlock,
  BookOpen,
  Download,
  RotateCcw,
  FileUp,
  X,
} from 'lucide-react';
import { BlogPost, BlogPostStatus } from '@/src/types/blog';
import {
  BLOG_CATEGORIES,
  analyzeBlogSeo,
  normalizeBlogSlug,
  extractFirstParagraphText,
} from '@/src/lib/blog-seo';
import {
  ParsedTxtBlogPost,
  formatBlogPostAsHtmlTxt,
  parseBlogBackupBundle,
  parseHtmlTxtBlogPost,
} from '@/src/lib/blog-io';
import { getAdminAuthHeaders, isAdultAdminPortal, safeParseApiResponse } from '@/src/utils/adminAuth';

type EditorMode = 'visual' | 'blocks' | 'html' | 'preview';

interface ContentBlock {
  id: string;
  type: 'p' | 'h2' | 'h3' | 'blockquote' | 'image' | 'ul' | 'ol' | 'raw';
  text: string;
  imageUrl?: string;
  imageAlt?: string;
  caption?: string;
  html?: string;
}

interface BlogStats {
  total: number;
  published: number;
  drafts: number;
  archived: number;
  totalWords: number;
}

function escapeHtmlText(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeHtmlText(text).replace(/"/g, '&quot;');
}

function parseHtmlToBlocks(html: string): ContentBlock[] {
  if (typeof window === 'undefined') return [];
  const trimmed = (html || '').trim();
  if (!trimmed) {
    return [{ id: `blk_${Date.now()}`, type: 'p', text: '' }];
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${trimmed}</div>`, 'text/html');
    const container = doc.body.firstElementChild;
    if (!container) return [{ id: `blk_${Date.now()}`, type: 'p', text: trimmed }];

    const blocks: ContentBlock[] = [];
    let idx = 0;

    Array.from(container.childNodes).forEach((node) => {
      idx += 1;
      const id = `blk_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      if (node.nodeType === Node.TEXT_NODE) {
        const txt = (node.textContent || '').trim();
        if (txt) {
          blocks.push({ id, type: 'p', text: txt });
        }
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();

      if (tag === 'h2' || tag === 'h3') {
        blocks.push({ id, type: tag, text: el.textContent || '' });
      } else if (tag === 'blockquote') {
        blocks.push({ id, type: 'blockquote', text: el.textContent || '' });
      } else if (tag === 'p') {
        const img = el.querySelector('img');
        if (img && (el.textContent || '').trim() === '') {
          blocks.push({
            id,
            type: 'image',
            text: '',
            imageUrl: img.getAttribute('src') || '',
            imageAlt: img.getAttribute('alt') || '',
            caption: '',
          });
        } else {
          blocks.push({
            id,
            type: 'p',
            text: el.textContent || '',
            html: el.innerHTML,
          });
        }
      } else if (tag === 'figure') {
        const img = el.querySelector('img');
        const figcaption = el.querySelector('figcaption');
        blocks.push({
          id,
          type: 'image',
          text: '',
          imageUrl: img?.getAttribute('src') || '',
          imageAlt: img?.getAttribute('alt') || '',
          caption: figcaption?.textContent || '',
        });
      } else if (tag === 'img') {
        blocks.push({
          id,
          type: 'image',
          text: '',
          imageUrl: el.getAttribute('src') || '',
          imageAlt: el.getAttribute('alt') || '',
          caption: '',
        });
      } else if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.querySelectorAll('li'))
          .map((li) => (li.textContent || '').trim())
          .filter(Boolean);
        blocks.push({
          id,
          type: tag,
          text: items.join('\n'),
        });
      } else {
        blocks.push({
          id,
          type: 'raw',
          text: el.textContent || '',
          html: el.outerHTML,
        });
      }
    });

    return blocks.length > 0 ? blocks : [{ id: `blk_${Date.now()}`, type: 'p', text: '' }];
  } catch {
    return [{ id: `blk_${Date.now()}`, type: 'raw', text: '', html: trimmed }];
  }
}

function serializeBlocksToHtml(blocks: ContentBlock[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'h2') {
        return `<h2>${escapeHtmlText(block.text)}</h2>`;
      }
      if (block.type === 'h3') {
        return `<h3>${escapeHtmlText(block.text)}</h3>`;
      }
      if (block.type === 'blockquote') {
        return `<blockquote><p>${escapeHtmlText(block.text)}</p></blockquote>`;
      }
      if (block.type === 'ul' || block.type === 'ol') {
        const items = (block.text || '')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => `<li>${escapeHtmlText(line)}</li>`)
          .join('');
        return `<${block.type}>${items}</${block.type}>`;
      }
      if (block.type === 'image') {
        const src = escapeAttr(block.imageUrl || '');
        const alt = escapeAttr(block.imageAlt || '');
        const cap = (block.caption || '').trim();
        if (!src) return '';
        return cap
          ? `<figure><img src="${src}" alt="${alt}" /><figcaption>${escapeHtmlText(cap)}</figcaption></figure>`
          : `<figure><img src="${src}" alt="${alt}" /></figure>`;
      }
      if (block.type === 'raw') {
        return block.html || `<p>${escapeHtmlText(block.text)}</p>`;
      }
      // Preserve inline formatting inside paragraph if plain text wasn't modified separately
      if (block.html !== undefined) {
        return `<p>${block.html}</p>`;
      }
      return `<p>${escapeHtmlText(block.text)}</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

export const AdminBlogManager: React.FC = () => {
  const isAdultPortal = isAdultAdminPortal();
  const blogHost = isAdultPortal ? 'adult.grouplinks.app' : 'grouplinks.app';
  const blogOrigin = `https://${blogHost}`;
  const [view, setView] = useState<'list' | 'editor'>('list');
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [stats, setStats] = useState<BlogStats>({
    total: 0,
    published: 0,
    drafts: 0,
    archived: 0,
    totalWords: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // List filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | BlogPostStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('');
  const [slug, setSlug] = useState<string>('');
  const [isSlugAutoSync, setIsSlugAutoSync] = useState<boolean>(true);
  const [excerpt, setExcerpt] = useState<string>('');
  const [content, setContent] = useState<string>('<p></p>');
  const [coverImage, setCoverImage] = useState<string>('');
  const [coverImageAlt, setCoverImageAlt] = useState<string>('');
  const [category, setCategory] = useState<string>('Guides');
  const [tagsInput, setTagsInput] = useState<string>('');
  const [authorName, setAuthorName] = useState<string>('Group Links Editorial');
  const [focusKeyword, setFocusKeyword] = useState<string>('');
  const [seoTitle, setSeoTitle] = useState<string>('');
  const [seoDescription, setSeoDescription] = useState<string>('');
  const [status, setStatus] = useState<BlogPostStatus>('draft');
  const [publishedAt, setPublishedAt] = useState<string | null>(null);

  const [editorMode, setEditorMode] = useState<EditorMode>('visual');
  const [blocks, setBlocks] = useState<ContentBlock[]>([]);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isUploadingCover, setIsUploadingCover] = useState<boolean>(false);

  // Insert Image popover/modal state inside writer
  const [showInsertImageModal, setShowInsertImageModal] = useState<boolean>(false);
  const [inlineImageUrl, setInlineImageUrl] = useState<string>('');
  const [inlineImageAlt, setInlineImageAlt] = useState<string>('');
  const [inlineImageCaption, setInlineImageCaption] = useState<string>('');
  const [isUploadingInlineImage, setIsUploadingInlineImage] = useState<boolean>(false);
  const [insertTargetBlockId, setInsertTargetBlockId] = useState<string | null>(null);

  // Insert Link popover/modal state
  const [showInsertLinkModal, setShowInsertLinkModal] = useState<boolean>(false);
  const [linkUrlInput, setLinkUrlInput] = useState<string>(`${blogOrigin}/`);
  const [linkLabelInput, setLinkLabelInput] = useState<string>('');

  // Import / Export / Restore state
  const [showTransferPanel, setShowTransferPanel] = useState<boolean>(false);
  const [transferTab, setTransferTab] = useState<'txt' | 'restore'>('txt');
  const [rawPasteTxt, setRawPasteTxt] = useState<string>('');
  const [queuedTxtFiles, setQueuedTxtFiles] = useState<
    Array<{ filename: string; rawContent: string; parsed: ParsedTxtBlogPost; category: string; slug: string }>
  >([]);
  const [importTargetStatus, setImportTargetStatus] = useState<BlogPostStatus>('published');
  const [restoreMode, setRestoreMode] = useState<'skip' | 'overwrite'>('skip');
  const [isTransferring, setIsTransferring] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [backupFileName, setBackupFileName] = useState<string>('');
  const [backupPreviewPosts, setBackupPreviewPosts] = useState<
    Array<{ title: string; slug?: string; status?: string }>
  >([]);
  const [backupRawJson, setBackupRawJson] = useState<string>('');

  const visualEditorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);
  const inlineFileInputRef = useRef<HTMLInputElement | null>(null);
  const txtBatchInputRef = useRef<HTMLInputElement | null>(null);
  const jsonBackupInputRef = useRef<HTMLInputElement | null>(null);

  const showNotice = useCallback((type: 'success' | 'error', message: string) => {
    setNotice({ type, message });
    setTimeout(() => {
      setNotice((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  }, []);

  const fetchPosts = useCallback(async () => {
    setIsLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const res = await fetch(`/api/admin/blog?${params.toString()}`, {
        headers: getAdminAuthHeaders(),
        cache: 'no-store',
      });
      const parsed = await safeParseApiResponse(res);
      if (!parsed.ok || !parsed.data?.success) {
        throw new Error(parsed.error || parsed.data?.error || 'Failed to load blog articles.');
      }
      const data = parsed.data;
      setPosts(Array.isArray(data.posts) ? data.posts : []);
      if (data.stats) setStats(data.stats);
    } catch (err: any) {
      setListError(err?.message || 'Could not load blog posts.');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchPosts();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchPosts]);

  // Real-time SEO score & Word Count while writing
  const liveSeo = useMemo(() => {
    return analyzeBlogSeo({
      title,
      slug,
      excerpt,
      content,
      coverImage,
      coverImageAlt,
      focusKeyword,
      seoTitle,
      seoDescription,
    });
  }, [title, slug, excerpt, content, coverImage, coverImageAlt, focusKeyword, seoTitle, seoDescription]);

  // Sync visual editor DOM when opening a post or switching into Visual mode
  useEffect(() => {
    if (view === 'editor' && editorMode === 'visual' && visualEditorRef.current) {
      if (visualEditorRef.current.innerHTML !== content) {
        visualEditorRef.current.innerHTML = content || '<p><br></p>';
      }
    }
  }, [view, editorMode, editingId]);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (isSlugAutoSync) {
      setSlug(normalizeBlogSlug(val));
    }
  };

  const handleStartNewPost = () => {
    setEditingId(null);
    setTitle('');
    setSlug('');
    setIsSlugAutoSync(true);
    setExcerpt('');
    setContent('<p>Start writing your article paragraph here...</p>');
    setCoverImage('');
    setCoverImageAlt('');
    setCategory('Guides');
    setTagsInput('');
    setAuthorName('Group Links Editorial');
    setFocusKeyword('');
    setSeoTitle('');
    setSeoDescription('');
    setStatus('draft');
    setPublishedAt(null);
    setEditorMode('visual');
    setView('editor');
    setTimeout(() => {
      if (visualEditorRef.current) {
        visualEditorRef.current.innerHTML = '<p>Start writing your article paragraph here...</p>';
      }
    }, 30);
  };

  const handleOpenEditPost = (post: BlogPost) => {
    setEditingId(post.id);
    setTitle(post.title);
    setSlug(post.slug);
    setIsSlugAutoSync(false);
    setExcerpt(post.excerpt || '');
    setContent(post.content || '<p></p>');
    setCoverImage(post.coverImage || '');
    setCoverImageAlt(post.coverImageAlt || '');
    setCategory(post.category || 'Guides');
    setTagsInput((post.tags || []).join(', '));
    setAuthorName(post.authorName || 'Group Links Editorial');
    setFocusKeyword(post.focusKeyword || '');
    setSeoTitle(post.seoTitle || '');
    setSeoDescription(post.seoDescription || '');
    setStatus(post.status || 'draft');
    setPublishedAt(post.publishedAt || null);
    setEditorMode('visual');
    setView('editor');
    setTimeout(() => {
      if (visualEditorRef.current) {
        visualEditorRef.current.innerHTML = post.content || '<p></p>';
      }
    }, 30);
  };

  const handleSwitchEditorMode = (nextMode: EditorMode) => {
    let latestHtml = content;
    if (editorMode === 'visual' && visualEditorRef.current) {
      latestHtml = visualEditorRef.current.innerHTML;
      setContent(latestHtml);
    } else if (editorMode === 'blocks') {
      latestHtml = serializeBlocksToHtml(blocks);
      setContent(latestHtml);
    }

    if (nextMode === 'blocks') {
      setBlocks(parseHtmlToBlocks(latestHtml));
    }

    setEditorMode(nextMode);

    if (nextMode === 'visual') {
      setTimeout(() => {
        if (visualEditorRef.current) {
          visualEditorRef.current.innerHTML = latestHtml || '<p><br></p>';
        }
      }, 20);
    }
  };

  const saveSelectionRange = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && visualEditorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelectionAndInsertHtml = (htmlToInsert: string) => {
    if (!visualEditorRef.current) return;
    visualEditorRef.current.focus();
    const sel = window.getSelection();
    if (savedRangeRef.current && sel) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
    try {
      document.execCommand('insertHTML', false, htmlToInsert);
    } catch {
      visualEditorRef.current.innerHTML += htmlToInsert;
    }
    const updated = visualEditorRef.current.innerHTML;
    setContent(updated);
    savedRangeRef.current = null;
  };

  const applyFormatCommand = (command: string, value?: string) => {
    if (editorMode !== 'visual' || !visualEditorRef.current) return;
    visualEditorRef.current.focus();
    try {
      document.execCommand(command, false, value);
    } catch {}
    setContent(visualEditorRef.current.innerHTML);
  };

  const uploadImageAsset = async (
    fileOrUrl: File | string
  ): Promise<{ url: string; storage: string } | null> => {
    const authHeaders = getAdminAuthHeaders();
    if (typeof fileOrUrl === 'string') {
      const res = await fetch('/api/admin/blog/upload-image', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          imageUrl: fileOrUrl,
          slug: slug || title || 'blog-image',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Image upload failed.');
      }
      return { url: data.url, storage: data.storage };
    }

    const formData = new FormData();
    formData.append('file', fileOrUrl);
    formData.append('slug', slug || title || 'blog-image');

    const headersWithoutContentType: Record<string, string> = {};
    if (authHeaders.Authorization) {
      headersWithoutContentType.Authorization = authHeaders.Authorization;
    }

    const res = await fetch('/api/admin/blog/upload-image', {
      method: 'POST',
      headers: headersWithoutContentType,
      body: formData,
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'File upload failed.');
    }
    return { url: data.url, storage: data.storage };
  };

  const handleCoverFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingCover(true);
    try {
      const uploaded = await uploadImageAsset(file);
      if (uploaded?.url) {
        setCoverImage(uploaded.url);
        if (!coverImageAlt.trim() && title.trim()) {
          setCoverImageAlt(title.trim());
        }
        showNotice(
          'success',
          `Cover image optimized & uploaded (${uploaded.storage === 'cdn' || uploaded.storage === 'r2' ? 'cdn.grouplinks.app' : 'local storage'}).`
        );
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to upload cover image.');
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleInlineFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingInlineImage(true);
    try {
      const uploaded = await uploadImageAsset(file);
      if (uploaded?.url) {
        setInlineImageUrl(uploaded.url);
        if (!inlineImageAlt.trim()) {
          setInlineImageAlt(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
        }
        showNotice('success', 'Image uploaded and ready to insert into your article.');
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to upload inline image.');
    } finally {
      setIsUploadingInlineImage(false);
    }
  };

  const handleConfirmInsertImage = () => {
    const cleanUrl = inlineImageUrl.trim();
    if (!cleanUrl) {
      showNotice('error', 'Please upload an image or enter an image URL first.');
      return;
    }

    const alt = inlineImageAlt.trim() || title.trim() || 'Article illustration';
    const caption = inlineImageCaption.trim();

    if (editorMode === 'blocks') {
      const newBlock: ContentBlock = {
        id: `blk_img_${Date.now()}`,
        type: 'image',
        text: '',
        imageUrl: cleanUrl,
        imageAlt: alt,
        caption,
      };
      setBlocks((prev) => {
        if (insertTargetBlockId) {
          const idx = prev.findIndex((b) => b.id === insertTargetBlockId);
          if (idx !== -1) {
            const copy = [...prev];
            copy.splice(idx + 1, 0, newBlock);
            const serialized = serializeBlocksToHtml(copy);
            setContent(serialized);
            return copy;
          }
        }
        const next = [...prev, newBlock];
        setContent(serializeBlocksToHtml(next));
        return next;
      });
    } else {
      const figHtml = caption
        ? `<figure><img src="${escapeAttr(cleanUrl)}" alt="${escapeAttr(alt)}" /><figcaption>${escapeHtmlText(caption)}</figcaption></figure><p><br></p>`
        : `<figure><img src="${escapeAttr(cleanUrl)}" alt="${escapeAttr(alt)}" /></figure><p><br></p>`;

      if (editorMode === 'visual' && visualEditorRef.current) {
        restoreSelectionAndInsertHtml(figHtml);
      } else {
        setContent((prev) => `${prev}\n${figHtml}`);
      }
    }

    setShowInsertImageModal(false);
    setInlineImageUrl('');
    setInlineImageAlt('');
    setInlineImageCaption('');
    setInsertTargetBlockId(null);
  };

  const handleConfirmInsertLink = () => {
    const url = linkUrlInput.trim();
    if (!url) return;
    const label = linkLabelInput.trim() || url;
    if (editorMode === 'visual' && visualEditorRef.current) {
      restoreSelectionAndInsertHtml(
        `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtmlText(label)}</a>`
      );
    } else {
      setContent((prev) => `${prev}\n<p><a href="${escapeAttr(url)}">${escapeHtmlText(label)}</a></p>`);
    }
    setShowInsertLinkModal(false);
    setLinkUrlInput('https://grouplinks.app/');
    setLinkLabelInput('');
  };

  // Block-mode helpers
  const updateBlock = (id: string, patch: Partial<ContentBlock>) => {
    setBlocks((prev) => {
      const next = prev.map((b) => {
        if (b.id !== id) return b;
        const updated = { ...b, ...patch };
        if (patch.text !== undefined) {
          delete updated.html;
        }
        return updated;
      });
      setContent(serializeBlocksToHtml(next));
      return next;
    });
  };

  const addBlockAfter = (afterId: string | null, type: ContentBlock['type']) => {
    const newBlock: ContentBlock = {
      id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      text: type === 'h2' ? 'Section Heading' : type === 'h3' ? 'Subheading' : '',
    };
    setBlocks((prev) => {
      const next = [...prev];
      if (!afterId) {
        next.push(newBlock);
      } else {
        const idx = next.findIndex((b) => b.id === afterId);
        next.splice(idx === -1 ? next.length : idx + 1, 0, newBlock);
      }
      setContent(serializeBlocksToHtml(next));
      return next;
    });
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      if (idx === -1) return prev;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      setContent(serializeBlocksToHtml(copy));
      return copy;
    });
  };

  const removeBlock = (id: string) => {
    setBlocks((prev) => {
      const filtered = prev.filter((b) => b.id !== id);
      const next =
        filtered.length > 0 ? filtered : [{ id: `blk_${Date.now()}`, type: 'p' as const, text: '' }];
      setContent(serializeBlocksToHtml(next));
      return next;
    });
  };

  const handleSavePost = async (targetStatus?: BlogPostStatus) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      showNotice('error', 'Please enter a blog post title before saving.');
      return;
    }

    let finalContent = content;
    if (editorMode === 'visual' && visualEditorRef.current) {
      finalContent = visualEditorRef.current.innerHTML;
      setContent(finalContent);
    } else if (editorMode === 'blocks') {
      finalContent = serializeBlocksToHtml(blocks);
      setContent(finalContent);
    }

    const finalSlug = normalizeBlogSlug(slug || cleanTitle);
    if (!finalSlug) {
      showNotice('error', `Please set a valid custom URL slug for ${blogHost}/blog/.`);
      return;
    }

    const effectiveStatus = targetStatus || status;
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setIsSaving(true);
    try {
      const method = editingId ? 'PUT' : 'POST';
      const payload = {
        id: editingId || undefined,
        title: cleanTitle,
        slug: finalSlug,
        excerpt: excerpt.trim(),
        content: finalContent,
        coverImage: coverImage.trim(),
        coverImageAlt: coverImageAlt.trim(),
        category,
        tags,
        authorName: authorName.trim() || 'Group Links Editorial',
        focusKeyword: focusKeyword.trim(),
        seoTitle: seoTitle.trim(),
        seoDescription: seoDescription.trim(),
        status: effectiveStatus,
        publishedAt:
          effectiveStatus === 'published' ? publishedAt || new Date().toISOString() : publishedAt,
      };

      const res = await fetch('/api/admin/blog', {
        method,
        headers: getAdminAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const parsed = await safeParseApiResponse(res);
      if (!parsed.ok || !parsed.data?.success) {
        throw new Error(parsed.error || parsed.data?.error || 'Failed to save blog post.');
      }
      const data = parsed.data;

      const saved: BlogPost = data.post;
      setEditingId(saved.id);
      setSlug(saved.slug);
      setStatus(saved.status);
      setPublishedAt(saved.publishedAt);
      setExcerpt(saved.excerpt);
      showNotice('success', data.message || 'Blog article saved.');
      fetchPosts();
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not save blog article.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickStatusToggle = async (post: BlogPost, nextStatus: BlogPostStatus) => {
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'PUT',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          id: post.id,
          status: nextStatus,
          publishedAt:
            nextStatus === 'published' ? post.publishedAt || new Date().toISOString() : post.publishedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update status.');
      }
      showNotice('success', data.message || `Updated "${post.title}" to ${nextStatus}.`);
      fetchPosts();
    } catch (err: any) {
      showNotice('error', err?.message || 'Status update failed.');
    }
  };

  const handleDeletePost = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/admin/blog?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminAuthHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Delete failed.');
      }
      setConfirmDeleteId(null);
      showNotice('success', data.message || 'Article deleted.');
      fetchPosts();
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not delete article.');
    } finally {
      setDeletingId(null);
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportAllJson = async () => {
    setIsExporting(true);
    try {
      const res = await fetch('/api/admin/blog/transfer?format=json', {
        headers: getAdminAuthHeaders(),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to export blog posts.');
      }
      const jsonText = await res.text();
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerDownload(
        new Blob([jsonText], { type: 'application/json;charset=utf-8' }),
        isAdultPortal
          ? `adult-grouplinks-blog-backup-${dateStamp}.json`
          : `grouplinks-blog-backup-${dateStamp}.json`
      );
      showNotice('success', `Exported ${stats.total} blog post(s) for ${blogHost} to JSON backup.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportSingleTxt = (post: Pick<BlogPost, 'title' | 'slug' | 'seoDescription' | 'excerpt' | 'content'>) => {
    const txtContent = formatBlogPostAsHtmlTxt(post);
    const filename = `${normalizeBlogSlug(post.slug || post.title) || 'blog-post'}.txt`;
    triggerDownload(new Blob([txtContent], { type: 'text/plain;charset=utf-8' }), filename);
    showNotice('success', `Downloaded ${filename}`);
  };

  const handleTxtFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const loaded: Array<{
      filename: string;
      rawContent: string;
      parsed: ParsedTxtBlogPost;
      category: string;
      slug: string;
    }> = [];

    for (const file of fileList) {
      const text = await file.text();
      const parsed = parseHtmlTxtBlogPost(text, file.name);
      loaded.push({
        filename: file.name,
        rawContent: text,
        parsed,
        category: parsed.category,
        slug: parsed.slug,
      });
    }

    setQueuedTxtFiles((prev) => [...prev, ...loaded]);
    setTransferTab('txt');
    setShowTransferPanel(true);
  };

  const handleAddPastedTxtToQueue = () => {
    const trimmed = rawPasteTxt.trim();
    if (!trimmed) {
      showNotice('error', 'Paste HTML or .txt blog post content first.');
      return;
    }
    const parsed = parseHtmlTxtBlogPost(trimmed, 'pasted-post.txt');
    setQueuedTxtFiles((prev) => [
      ...prev,
      {
        filename: `${parsed.slug || 'pasted-post'}.txt`,
        rawContent: trimmed,
        parsed,
        category: parsed.category,
        slug: parsed.slug,
      },
    ]);
    setRawPasteTxt('');
  };

  const handleConfirmTxtBatchImport = async () => {
    if (queuedTxtFiles.length === 0) {
      showNotice('error', 'Add or upload at least one .txt / .html post to import.');
      return;
    }
    setIsTransferring(true);
    try {
      const res = await fetch('/api/admin/blog/transfer', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          action: 'import_txt_batch',
          status: importTargetStatus,
          mode: restoreMode,
          files: queuedTxtFiles.map((item) => ({
            filename: item.filename,
            content: item.rawContent,
            category: item.category,
            slug: item.slug,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to import posts.');
      }
      setQueuedTxtFiles([]);
      setShowTransferPanel(false);
      showNotice('success', data.message || 'Imported blog posts successfully.');
      fetchPosts();
    } catch (err: any) {
      showNotice('error', err?.message || 'Batch import failed.');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleJsonBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsedItems = parseBlogBackupBundle(raw);
      setBackupFileName(file.name);
      setBackupRawJson(raw);
      setBackupPreviewPosts(
        parsedItems.map((p) => ({
          title: p.title,
          slug: p.slug,
          status: p.status,
        }))
      );
      setTransferTab('restore');
      setShowTransferPanel(true);
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not parse backup JSON file.');
    }
  };

  const handleConfirmJsonRestore = async () => {
    if (!backupRawJson) {
      showNotice('error', 'Choose a valid blog backup .json file first.');
      return;
    }
    setIsTransferring(true);
    try {
      const res = await fetch('/api/admin/blog/transfer', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          action: 'restore_json',
          mode: restoreMode,
          rawJson: backupRawJson,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Backup restore failed.');
      }
      setBackupRawJson('');
      setBackupFileName('');
      setBackupPreviewPosts([]);
      setShowTransferPanel(false);
      showNotice('success', data.message || 'Blog backup restored.');
      fetchPosts();
    } catch (err: any) {
      showNotice('error', err?.message || 'Restore failed.');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleRestoreStarterPosts = async () => {
    setIsTransferring(true);
    try {
      const res = await fetch('/api/admin/blog/transfer', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          action: 'restore_starter',
          mode: restoreMode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to restore starter posts.');
      }
      showNotice('success', data.message || 'Starter blog posts restored.');
      fetchPosts();
    } catch (err: any) {
      showNotice('error', err?.message || 'Starter restore failed.');
    } finally {
      setIsTransferring(false);
    }
  };

  const seoColorClasses =
    liveSeo.score >= 80
      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500'
      : liveSeo.score >= 60
      ? 'text-sky-600 dark:text-sky-400 bg-sky-500'
      : liveSeo.score >= 35
      ? 'text-amber-600 dark:text-amber-400 bg-amber-500'
      : 'text-rose-600 dark:text-rose-400 bg-rose-500';

  const seoTextColor = seoColorClasses.split(' ').slice(0, 2).join(' ');
  const seoBarColor = seoColorClasses.split(' ')[2];

  const previewSlug = normalizeBlogSlug(slug || title) || 'your-custom-url';
  const effectiveSerpTitle = (seoTitle || title || 'Your Blog Post Title').trim();
  const effectiveSerpDesc = (
    seoDescription ||
    excerpt ||
    extractFirstParagraphText(content) ||
    'Write an engaging paragraph excerpt or meta description to preview how your article appears on Google.'
  ).trim();

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5 bg-neutral-50/40 dark:bg-neutral-950">
      {/* Feedback Notice Banner */}
      {notice && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {view === 'list' ? (
        <div className="space-y-5 max-w-7xl mx-auto">
          {/* Header & Telemetry Summary */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
            <div>
              <h2 className="text-xl font-extrabold text-neutral-900 dark:text-white flex items-center gap-2 flex-wrap">
                <BookOpen className={`w-5 h-5 ${isAdultPortal ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-600 dark:text-indigo-400'}`} />
                <span>{isAdultPortal ? 'Adult 18+ Blog Content Studio (/blog)' : 'Blog Content Studio (/blog)'}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                  isAdultPortal
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                }`}>
                  {blogHost} ONLY
                </span>
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Articles published here appear exclusively on{' '}
                <span className={`font-mono ${isAdultPortal ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-600 dark:text-indigo-400'}`}>{blogHost}/blog/</span>{' '}
                and never leak across domains.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportAllJson}
                disabled={isExporting}
                title="Export all blog posts as JSON backup"
                className="px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:border-indigo-500 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 text-emerald-500" />}
                <span>Export Posts</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTransferPanel((prev) => !prev);
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showTransferPanel
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:border-indigo-500'
                }`}
              >
                <FileUp className="w-4 h-4 text-indigo-500" />
                <span>Import .txt / Restore</span>
              </button>
              <a
                href="/blog"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:border-indigo-500 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Globe className="w-4 h-4 text-indigo-500" />
                <span>Open Blog</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={handleStartNewPost}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Write New Post</span>
              </button>
            </div>
          </div>

          {/* Import .txt / HTML Checker & Backup Restore Drawer */}
          {showTransferPanel && (
            <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-3">
                <div className="flex items-center gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setTransferTab('txt')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                      transferTab === 'txt'
                        ? 'bg-white dark:bg-neutral-950 text-indigo-600 dark:text-indigo-400 shadow-xs'
                        : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                    }`}
                  >
                    Import &amp; Check .txt / HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferTab('restore')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                      transferTab === 'restore'
                        ? 'bg-white dark:bg-neutral-950 text-indigo-600 dark:text-indigo-400 shadow-xs'
                        : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                    }`}
                  >
                    Restore Backup / Starter Posts
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                    If slug exists:
                  </label>
                  <select
                    value={restoreMode}
                    onChange={(e) => setRestoreMode(e.target.value === 'overwrite' ? 'overwrite' : 'skip')}
                    className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200"
                  >
                    <option value="skip">Skip Existing</option>
                    <option value="overwrite">Overwrite Existing</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowTransferPanel(false)}
                    title="Close panel"
                    className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {transferTab === 'txt' ? (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-neutral-600 dark:text-neutral-400">
                      Upload one or more <span className="font-mono">.txt</span> / <span className="font-mono">.html</span> files formatted with{' '}
                      <span className="font-mono text-neutral-800 dark:text-neutral-200">&lt;h1&gt;Title&lt;/h1&gt;</span> and{' '}
                      <span className="font-mono text-neutral-800 dark:text-neutral-200">&lt;p&gt;&lt;b&gt;Meta Description:&lt;/b&gt; ...&lt;/p&gt;</span>, or paste HTML below to check &amp; import.
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={txtBatchInputRef}
                        type="file"
                        accept=".txt,.html,.htm,text/plain,text/html"
                        multiple
                        onChange={handleTxtFilesSelected}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => txtBatchInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Select .txt / .html Files</span>
                      </button>
                    </div>
                  </div>

                  {/* Paste Raw HTML/.txt Box */}
                  <div className="space-y-2">
                    <textarea
                      rows={5}
                      value={rawPasteTxt}
                      onChange={(e) => setRawPasteTxt(e.target.value)}
                      placeholder={'<h1>Your Blog Post Title</h1>\n<p><b>Meta Description:</b> Your 110-160 character SEO summary...</p>\n<p>Article paragraphs...</p>'}
                      className="w-full px-3.5 py-2.5 text-xs font-mono bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-neutral-500">Import as:</span>
                        <select
                          value={importTargetStatus}
                          onChange={(e) => setImportTargetStatus(e.target.value as BlogPostStatus)}
                          className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700"
                        >
                          <option value="published">Published (Live on /blog)</option>
                          <option value="draft">Draft</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddPastedTxtToQueue}
                        disabled={!rawPasteTxt.trim()}
                        className="px-3.5 py-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-xs font-bold cursor-pointer disabled:opacity-40"
                      >
                        Check &amp; Add Pasted Post to Queue
                      </button>
                    </div>
                  </div>

                  {/* Checked Import Queue */}
                  {queuedTxtFiles.length > 0 && (
                    <div className="space-y-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-neutral-900 dark:text-white">
                          Ready to Import ({queuedTxtFiles.length} checked post{queuedTxtFiles.length === 1 ? '' : 's'})
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setQueuedTxtFiles([])}
                            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer"
                          >
                            Clear Queue
                          </button>
                          <button
                            type="button"
                            disabled={isTransferring}
                            onClick={handleConfirmTxtBatchImport}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isTransferring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                            <span>Import {queuedTxtFiles.length} Post{queuedTxtFiles.length === 1 ? '' : 's'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                        {queuedTxtFiles.map((item, index) => (
                          <div
                            key={`${item.filename}_${index}`}
                            className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 space-y-2"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-extrabold text-neutral-900 dark:text-white">
                                  {item.parsed.title}
                                </div>
                                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
                                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                                    /blog/{item.slug}
                                  </span>
                                  <span>·</span>
                                  <span>{item.parsed.wordCount} words</span>
                                  <span>·</span>
                                  <span>SEO {item.parsed.seoScore}/100</span>
                                  <span>·</span>
                                  <span className="font-mono">{item.filename}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <select
                                  value={item.category}
                                  onChange={(e) => {
                                    const nextCat = e.target.value;
                                    setQueuedTxtFiles((prev) =>
                                      prev.map((q, i) => (i === index ? { ...q, category: nextCat } : q))
                                    );
                                  }}
                                  className="px-2 py-1 text-[11px] font-bold rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700"
                                >
                                  {BLOG_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQueuedTxtFiles((prev) => prev.filter((_, i) => i !== index))
                                  }
                                  className="p-1 text-neutral-400 hover:text-rose-500 cursor-pointer"
                                  title="Remove from queue"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="text-[11px] text-neutral-600 dark:text-neutral-300">
                              <strong>Meta Description:</strong> {item.parsed.seoDescription || '(none)'}
                            </div>
                            {item.parsed.warnings.length > 0 && (
                              <div className="space-y-1 text-[11px] text-amber-700 dark:text-amber-400">
                                {item.parsed.warnings.map((w, wi) => (
                                  <div key={wi} className="flex items-center gap-1.5">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{w}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 space-y-3">
                    <div className="text-xs font-extrabold text-neutral-900 dark:text-white">
                      Restore from Exported JSON Backup
                    </div>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      Upload a <span className="font-mono">grouplinks-blog-backup-*.json</span> file exported from this panel to restore articles, custom URLs, and SEO metadata.
                    </p>
                    <input
                      ref={jsonBackupInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleJsonBackupFileSelected}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => jsonBackupInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{backupFileName || 'Choose Backup .json File'}</span>
                      </button>
                      {backupPreviewPosts.length > 0 && (
                        <button
                          type="button"
                          disabled={isTransferring}
                          onClick={handleConfirmJsonRestore}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isTransferring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                          <span>Restore {backupPreviewPosts.length} Post{backupPreviewPosts.length === 1 ? '' : 's'}</span>
                        </button>
                      )}
                    </div>
                    {backupPreviewPosts.length > 0 && (
                      <div className="text-[11px] text-neutral-600 dark:text-neutral-300 space-y-1 pt-1">
                        {backupPreviewPosts.slice(0, 5).map((bp, i) => (
                          <div key={i} className="truncate">
                            · {bp.title} ({bp.status || 'draft'})
                          </div>
                        ))}
                        {backupPreviewPosts.length > 5 && (
                          <div className="text-neutral-400">
                            + {backupPreviewPosts.length - 5} more posts
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {!isAdultPortal && (
                    <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 space-y-3">
                      <div className="text-xs font-extrabold text-neutral-900 dark:text-white">
                        Restore Starter / Curated Posts
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        Restore built-in curated articles (including <strong>Ultimate Free Fire WhatsApp Group Links for Tournaments &amp; Diamonds</strong>) into your grouplinks.app blog database.
                      </p>
                      <button
                        type="button"
                        disabled={isTransferring}
                        onClick={handleRestoreStarterPosts}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isTransferring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                        <span>Restore Starter Blog Posts</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Aggregate Stats Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Total Articles</div>
              <div className="text-2xl font-extrabold text-neutral-900 dark:text-white mt-1 tabular-nums">
                {stats.total.toLocaleString()}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Published Live</div>
              <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                {stats.published.toLocaleString()}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Drafts</div>
              <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                {stats.drafts.toLocaleString()}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Total Words Written</div>
              <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
                {stats.totalWords.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-neutral-900 p-3 rounded-2xl border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl w-fit">
              {(['all', 'published', 'draft', 'archived'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer capitalize whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white dark:bg-neutral-950 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-1 sm:max-w-sm">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, /blog/url, keyword..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>
              <button
                type="button"
                onClick={fetchPosts}
                title="Refresh Blog List"
                className="p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:text-indigo-500 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Articles Table */}
          <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
            {isLoading && posts.length === 0 ? (
              <div className="py-14 text-center text-neutral-400 text-xs flex flex-col items-center gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                <span>Loading articles...</span>
              </div>
            ) : listError ? (
              <div className="py-12 text-center space-y-2 text-xs text-rose-500">
                <p className="font-semibold">{listError}</p>
                <button
                  type="button"
                  onClick={fetchPosts}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : posts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <FileText className="w-10 h-10 text-neutral-400 mx-auto" />
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  No blog posts yet
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
                  Start writing SEO-friendly guides and announcements under {blogHost}/blog/.
                </p>
                <button
                  type="button"
                  onClick={handleStartNewPost}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Write Your First Post</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-neutral-100/70 dark:bg-neutral-800/70 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 font-bold text-[11px]">
                      <th className="py-3 px-4">Article & Custom URL</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4 text-right">Words Written</th>
                      <th className="py-3 px-4 text-right">SEO Score</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {posts.map((post) => {
                      const scoreColor =
                        post.seoScore >= 80
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : post.seoScore >= 60
                          ? 'text-sky-600 dark:text-sky-400'
                          : post.seoScore >= 35
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400';

                      return (
                        <tr
                          key={post.id}
                          className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 transition-colors"
                        >
                          <td className="py-3.5 px-4 max-w-md">
                            <div className="flex items-start gap-3">
                              <div className="w-14 h-10 rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 shrink-0 flex items-center justify-center">
                                {post.coverImage ? (
                                  <img
                                    src={post.coverImage}
                                    alt={post.coverImageAlt || post.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <FileText className="w-4 h-4 text-neutral-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditPost(post)}
                                  className="font-bold text-neutral-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 text-left line-clamp-1 cursor-pointer"
                                >
                                  {post.title}
                                </button>
                                <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 truncate mt-0.5">
                                  {blogHost}/blog/{post.slug}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-neutral-600 dark:text-neutral-300 font-medium whitespace-nowrap">
                            {post.category}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-neutral-800 dark:text-neutral-200 tabular-nums whitespace-nowrap">
                            {post.wordCount.toLocaleString()} words
                          </td>
                          <td className={`py-3.5 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${scoreColor}`}>
                            {post.seoScore}/100
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {post.status === 'published' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Published</span>
                              </span>
                            ) : post.status === 'draft' ? (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-bold">
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Draft</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-neutral-500 font-semibold">
                                <span>Archived</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {confirmDeleteId === post.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeletePost(post.id)}
                                  disabled={deletingId === post.id}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-50"
                                >
                                  {deletingId === post.id ? 'Deleting...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditPost(post)}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                {post.status === 'published' ? (
                                  <>
                                    <a
                                      href={`/blog/${post.slug}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="View Live Article"
                                      className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:text-emerald-600"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStatusToggle(post, 'draft')}
                                      title="Move back to Draft"
                                      className="px-2 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:text-amber-600 font-semibold cursor-pointer"
                                    >
                                      Unpublish
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickStatusToggle(post, 'published')}
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                                  >
                                    Publish
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleExportSingleTxt(post)}
                                  title="Export as HTML .txt file"
                                  className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:text-indigo-600 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(post.id)}
                                  title="Delete Post"
                                  className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Editor View */
        <div className="max-w-7xl mx-auto space-y-5">
          {/* Top Sticky Action & Live Word/SEO Bar */}
          <div className="sticky top-0 z-20 p-3.5 rounded-2xl bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border border-neutral-200 dark:border-neutral-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setView('list')}
                className="px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Posts</span>
              </button>

              <div className="flex items-center gap-3 text-xs text-neutral-600 dark:text-neutral-300 font-semibold tabular-nums">
                <span className="text-neutral-900 dark:text-white font-extrabold">
                  {liveSeo.wordCount.toLocaleString()} words written
                </span>
                <span aria-hidden="true">·</span>
                <span>{liveSeo.charCount.toLocaleString()} chars</span>
                <span aria-hidden="true">·</span>
                <span>{liveSeo.readingTimeMinutes} min read</span>
                <span aria-hidden="true">·</span>
                <span className={`font-extrabold ${seoTextColor}`}>
                  SEO Score: {liveSeo.score}/100 ({liveSeo.grade})
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {editingId && status === 'published' && (
                <a
                  href={`/blog/${previewSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>View Live</span>
                </a>
              )}

              <button
                type="button"
                onClick={() =>
                  handleExportSingleTxt({
                    title: title || 'Untitled Blog Post',
                    slug: previewSlug,
                    seoDescription,
                    excerpt,
                    content,
                  })
                }
                title="Download this article as HTML .txt"
                className="px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .txt</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSavePost('draft')}
                className="px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save Draft</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSavePost('published')}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{status === 'published' && editingId ? 'Update Published Post' : 'Publish to /blog'}</span>
              </button>
            </div>
          </div>

          {/* 2-Column Workspace */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left 8 Columns: Title, Custom URL, Paragraph Excerpt, Cover Image & Rich Content Writer */}
            <div className="xl:col-span-8 space-y-5">
              {/* Headline, Custom URL Slug & Intro Paragraph */}
              <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      Article Title (H1)
                    </label>
                    <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                      {title.length} chars (ideal 35-65)
                    </span>
                  </div>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="e.g., How to Find & Join Verified Tech WhatsApp Groups Safely in 2026"
                    className="w-full px-3.5 py-2.5 text-base font-bold bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                {/* Custom URL Editor */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      Custom URL under {blogHost}/blog/
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const nextAuto = !isSlugAutoSync;
                        setIsSlugAutoSync(nextAuto);
                        if (nextAuto) {
                          setSlug(normalizeBlogSlug(title));
                        }
                      }}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isSlugAutoSync ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                      <span>{isSlugAutoSync ? 'Auto-syncing from Title (Click to lock custom URL)' : 'Custom URL Locked (Click to auto-sync)'}</span>
                    </button>
                  </div>
                  <div className="flex items-stretch rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 focus-within:ring-2 focus-within:ring-indigo-500/40">
                    <span className="px-3 py-2.5 text-xs font-mono text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800/90 border-r border-neutral-200 dark:border-neutral-700 flex items-center select-none shrink-0">
                      {blogOrigin}/blog/
                    </span>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => {
                        setIsSlugAutoSync(false);
                        setSlug(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9-]+/g, '-')
                            .replace(/^-+/, '')
                        );
                      }}
                      onBlur={() => setSlug((prev) => normalizeBlogSlug(prev))}
                      placeholder="custom-article-url"
                      className="flex-1 px-3 py-2.5 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-transparent focus:outline-none min-w-0"
                    />
                  </div>
                </div>

                {/* Editable Intro Paragraph / Excerpt */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      Intro Paragraph / Summary Excerpt
                    </label>
                    <button
                      type="button"
                      onClick={() => setExcerpt(extractFirstParagraphText(content).slice(0, 180))}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Pull from first paragraph
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={excerpt}
                    onChange={(e) => setExcerpt(e.target.value)}
                    placeholder="Write a concise opening paragraph summary shown on /blog listing cards and social previews..."
                    className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                {/* Featured Cover Image */}
                <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      Featured Cover Image (Optional)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        ref={coverFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleCoverFileSelect}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isUploadingCover}
                        onClick={() => coverFileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isUploadingCover ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>{isUploadingCover ? 'Uploading...' : 'Upload Cover Image'}</span>
                      </button>
                      {coverImage && (
                        <button
                          type="button"
                          onClick={() => setCoverImage('')}
                          className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs text-rose-600 dark:text-rose-400 font-semibold cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={coverImage}
                      onChange={(e) => setCoverImage(e.target.value)}
                      placeholder="https://cdn.grouplinks.app/blog/images/..."
                      className="px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                    <input
                      type="text"
                      value={coverImageAlt}
                      onChange={(e) => setCoverImageAlt(e.target.value)}
                      placeholder="Cover image alt text (improves SEO score)"
                      className="px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>

                  {coverImage && (
                    <div className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 max-h-52 bg-neutral-100 dark:bg-neutral-800">
                      <img
                        src={coverImage}
                        alt={coverImageAlt || title || 'Cover preview'}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-52 object-cover"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Main Rich Content & Paragraph + Image Editor */}
              <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                {/* Editor Mode Switcher + Formatting Toolbar */}
                <div className="p-3 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-800/40 flex flex-wrap items-center justify-between gap-2">
                  {/* Formatting Controls (Active in Visual Mode) */}
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('formatBlock', 'P')}
                      disabled={editorMode !== 'visual'}
                      title="Paragraph"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Pilcrow className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('formatBlock', 'H2')}
                      disabled={editorMode !== 'visual'}
                      title="Heading 2"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Heading2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('formatBlock', 'H3')}
                      disabled={editorMode !== 'visual'}
                      title="Heading 3"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Heading3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('bold')}
                      disabled={editorMode !== 'visual'}
                      title="Bold"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Bold className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('italic')}
                      disabled={editorMode !== 'visual'}
                      title="Italic"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Italic className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('insertUnorderedList')}
                      disabled={editorMode !== 'visual'}
                      title="Bullet List"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <List className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('insertOrderedList')}
                      disabled={editorMode !== 'visual'}
                      title="Numbered List"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <ListOrdered className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyFormatCommand('formatBlock', 'BLOCKQUOTE')}
                      disabled={editorMode !== 'visual'}
                      title="Quote"
                      className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                    >
                      <Quote className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={saveSelectionRange}
                      onClick={() => setShowInsertLinkModal(true)}
                      disabled={editorMode === 'preview'}
                      title="Insert Link"
                      className="px-2 py-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Link</span>
                    </button>
                    <button
                      type="button"
                      onMouseDown={saveSelectionRange}
                      onClick={() => {
                        setInsertTargetBlockId(null);
                        setShowInsertImageModal(true);
                      }}
                      disabled={editorMode === 'preview'}
                      title="Insert Image into Content"
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Insert Image</span>
                    </button>
                  </div>

                  {/* Editor Mode Switcher */}
                  <div className="flex items-center gap-1 p-1 bg-neutral-200/70 dark:bg-neutral-800 rounded-xl">
                    {(
                      [
                        { id: 'visual', label: 'Visual Write', icon: Edit3 },
                        { id: 'blocks', label: 'Paragraphs', icon: Pilcrow },
                        { id: 'html', label: 'HTML', icon: Code },
                        { id: 'preview', label: 'Preview', icon: Eye },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSwitchEditorMode(m.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                            editorMode === m.id
                              ? 'bg-white dark:bg-neutral-950 text-indigo-600 dark:text-indigo-400 shadow-xs'
                              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Inline Link Dialog */}
                {showInsertLinkModal && (
                  <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-200 dark:border-indigo-800 space-y-2.5">
                    <div className="text-xs font-bold text-neutral-900 dark:text-white">Insert Hyperlink</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="url"
                        value={linkUrlInput}
                        onChange={(e) => setLinkUrlInput(e.target.value)}
                        placeholder="https://grouplinks.app/whatsapp-groups"
                        className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                      />
                      <input
                        type="text"
                        value={linkLabelInput}
                        onChange={(e) => setLinkLabelInput(e.target.value)}
                        placeholder="Link anchor text (e.g., Browse WhatsApp Groups)"
                        className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                      />
                    </div>
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => setShowInsertLinkModal(false)}
                        className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmInsertLink}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Insert Link
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Image Insert Dialog */}
                {showInsertImageModal && (
                  <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-200 dark:border-indigo-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-900 dark:text-white">
                        Insert Image into Article
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          ref={inlineFileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleInlineFileSelect}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={isUploadingInlineImage}
                          onClick={() => inlineFileInputRef.current?.click()}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isUploadingInlineImage ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{isUploadingInlineImage ? 'Uploading to CDN...' : 'Upload Image File'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={inlineImageUrl}
                        onChange={(e) => setInlineImageUrl(e.target.value)}
                        placeholder="Image URL (or upload above)"
                        className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                      />
                      <input
                        type="text"
                        value={inlineImageAlt}
                        onChange={(e) => setInlineImageAlt(e.target.value)}
                        placeholder="Image Alt Text (SEO description)"
                        className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                      />
                      <input
                        type="text"
                        value={inlineImageCaption}
                        onChange={(e) => setInlineImageCaption(e.target.value)}
                        placeholder="Optional caption below image"
                        className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowInsertImageModal(false);
                          setInsertTargetBlockId(null);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmInsertImage}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Insert Image into Post
                      </button>
                    </div>
                  </div>
                )}

                {/* Editor Body Area */}
                <div className="p-5">
                  {editorMode === 'visual' && (
                    <div className="space-y-2">
                      <div
                        ref={visualEditorRef}
                        contentEditable
                        suppressContentEditableWarning
                        onInput={(e) => setContent(e.currentTarget.innerHTML)}
                        onBlur={(e) => {
                          saveSelectionRange();
                          setContent(e.currentTarget.innerHTML);
                        }}
                        onKeyUp={saveSelectionRange}
                        onMouseUp={saveSelectionRange}
                        className="min-h-[420px] max-h-[680px] overflow-y-auto p-5 rounded-xl bg-neutral-50/60 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 text-sm leading-relaxed text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:mt-6 [&_h2]:mb-2.5 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:mt-5 [&_h3]:mb-2 [&_p]:mb-3.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-3.5 [&_blockquote]:border [&_blockquote]:border-neutral-300 dark:[&_blockquote]:border-neutral-700 [&_blockquote]:bg-neutral-100/70 dark:[&_blockquote]:bg-neutral-900 [&_blockquote]:rounded-xl [&_blockquote]:px-4 [&_blockquote]:py-3 [&_blockquote]:italic [&_blockquote]:my-4 [&_a]:text-indigo-600 dark:[&_a]:text-indigo-400 [&_a]:underline [&_figure]:my-5 [&_img]:rounded-xl [&_img]:max-h-96 [&_img]:w-auto [&_img]:border [&_img]:border-neutral-200 dark:[&_img]:border-neutral-800 [&_figcaption]:text-xs [&_figcaption]:text-neutral-500 [&_figcaption]:mt-2"
                      />
                      <div className="flex items-center justify-between text-[11px] text-neutral-500 pt-1">
                        <span>Tip: Use Insert Image to embed visuals, or switch to Paragraphs mode to edit each paragraph block individually.</span>
                        <span className="font-mono font-bold tabular-nums">
                          {liveSeo.wordCount.toLocaleString()} words · {liveSeo.paragraphCount} paragraphs
                        </span>
                      </div>
                    </div>
                  )}

                  {editorMode === 'blocks' && (
                    <div className="space-y-3">
                      {blocks.map((block, idx) => (
                        <div
                          key={block.id}
                          className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono text-neutral-400 tabular-nums">
                                #{idx + 1}
                              </span>
                              <select
                                value={block.type}
                                onChange={(e) =>
                                  updateBlock(block.id, { type: e.target.value as ContentBlock['type'] })
                                }
                                className="px-2 py-1 text-xs font-bold rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200"
                              >
                                <option value="p">Paragraph</option>
                                <option value="h2">Heading 2 (H2)</option>
                                <option value="h3">Heading 3 (H3)</option>
                                <option value="blockquote">Quote</option>
                                <option value="ul">Bullet List</option>
                                <option value="ol">Numbered List</option>
                                <option value="image">Image Block</option>
                                {block.type === 'raw' && <option value="raw">Custom HTML</option>}
                              </select>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => moveBlock(block.id, -1)}
                                disabled={idx === 0}
                                title="Move Up"
                                className="p-1 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveBlock(block.id, 1)}
                                disabled={idx === blocks.length - 1}
                                title="Move Down"
                                className="p-1 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => addBlockAfter(block.id, 'p')}
                                title="Add Paragraph Below"
                                className="px-2 py-1 rounded-lg text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
                              >
                                + Paragraph
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setInsertTargetBlockId(block.id);
                                  setShowInsertImageModal(true);
                                }}
                                title="Add Image Below"
                                className="px-2 py-1 rounded-lg text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 cursor-pointer"
                              >
                                + Image
                              </button>
                              <button
                                type="button"
                                onClick={() => removeBlock(block.id)}
                                title="Remove Block"
                                className="p-1 rounded-lg text-neutral-400 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {block.type === 'image' ? (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={block.imageUrl || ''}
                                onChange={(e) => updateBlock(block.id, { imageUrl: e.target.value })}
                                placeholder="Image URL"
                                className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl"
                              />
                              <input
                                type="text"
                                value={block.imageAlt || ''}
                                onChange={(e) => updateBlock(block.id, { imageAlt: e.target.value })}
                                placeholder="Alt text"
                                className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl"
                              />
                              <input
                                type="text"
                                value={block.caption || ''}
                                onChange={(e) => updateBlock(block.id, { caption: e.target.value })}
                                placeholder="Caption (optional)"
                                className="px-3 py-2 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl"
                              />
                            </div>
                          ) : block.type === 'raw' ? (
                            <textarea
                              rows={3}
                              value={block.html || ''}
                              onChange={(e) => updateBlock(block.id, { html: e.target.value })}
                              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl"
                            />
                          ) : (
                            <textarea
                              rows={block.type === 'h2' || block.type === 'h3' ? 1 : 3}
                              value={block.text}
                              onChange={(e) => updateBlock(block.id, { text: e.target.value })}
                              placeholder={
                                block.type === 'ul' || block.type === 'ol'
                                  ? 'One list item per line...'
                                  : 'Write paragraph content...'
                              }
                              className={`w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                                block.type === 'h2'
                                  ? 'text-base font-extrabold'
                                  : block.type === 'h3'
                                  ? 'text-sm font-bold'
                                  : 'text-xs leading-relaxed'
                              }`}
                            />
                          )}
                        </div>
                      ))}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => addBlockAfter(null, 'p')}
                          className="px-3 py-2 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:border-indigo-500 cursor-pointer"
                        >
                          + Add Paragraph Block
                        </button>
                        <button
                          type="button"
                          onClick={() => addBlockAfter(null, 'h2')}
                          className="px-3 py-2 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:border-indigo-500 cursor-pointer"
                        >
                          + Add Heading (H2)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInsertTargetBlockId(null);
                            setShowInsertImageModal(true);
                          }}
                          className="px-3 py-2 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-700 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                        >
                          + Add Image Block
                        </button>
                      </div>
                    </div>
                  )}

                  {editorMode === 'html' && (
                    <textarea
                      rows={18}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder="<h2>Section Heading</h2><p>Your paragraph...</p>"
                      className="w-full p-4 text-xs font-mono leading-relaxed bg-neutral-950 text-emerald-300 border border-neutral-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  )}

                  {editorMode === 'preview' && (
                    <article className="max-w-2xl mx-auto py-4 space-y-5 text-neutral-900 dark:text-neutral-100">
                      <div className="text-xs text-neutral-500">
                        <span>{category}</span>
                        <span className="mx-1.5">·</span>
                        <span>{liveSeo.wordCount.toLocaleString()} words</span>
                        <span className="mx-1.5">·</span>
                        <span>{liveSeo.readingTimeMinutes} min read</span>
                      </div>
                      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                        {title || 'Untitled Article'}
                      </h1>
                      {excerpt && (
                        <p className="text-base text-neutral-600 dark:text-neutral-300 leading-relaxed">
                          {excerpt}
                        </p>
                      )}
                      {coverImage && (
                        <img
                          src={coverImage}
                          alt={coverImageAlt || title}
                          referrerPolicy="no-referrer"
                          className="w-full rounded-2xl border border-neutral-200 dark:border-neutral-800 object-cover max-h-96"
                        />
                      )}
                      <div
                        className="text-sm sm:text-base leading-relaxed space-y-4 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:pt-4 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:pt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border [&_blockquote]:border-neutral-200 dark:[&_blockquote]:border-neutral-800 [&_blockquote]:rounded-xl [&_blockquote]:p-4 [&_blockquote]:italic [&_a]:text-indigo-600 dark:[&_a]:text-indigo-400 [&_a]:underline [&_img]:rounded-xl [&_img]:my-4 [&_figcaption]:text-xs [&_figcaption]:text-neutral-500"
                        dangerouslySetInnerHTML={{ __html: sanitizeBlogHtml(content) }}
                      />
                    </article>
                  )}
                </div>
              </div>
            </div>

            {/* Right 4 Columns: Live SEO Score, Word Telemetry, SERP Preview & Post Settings */}
            <div className="xl:col-span-4 space-y-5">
              {/* Live SEO Score & Word Counter Panel */}
              <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      Real-Time SEO Score
                    </div>
                    <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
                      <span className={`text-3xl font-black ${seoTextColor}`}>{liveSeo.score}</span>
                      <span className="text-xs font-bold text-neutral-400">/ 100 · {liveSeo.grade}</span>
                    </div>
                  </div>
                  <Sparkles className={`w-6 h-6 ${seoTextColor}`} />
                </div>

                {/* Progress Bar */}
                <div className="w-full h-2.5 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${seoBarColor}`}
                    style={{ width: `${Math.max(4, liveSeo.score)}%` }}
                  />
                </div>

                {/* Word & Structure Telemetry Grid */}
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-neutral-100 dark:border-neutral-800 text-center tabular-nums">
                  <div className="p-2 rounded-xl bg-neutral-50 dark:bg-neutral-800/60">
                    <div className="text-base font-extrabold text-neutral-900 dark:text-white">
                      {liveSeo.wordCount.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-neutral-500 font-semibold">Words</div>
                  </div>
                  <div className="p-2 rounded-xl bg-neutral-50 dark:bg-neutral-800/60">
                    <div className="text-base font-extrabold text-neutral-900 dark:text-white">
                      {liveSeo.paragraphCount}
                    </div>
                    <div className="text-[10px] text-neutral-500 font-semibold">Paragraphs</div>
                  </div>
                  <div className="p-2 rounded-xl bg-neutral-50 dark:bg-neutral-800/60">
                    <div className="text-base font-extrabold text-neutral-900 dark:text-white">
                      {liveSeo.imageCount}
                    </div>
                    <div className="text-[10px] text-neutral-500 font-semibold">Images</div>
                  </div>
                </div>

                {/* Focus Keyword */}
                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    Focus Keyword
                  </label>
                  <input
                    type="text"
                    value={focusKeyword}
                    onChange={(e) => setFocusKeyword(e.target.value)}
                    placeholder="e.g., whatsapp group links"
                    className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                {/* Actionable SEO Checks */}
                <div className="space-y-2 pt-1 max-h-80 overflow-y-auto pr-1">
                  {liveSeo.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className="p-2.5 rounded-xl border border-neutral-100 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-950/50 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {chk.status === 'pass' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          ) : chk.status === 'warn' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          )}
                          <span className="truncate text-neutral-800 dark:text-neutral-200">{chk.label}</span>
                        </div>
                        <span className="font-mono text-[11px] text-neutral-500 tabular-nums shrink-0">
                          {chk.points}/{chk.maxPoints}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                        {chk.tip}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Google Search Preview & Metadata Overrides */}
              <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-4">
                <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                  Google Search Snippet Preview
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono truncate">
                    {blogOrigin}/blog/{previewSlug}
                  </div>
                  <div className="text-sm font-bold text-indigo-700 dark:text-indigo-400 line-clamp-1">
                    {effectiveSerpTitle}
                  </div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                    {effectiveSerpDesc}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      SEO Meta Title
                    </label>
                    <span className="text-[10px] font-mono text-neutral-400 tabular-nums">
                      {(seoTitle || title).length}/60
                    </span>
                  </div>
                  <input
                    type="text"
                    value={seoTitle}
                    onChange={(e) => setSeoTitle(e.target.value)}
                    placeholder="Defaults to article title if left blank"
                    className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      SEO Meta Description
                    </label>
                    <span className="text-[10px] font-mono text-neutral-400 tabular-nums">
                      {(seoDescription || excerpt).length}/160
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={seoDescription}
                    onChange={(e) => setSeoDescription(e.target.value)}
                    placeholder="Defaults to intro paragraph excerpt if left blank"
                    className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                  />
                </div>

                {/* Category, Tags, Author, Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      Category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                    >
                      {BLOG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      Status
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as BlogPostStatus)}
                      className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published (Live on /blog)</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    Tags (comma separated)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="whatsapp, safety, tech groups, 2026"
                    className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    Author Name
                  </label>
                  <input
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Group Links Editorial"
                    className="w-full px-3 py-2 text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
