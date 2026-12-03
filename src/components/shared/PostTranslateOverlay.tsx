import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Languages, Sparkles } from 'lucide-react';
import type { Lang, SocialPost } from '../../types';
import { apiPost } from '../../lib/api';

const ARABIC_CHAR_RX = /[\u0600-\u06FF]/;
const LATIN_WORD_RX = /\b[A-Za-z]{2,}\b/;

export interface TranslatedPostBundle {
  displayName: string;
  repostedByDisplayName: string;
  content: string;
  musicTitle: string;
  pollQuestion: string;
  pollOptions: string[];
  quotedDisplayName: string;
  quotedContent: string;
  quotedMusicTitle: string;
  previewComments: string[];
}

export type PostTranslatePhase = 'idle' | 'spoiling' | 'revealing';

function stripNonTranslatableTokens(txt: string): string {
  return (txt || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@[A-Za-z0-9_]+/g, ' ')
    .replace(/\bLM(\s*Studio)?\b/gi, ' ')
    .trim();
}

/**
 * Determines whether a post contains text in another script/language relative to current UI `lang`.
 */
export function hasTranslatablePostContent(post: SocialPost, lang: Lang): boolean {
  const joined = [
    post.displayName,
    post.repostedBy?.displayName,
    post.content,
    post.musicTitle,
    post.poll?.question,
    ...(post.poll?.options?.map(o => o.text) || []),
    post.quotedPost?.displayName,
    post.quotedPost?.content,
    post.quotedPost?.musicTitle,
  ]
    .filter(Boolean)
    .join(' ');

  if (!joined.trim()) return false;
  if (lang === 'en') {
    return ARABIC_CHAR_RX.test(joined);
  }
  const cleanedLatin = stripNonTranslatableTokens(joined);
  return LATIN_WORD_RX.test(cleanedLatin);
}

/**
 * Containerless translate icon button placed next to post author avatar/header.
 */
export function PostTranslateIconButton({
  active,
  loading,
  lang,
  onClick,
}: {
  active: boolean;
  loading: boolean;
  lang: Lang;
  onClick: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      data-testid="post-translate-btn"
      aria-label={
        active
          ? lang === 'en'
            ? 'Show original post'
            : 'عرض النص الأصلي'
          : lang === 'en'
            ? 'Translate post'
            : 'ترجمة المنشور'
      }
      title={
        active
          ? lang === 'en'
            ? 'Show original'
            : 'عرض الأصل'
          : lang === 'en'
            ? 'Translate post'
            : 'ترجمة المنشور بالكامل'
      }
      className={`inline-flex items-center justify-center bg-transparent border-0 p-0.5 cursor-pointer transition-colors shrink-0 disabled:opacity-60 ${
        active ? 'text-[#25F4EE]' : 'text-[#8D92A0] hover:text-[#25F4EE]'
      }`}
    >
      <Languages className={`w-[15px] h-[15px] ${loading ? 'animate-pulse text-[#25F4EE]' : ''}`} strokeWidth={2} />
    </button>
  );
}

/**
 * Full-card Telegram-style frosted particle spoiler veil with colliding translate glyphs
 * that gradually dissolves to reveal the translated or original post.
 */
