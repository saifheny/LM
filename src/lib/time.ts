import { useEffect, useState } from 'react';
import type { Lang } from '../types';

/**
 * Parses ISO-8601 UTC strings (with 'Z' or timezone) AND SQLite `datetime('now')` UTC strings
 * ('YYYY-MM-DD HH:MM:SS') accurately into Date instances.
 */
export function parseLmTimestamp(raw?: string | null): Date | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  let normalized = s;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s)) {
    normalized = `${s.replace(' ', 'T')}Z`;
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(normalized)) {
    return null;
  }
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatRelativeTime(raw?: string | null, lang: Lang = 'ar'): string {
  const d = parseLmTimestamp(raw);
  if (!d) return raw ? String(raw) : '';

  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 45) return lang === 'en' ? 'Just now' : 'الآن';

  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    if (lang === 'en') return `${mins}m ago`;
    if (mins === 1) return 'منذ دقيقة';
    if (mins === 2) return 'منذ دقيقتين';
    if (mins <= 10) return `منذ ${mins} دقائق`;
    return `منذ ${mins} د`;
  }

  const hrs = Math.floor(diffSec / 3600);
  if (hrs < 24) {
    if (lang === 'en') return `${hrs}h ago`;
    if (hrs === 1) return 'منذ ساعة';
    if (hrs === 2) return 'منذ ساعتين';
    if (hrs <= 10) return `منذ ${hrs} ساعات`;
    return `منذ ${hrs} س`;
  }

  const days = Math.floor(diffSec / 86400);
  if (days < 7) {
    if (lang === 'en') return days === 1 ? 'Yesterday' : `${days}d ago`;
    if (days === 1) return 'أمس';
    if (days === 2) return 'منذ يومين';
    return `منذ ${days} أيام`;
  }

  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'ar-EG', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatClockTime(raw?: string | null, lang: Lang = 'ar'): string {
  const d = parseLmTimestamp(raw);
  if (!d) return raw ? String(raw) : '';
  return d.toLocaleTimeString(lang === 'en' ? 'en-US' : 'ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatChatListTime(raw?: string | null, lang: Lang = 'ar'): string {
  const d = parseLmTimestamp(raw);
  if (!d) return raw ? String(raw) : '';
  const now = new Date();
  if (isSameLocalDay(d, now)) {
    return formatClockTime(raw, lang);
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameLocalDay(d, yesterday)) {
    return lang === 'en' ? 'Yesterday' : 'أمس';
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'ar-EG', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatChatDateDivider(raw?: string | null, lang: Lang = 'ar'): string {
  const d = parseLmTimestamp(raw);
  if (!d) {
    const s = String(raw || '').trim();
    if (!s || /^\d{1,2}:\d{2}/.test(s) || s === 'الآن' || s.includes('منذ')) {
      return lang === 'en' ? 'Today' : 'اليوم';
    }
    return s.split(' ')[0] || (lang === 'en' ? 'Today' : 'اليوم');
  }
  const now = new Date();
  if (isSameLocalDay(d, now)) return lang === 'en' ? 'Today' : 'اليوم';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameLocalDay(d, yesterday)) return lang === 'en' ? 'Yesterday' : 'أمس';
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'ar-EG', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Triggers periodic re-render so live relative timestamps advance automatically without page reload. */
export function useRelativeTimeTick(intervalMs = 30_000): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick(t => t + 1), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return tick;
}
