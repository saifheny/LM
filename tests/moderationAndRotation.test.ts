import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  detectProfanitySeverity,
  segmentLineWithProfanitySpoilers,
} from '../src/lib/profanityFilter.ts';
import {
  analyzeImageBufferExplicitness,
  evaluateExplicitSkinGeometry,
} from '../server/explicitMediaDetector.ts';
import { rankFeedItems, claimOwnFreshSlot, type RankableItem } from '../server/recommendEngine.ts';
import { detectAbuseSeverity } from '../server/autonomousAgents.ts';
import { buildPostRecentCommentsContext, getTop5TrendingHashtags } from '../server/aiAgentEngine.ts';
import { expandMusicSearchTerms } from '../server/services/musicCatalog.ts';
import { extractPlatformSearchKeywords } from '../server/ai/snapshot.ts';

describe('Egyptian Arabic Profanity & Inline ±1 Word Spoiler Blurring', () => {
  it('detects Egyptian Arabic, obfuscated, Franco-Arab, and English profanity accurately', () => {
    expect(detectProfanitySeverity('أنت إنسان كسمك بجد')).toBe('severe');
    expect(detectProfanitySeverity('ك.س.م.ك يا شرموووووطة')).toBe('severe');
    expect(detectProfanitySeverity('ده كلام احا والله')).toBe('severe');
    expect(detectProfanitySeverity('ya 5awal ya 3ars')).toBe('severe');
    expect(detectProfanitySeverity('انت يا حمار مش فاهم')).toBe('mild');
    expect(detectProfanitySeverity('ايه الغباء ده انت غبي أوي')).toBe('mild');
    expect(detectProfanitySeverity('fuck you idiot')).toBe('severe');
  });

  it('avoids false positives on innocent everyday Egyptian and MSA phrases', () => {
    expect(detectProfanitySeverity('أنا عندي كلب أليف في البيت')).toBe('none');
    expect(detectProfanitySeverity('رحنا حديقة حيوان الجيزة امبارح')).toBe('none');
    expect(detectProfanitySeverity('ممكن أوطي الصوت شوية لو سمحت؟')).toBe('none');
    expect(detectProfanitySeverity('صوت واطي وهادي جدا')).toBe('none');
    expect(detectProfanitySeverity('معايا ميتين جنيه في المحفظة')).toBe('none');
    expect(detectProfanitySeverity('دخول القاعة من الباب الرئيسي')).toBe('none');
    expect(detectProfanitySeverity('مبادرة عالمية أخرى وممتازة')).toBe('none');
    expect(detectProfanitySeverity('اشتريت جزمة جديدة النهارده')).toBe('none');
    expect(detectProfanitySeverity('شوف الرابط ده https://example.com/kosomak')).toBe('none');
  });

  it('blurs ±1 word around profane terms while leaving outer context readable', () => {
    const segs = segmentLineWithProfanitySpoilers('بصراحة انت كسمك انسان محترم جدا', 1);
    const masked = segs.filter(s => s.isSpoiler).map(s => s.text);
    const clear = segs.filter(s => !s.isSpoiler).map(s => s.text);

    expect(masked).toEqual(['انت كسمك انسان']);
    expect(clear.join('')).toBe('بصراحة  محترم جدا');
    expect(segs.map(s => s.text).join('')).toBe('بصراحة انت كسمك انسان محترم جدا');
  });

  it('merges overlapping spoiler windows around multi-word insults cleanly', () => {
    const line = 'يا عم يا ابن الكلب بطل كلام فارغ';
    const segs = segmentLineWithProfanitySpoilers(line, 1);
    // "يا ابن الكلب" spans word indices [2..4]; ±1 covers [1..5] -> "عم يا ابن الكلب بطل"
    const spoilerParts = segs.filter(s => s.isSpoiler);
    expect(spoilerParts).toHaveLength(1);
    expect(spoilerParts[0].text).toBe('عم يا ابن الكلب بطل');
    expect(segs.map(s => s.text).join('')).toBe(line);
  });

  it('escalates abuse severity for LM agents cleanly', () => {
    expect(detectAbuseSeverity('انت روبوت تافه وغبي')).toBe('mild');
    expect(detectAbuseSeverity('يلعن ابوك يا متناك')).toBe('severe');
    expect(detectAbuseSeverity('أهلا بيك يا صديقي عامل ايه النهارده')).toBe('none');
  });
});