export function PostTranslateSpoilerVeil({ phase }: { phase: PostTranslatePhase }) {
  if (phase === 'idle') return null;
  const fadingOut = phase === 'revealing';

  return (
    <div
      data-testid="post-translate-spoiler-veil"
      className={`pointer-events-none absolute inset-0 z-30 rounded-2xl overflow-hidden transition-all duration-500 ease-out ${
        fadingOut ? 'opacity-0 backdrop-blur-0' : 'opacity-100 backdrop-blur-[5.5px]'
      }`}
      style={{
        background: fadingOut
          ? 'rgba(13, 15, 22, 0)'
          : 'radial-gradient(ellipse 90% 80% at 50% 50%, rgba(19, 23, 34, 0.72), rgba(11, 13, 20, 0.84))',
      }}
    >
      {/* Drifting Telegram-style bright dust particles */}
      <div className="lm-spoiler-particles-a absolute inset-0 opacity-85" />
      <div className="lm-spoiler-particles-b absolute inset-0 opacity-75" />

      {/* Colliding translate icons at center */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex items-center justify-center w-24 h-12">
          <span className="lm-translate-impact-ripple absolute w-7 h-7 rounded-full border border-[#25F4EE]/60" />
          <span className="lm-translate-collide-left absolute inline-flex items-center justify-center text-[#25F4EE] drop-shadow-[0_0_8px_rgba(37,244,238,0.45)]">
            <Languages className="w-5 h-5" strokeWidth={2.1} />
          </span>
          <span className="lm-translate-collide-right absolute inline-flex items-center justify-center text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.45)]">
            <Languages className="w-5 h-5" strokeWidth={2.1} />
          </span>
          <Sparkles className="absolute -top-2 right-5 w-3 h-3 text-[#C4B5FD]/80 animate-pulse" />
          <Sparkles className="absolute -bottom-1.5 left-5 w-2.5 h-2.5 text-[#7DD3FC]/80 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

/**
 * Shared stateful controller for full-post translation + Telegram spoiler reveal effect.
 */
export function usePostTranslation(post: SocialPost | null, lang: Lang) {
  const [phase, setPhase] = useState<PostTranslatePhase>('idle');
  const [translatedData, setTranslatedData] = useState<TranslatedPostBundle | null>(null);
  const [isTranslated, setIsTranslated] = useState(false);

  const cacheRef = useRef<Record<string, TranslatedPostBundle>>({});
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  useEffect(() => {
    clearTimers();
    cacheRef.current = {};
    setTranslatedData(null);
    setIsTranslated(false);
    setPhase('idle');
  }, [post?.id, post?.content, clearTimers]);

  useEffect(() => {
    clearTimers();
    setTranslatedData(null);
    setIsTranslated(false);
    setPhase('idle');
  }, [lang, clearTimers]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const toggleTranslate = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!post || phase !== 'idle') return;

      if (isTranslated) {
        setPhase('spoiling');
        const t1 = window.setTimeout(() => {
          setIsTranslated(false);
          setPhase('revealing');
          const t2 = window.setTimeout(() => setPhase('idle'), 500);
          timersRef.current.push(t2);
        }, 320);
        timersRef.current.push(t1);
        return;
      }

      const targetLang: Lang = lang;
      setPhase('spoiling');
      const startedAt = performance.now();

      try {
        let bundle = cacheRef.current[targetLang];
        if (!bundle) {
          const res = await apiPost<{ ok: boolean; translated?: TranslatedPostBundle }>('/api/translate/post', {
            targetLang,
            displayName: post.displayName,
            repostedByDisplayName: post.repostedBy?.displayName,
            content: post.content,
            musicTitle: post.musicTitle,
            pollQuestion: post.poll?.question,
            pollOptions: post.poll?.options?.map(o => o.text),
            quotedDisplayName: post.quotedPost?.displayName,
            quotedContent: post.quotedPost?.content,
            quotedMusicTitle: post.quotedPost?.musicTitle,
            previewComments: post.previewComments?.slice(0, 2).map(c => (c.audioUrl ? c.transcript || '' : c.content)),
          });
          if (res.ok && res.translated) {
            bundle = res.translated;
            cacheRef.current[targetLang] = bundle;
          }
        }

        const elapsed = performance.now() - startedAt;
        const minSpoilerMs = Math.max(0, 620 - elapsed);
        const tApply = window.setTimeout(() => {
          if (bundle) {
            setTranslatedData(bundle);
            setIsTranslated(true);
          }
          setPhase('revealing');
          const tFade = window.setTimeout(() => setPhase('idle'), 520);
          timersRef.current.push(tFade);
        }, minSpoilerMs);
        timersRef.current.push(tApply);
      } catch {
        setPhase('revealing');
        const tErr = window.setTimeout(() => setPhase('idle'), 320);
        timersRef.current.push(tErr);
      }
    },
    [post, phase, isTranslated, lang]
  );

  const effectivePost = useMemo<SocialPost | null>(() => {
    if (!post || !isTranslated || !translatedData) return post;
    return {
      ...post,
      displayName: translatedData.displayName || post.displayName,
      repostedBy: post.repostedBy
        ? {
            ...post.repostedBy,
            displayName: translatedData.repostedByDisplayName || post.repostedBy.displayName,
          }
        : post.repostedBy,
      content: translatedData.content || post.content,
      musicTitle: translatedData.musicTitle || post.musicTitle,
      poll: post.poll
        ? {
            ...post.poll,
            question: translatedData.pollQuestion || post.poll.question,
            options: post.poll.options.map((opt, idx) => ({
              ...opt,
              text: translatedData.pollOptions[idx] || opt.text,
            })),
          }
        : post.poll,
      quotedPost: post.quotedPost
        ? {
            ...post.quotedPost,
            displayName: translatedData.quotedDisplayName || post.quotedPost.displayName,
            content: translatedData.quotedContent || post.quotedPost.content,
            musicTitle: translatedData.quotedMusicTitle || post.quotedPost.musicTitle,
          }
        : post.quotedPost,
      previewComments: post.previewComments
        ? post.previewComments.map((pc, idx) =>
            translatedData.previewComments[idx]
              ? pc.audioUrl
                ? { ...pc, transcript: translatedData.previewComments[idx] }
                : { ...pc, content: translatedData.previewComments[idx] }
              : pc
          )
        : post.previewComments,
    };
  }, [post, isTranslated, translatedData]);

  const canTranslate = useMemo(() => {
    if (!post) return false;
    return isTranslated || hasTranslatablePostContent(post, lang);
  }, [post, isTranslated, lang]);

  return {
    phase,
    isTranslated,
    canTranslate,
    displayPost: effectivePost || post,
    toggleTranslate,
  };
}
