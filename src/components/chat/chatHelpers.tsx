import React from 'react';
import type { ChatMessageItem } from '../../types';

export function Pin2026Icon({ active = false, size = 15 }: { active?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M9 4.5C9 3.67 9.67 3 10.5 3H13.5C14.33 3 15 3.67 15 4.5V9.2L17.6 12.1C18.1 12.66 17.7 13.55 16.95 13.55H12.9V20.2C12.9 20.64 12.5 21 12 21C11.5 21 11.1 20.64 11.1 20.2V13.55H7.05C6.3 13.55 5.9 12.66 6.4 12.1L9 9.2V4.5Z"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Unpin2026Icon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M9 4.5C9 3.67 9.67 3 10.5 3H13.5C14.33 3 15 3.67 15 4.5V9.2L17.6 12.1C18.1 12.66 17.7 13.55 16.95 13.55H12.9V20.2H11.1V13.55H7.05"
        stroke="currentColor"
        strokeWidth="1.75"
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
  { id: 'lm-wp-orbit', label: 'مدار عميق', labelEn: 'Deep Orbit', swatch: '#101014', accent: '#A6A7B2' },
  { id: 'lm-wp-lunar', label: 'سكون القمر', labelEn: 'Lunar Calm', swatch: '#14141A', accent: '#8E8E93' },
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
