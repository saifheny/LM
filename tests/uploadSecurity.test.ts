import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyUploadedFile } from '../server/uploadSecurity.ts';
import { SEED_MUSIC_SPECS, synthesizeTrackWavBuffer } from '../server/seedMusic.ts';

// Minimal valid 1x1 transparent PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

describe('Upload Magic-Byte & Policy Security', () => {
  it('blocks disguised executables, SVG/HTML XSS payloads, dimension bombs, and disallowed categories', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm_upload_sec_'));
    try {
      // 1. Disguised Windows EXE (MZ header) uploaded as .jpg
      const exePath = path.join(tmpDir, 'evil.jpg');
      fs.writeFileSync(exePath, Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(64)]));
      const exeRes = verifyUploadedFile(exePath, 'image/jpeg', 'avatar');
      expect(exeRes.ok).toBe(false);

      // 2. SVG/HTML XSS polyglot disguised as PNG
      const xssPath = path.join(tmpDir, 'xss.png');
      fs.writeFileSync(xssPath, '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
      const xssRes = verifyUploadedFile(xssPath, 'image/png', 'post_image');
      expect(xssRes.ok).toBe(false);

      // 3. PNG Dimension Bomb (9000x9000 IHDR)
      const bombBuf = Buffer.from(TINY_PNG);
      bombBuf.writeUInt32BE(9000, 16);
      bombBuf.writeUInt32BE(9000, 20);
      const bombPath = path.join(tmpDir, 'bomb.png');
      fs.writeFileSync(bombPath, bombBuf);
      const bombRes = verifyUploadedFile(bombPath, 'image/png', 'avatar');
      expect(bombRes.ok).toBe(false);
      if (!bombRes.ok) expect(bombRes.code).toBe('IMAGE_DIMENSION_BOMB');

      // 4. Valid PNG accepted in avatar context
      const okPngPath = path.join(tmpDir, 'ok.png');
      fs.writeFileSync(okPngPath, TINY_PNG);
      const okPngRes = verifyUploadedFile(okPngPath, 'image/png', 'avatar');
      expect(okPngRes.ok).toBe(true);
      if (okPngRes.ok) {
        expect(okPngRes.extension).toBe('.png');
        expect(okPngRes.width).toBe(1);
        expect(okPngRes.height).toBe(1);
      }

      // 5. Valid WAV accepted in voice context, rejected in avatar context
      const wavPath = path.join(tmpDir, 'sample.wav');
      fs.writeFileSync(wavPath, synthesizeTrackWavBuffer({ ...SEED_MUSIC_SPECS[0], durationSec: 1 }, 8000));
      const voiceRes = verifyUploadedFile(wavPath, 'audio/wav', 'voice');
      expect(voiceRes.ok).toBe(true);
      const wrongCtxRes = verifyUploadedFile(wavPath, 'audio/wav', 'avatar');
      expect(wrongCtxRes.ok).toBe(false);
      if (!wrongCtxRes.ok) expect(wrongCtxRes.code).toBe('CATEGORY_NOT_ALLOWED');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
