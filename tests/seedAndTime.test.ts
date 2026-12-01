import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureSeedMusicTracks, SEED_MUSIC_SPECS } from '../server/seedMusic.ts';
import { formatRelativeTime, parseLmTimestamp } from '../src/lib/time.ts';

describe('Seed Music Generator & Relative Time Formatting', () => {
  it('generates valid PCM RIFF/WAVE seed music files on demand and skips existing ones idempotently', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm_seed_music_test_'));
    try {
      const first = ensureSeedMusicTracks(tmpDir, { sampleRate: 8000 });
      expect(first.created).toHaveLength(SEED_MUSIC_SPECS.length);
      expect(first.skipped).toHaveLength(0);

      for (const spec of SEED_MUSIC_SPECS) {
        const filePath = path.join(tmpDir, 'music', spec.filename);
        expect(fs.existsSync(filePath)).toBe(true);
        const buf = fs.readFileSync(filePath);
        expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
        expect(buf.toString('ascii', 8, 12)).toBe('WAVE');
        expect(buf.length).toBeGreaterThan(4096);
      }

      const second = ensureSeedMusicTracks(tmpDir, { sampleRate: 8000 });
      expect(second.created).toHaveLength(0);
      expect(second.skipped).toHaveLength(SEED_MUSIC_SPECS.length);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('parses ISO and SQLite UTC timestamps and formats relative Arabic/English time dynamically', () => {
    const parsedSqlite = parseLmTimestamp('2026-12-01 07:00:00');
    expect(parsedSqlite).not.toBeNull();
    expect(parsedSqlite?.toISOString()).toBe('2026-12-01T07:00:00.000Z');

    const nowIso = new Date().toISOString();
    expect(formatRelativeTime(nowIso, 'ar')).toBe('الآن');
    expect(formatRelativeTime(nowIso, 'en')).toBe('Just now');

    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(formatRelativeTime(fiveMinAgo, 'ar')).toBe('منذ 5 دقائق');
    expect(formatRelativeTime(fiveMinAgo, 'en')).toBe('5m ago');
  });
});
