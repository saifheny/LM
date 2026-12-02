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
import { rankFeedItems, type RankableItem } from '../server/recommendEngine.ts';
import { detectAbuseSeverity } from '../server/autonomousAgents.ts';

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
  it('never flags solid colors, logos, flat tan backgrounds, or upper-only face portraits', async () => {
    // 1. Solid dark canvas
    const darkBuf = await sharp({
      create: { width: 96, height: 96, channels: 3, background: { r: 16, g: 18, b: 24 } },
    })
      .png()
      .toBuffer();
    const darkRes = await analyzeImageBufferExplicitness(darkBuf, { skipLlm: true });
    expect(darkRes.isExplicit).toBe(false);

    // 2. Flat skin-colored pastel card (stddev === 0 -> rejected!)
    const flatPeach = await sharp({
      create: { width: 96, height: 96, channels: 3, background: { r: 220, g: 165, b: 130 } },
    })
      .png()
      .toBuffer();
    const peachRes = await analyzeImageBufferExplicitness(flatPeach, { skipLlm: true });
    expect(peachRes.isExplicit).toBe(false);

    // 3. Upper-half face portrait with dark blue shirt in lower half
    const portraitRaw = Buffer.alloc(96 * 96 * 3);
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 96; x++) {
        const i = (y * 96 + x) * 3;
        if (y < 42) {
          // natural shaded skin tone in top zone
          const v = (x + y) % 24;
          portraitRaw[i] = 205 + v;
          portraitRaw[i + 1] = 148 + v;
          portraitRaw[i + 2] = 114 + v;
        } else {
          // navy shirt
          portraitRaw[i] = 24;
          portraitRaw[i + 1] = 48;
          portraitRaw[i + 2] = 96;
        }
      }
    }
    const portraitMetrics = evaluateExplicitSkinGeometry(portraitRaw, 96, 96);
    expect(portraitMetrics.isExplicitHeuristic).toBe(false);
  });

  it('flags synthetic continuous bare-body geometry across core torso & pelvic frame', () => {
    const bareRaw = Buffer.alloc(96 * 96 * 3);
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 96; x++) {
        const i = (y * 96 + x) * 3;
        const grad = ((x * 3 + y * 5) % 36) - 18;
        bareRaw[i] = Math.min(255, Math.max(80, 212 + grad));
        bareRaw[i + 1] = Math.min(240, Math.max(55, 152 + grad));
        bareRaw[i + 2] = Math.min(220, Math.max(40, 120 + grad));
      }
    }
    const metrics = evaluateExplicitSkinGeometry(bareRaw, 96, 96);
    expect(metrics.totalSkinRatio).toBeGreaterThan(0.8);
    expect(metrics.coreCenterSkinRatio).toBeGreaterThan(0.8);
    expect(metrics.luminanceStddev).toBeGreaterThan(4.5);
    expect(metrics.isExplicitHeuristic).toBe(true);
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
});