describe('Explicit Media Detector Conservative Calibration', () => {
  it('safely returns clean when offline/skipLlm and avoids false positives on dark scenes or close-up portraits', async () => {
    const darkBuf = await sharp({
      create: { width: 96, height: 96, channels: 3, background: { r: 16, g: 18, b: 24 } },
    })
      .png()
      .toBuffer();
    const darkRes = await analyzeImageBufferExplicitness(darkBuf, { skipLlm: true });
    expect(darkRes.isExplicit).toBe(false);

    // Tight rosy skin closeup (similar to a smiling baby portrait) MUST never false-trigger without Vision LLM confirmation
    const babyCloseRaw = Buffer.alloc(96 * 96 * 3);
    for (let i = 0; i < babyCloseRaw.length; i += 3) {
      const grad = (i % 36) - 18;
      babyCloseRaw[i] = Math.min(255, Math.max(90, 218 + grad));
      babyCloseRaw[i + 1] = Math.min(240, Math.max(70, 165 + grad));
      babyCloseRaw[i + 2] = Math.min(220, Math.max(55, 138 + grad));
    }
    const babyPng = await sharp(babyCloseRaw, { raw: { width: 96, height: 96, channels: 3 } }).png().toBuffer();
    const babyRes = await analyzeImageBufferExplicitness(babyPng, { skipLlm: true });
    expect(babyRes.isExplicit).toBe(false);
  });

  it('keeps pure skin geometry helper measurable for analytics without auto-flagging photos', () => {
    const sample = Buffer.alloc(96 * 96 * 3, 24);
    const metrics = evaluateExplicitSkinGeometry(sample, 96, 96);
    expect(metrics.totalSkinRatio).toBe(0);
    expect(metrics.isExplicitHeuristic).toBe(false);
  });
});

describe('Pulse & Social Fresh Feed Rotation', () => {
  const sampleItems: RankableItem[] = [
    { id: 'v1', authorId: 'a1', text: 'سفر وسياحة #سفر', likes: 500, comments: 40, views: 9000, recencyIndex: 0 },
    { id: 'v2', authorId: 'a2', text: 'موسيقى هادئة #فن', likes: 480, comments: 35, views: 8500, recencyIndex: 1 },
    { id: 'v3', authorId: 'a3', text: 'تقنية وذكاء اصطناعي', likes: 460, comments: 30, views: 8200, recencyIndex: 2 },
    { id: 'v4', authorId: 'a4', text: 'تصوير ليلي القاهرة', likes: 440, comments: 25, views: 7900, recencyIndex: 3 },
  ];

  it('surfaces a different top video on consecutive refreshes via avoidTopId', () => {
    const firstOrder = rankFeedItems(sampleItems, null);
    const prevTop = firstOrder[0].id;
    for (let run = 0; run < 10; run++) {
      const nextOrder = rankFeedItems(sampleItems, null, { avoidTopId: prevTop });
      expect(nextOrder[0].id).not.toBe(prevTop);
    }
  });

  it('always places brand-new own publish (isOwnFresh) at #1 immediately', () => {
    const withFresh: RankableItem[] = [
      ...sampleItems,
      { id: 'v_new', authorId: 'u_me', text: 'فيديو جديد', likes: 1, comments: 0, views: 1, recencyIndex: 4, isOwnFresh: true },
    ];
    const ranked = rankFeedItems(withFresh, null, { avoidTopId: 'v1' });
    expect(ranked[0].id).toBe('v_new');
  });

  it('claims own fresh slot only when authorId matches viewerId', () => {
    const nowIso = new Date().toISOString();
    expect(claimOwnFreshSlot('u_viewer', 'v_other_fresh', nowIso, 'u_other_creator')).toBe(false);
    expect(claimOwnFreshSlot('u_viewer', 'v_my_fresh', nowIso, 'u_viewer')).toBe(true);
  });

  it('extracts Arabic/English music keywords & artist synonyms for LM AI platform lookup', () => {
    const kw = extractPlatformSearchKeywords('هل موجود أغنية لعمرو دياب على المنصة');
    expect(kw.terms.some(t => t.includes('عمرو'))).toBe(true);
    expect(kw.expandedMusicTerms.some(t => /amr diab/i.test(t))).toBe(true);
    expect(expandMusicSearchTerms('شيرين')).toContain('Sherine Abdel Wahab');
  });

  it('reads post recent comments context without schema errors & keeps core hashtags primary', () => {
    expect(() => buildPostRecentCommentsContext('p_nonexistent')).not.toThrow();
    const tags = getTop5TrendingHashtags();
    expect(tags.length).toBe(5);
    expect(tags[0]).toBe('#LM');
    expect(tags.some(t => /^#tag\d+$/i.test(t))).toBe(false);
  });
});
