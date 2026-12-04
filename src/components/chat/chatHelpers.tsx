import React from 'react';
import type { ChatMessageItem } from '../../types';

export function Pin2026Icon({ active = false, size = 15 }: { active?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle
        cx="12"
        cy="10"
        r="7.5"
        stroke="currentColor"
        strokeOpacity={active ? '0.6' : '0.28'}
        strokeWidth="1.25"
        strokeDasharray="2.5 2.5"
      />
      <path
        d="M9.4 4.8C9.4 3.9 10.1 3.2 11 3.2H13C13.9 3.2 14.6 3.9 14.6 4.8V8.8L17.1 11.4C17.55 11.9 17.2 12.75 16.5 12.75H12.75V20.5C12.75 20.9 12.4 21.2 12 21.2C11.6 21.2 11.25 20.9 11.25 20.5V12.75H7.5C6.8 12.75 6.45 11.9 6.9 11.4L9.4 8.8V4.8Z"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Unpin2026Icon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="10" r="7.5" stroke="currentColor" strokeOpacity="0.24" strokeWidth="1.2" strokeDasharray="2.5 2.5" />
      <path
        d="M9.4 4.8C9.4 3.9 10.1 3.2 11 3.2H13C13.9 3.2 14.6 3.9 14.6 4.8V8.8L17.1 11.4C17.55 11.9 17.2 12.75 16.5 12.75H12.75V20.5H11.25V12.75H7.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M4 4L20 20" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    </svg>
  );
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
