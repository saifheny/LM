import React from 'react';
import type { ChatMessageItem } from '../../types';
import { Pin2026ProIcon, Unpin2026ProIcon } from '../shared/Icons2026Pro';

export function Pin2026Icon({ active = false, size = 16 }: { active?: boolean; size?: number }) {
  return <Pin2026ProIcon active={active} size={size} />;
}

export function Unpin2026Icon({ size = 16 }: { size?: number }) {
  return <Unpin2026ProIcon size={size} />;
}

export const WORLD_LANGUAGES = [
  { code: 'ar', label: 'العربية' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'zh-CN', label: '中文' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ru', label: 'Русский' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'it', label: 'Italiano' },
  { code: 'ur', label: 'اردو' },
  { code: 'fa', label: 'فارسی' },
  { code: 'id', label: 'Indonesia' },
];

export const CHAT_WALLPAPERS = [
  { id: 'lm-wp-space', label: 'فضاء LM', labelEn: 'LM Cosmic Space', swatch: '#121212', accent: '#F1F1F2' },
] as const;

export type ChatRichEmbed =
  | { kind: 'pulse'; id: string; title: string; url: string; thumbUrl: string | null }
  | { kind: 'post'; id: string; title: string; url: string; thumbUrl: string | null }
  | { kind: 'link'; url: string; host: string; path: string };

export function extractChatRichEmbed(msg: ChatMessageItem): ChatRichEmbed | null {
  const text = (msg.content || '').trim();
  const pulseMatch = text.match(/(?:https?:\/\/[^\s]+)?\/pulse\/([a-zA-Z0-9_-]+)/);
  if (pulseMatch) {
    const cleanTitle = text
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/^شارك نبض:\s*/i, '')
      .replace(/^فيديو نبض:\s*/i, '')
      .trim();
    return {
      kind: 'pulse',
      id: pulseMatch[1],
      title: cleanTitle || 'فيديو نبض على LM',
      url: pulseMatch[0],
      thumbUrl: msg.mediaUrl || null,
    };
  }

  const postMatch = text.match(/(?:https?:\/\/[^\s]+)?\/post\/([a-zA-Z0-9_-]+)/);
  if (postMatch) {
    const cleanTitle = text
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/^منشور:\s*/i, '')
      .trim();
    return {
      kind: 'post',
      id: postMatch[1],
      title: cleanTitle || 'منشور على مجتمع LM',
      url: postMatch[0],
      thumbUrl: msg.mediaUrl || null,
    };
  }

  const urlMatch = text.match(/\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (urlMatch) {
    const rawUrl = urlMatch[0].replace(/[.,!?;:)\]]+$/, '');
    try {
      const parsed = new URL(rawUrl);
      const pathStr = `${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
      return {
        kind: 'link',
        url: rawUrl,
        host: parsed.hostname.replace(/^www\./, ''),
        path: pathStr && pathStr !== '/' ? pathStr : parsed.hostname,
      };
    } catch {
      return null;
    }
  }
  return null;
}

export function isMostlyLatin(text: string): boolean {
  const letters = text.replace(/[^a-zA-Z\u0600-\u06FF]/g, '');
  if (letters.length < 6) return false;
  const latin = (letters.match(/[a-zA-Z]/g) || []).length;
  return latin / letters.length > 0.65;
}
