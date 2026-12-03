import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface SeedMusicSpec {
  filename: string;
  durationSec: number;
  bpm: number;
  notesHz: number[];
  timbre: 'piano' | 'oud' | 'lofi' | 'cinema' | 'guitar' | 'synth' | 'ney' | 'jazz' | 'trap' | 'ambient';
}

export const SEED_MUSIC_SPECS: SeedMusicSpec[] = [
  { filename: 'night_piano.wav', durationSec: 12, bpm: 72, notesHz: [261.63, 329.63, 392.0, 493.88, 440.0, 349.23], timbre: 'piano' },
  { filename: 'nile_oud.wav', durationSec: 12, bpm: 92, notesHz: [293.66, 311.13, 369.99, 392.0, 440.0, 466.16], timbre: 'oud' },
  { filename: 'morning_lofi.wav', durationSec: 12, bpm: 78, notesHz: [220.0, 261.63, 329.63, 392.0, 293.66, 349.23], timbre: 'lofi' },
  { filename: 'cinema_horizon.wav', durationSec: 12, bpm: 64, notesHz: [146.83, 220.0, 293.66, 349.23, 440.0, 329.63], timbre: 'cinema' },
  { filename: 'acoustic_guitar.wav', durationSec: 12, bpm: 96, notesHz: [196.0, 246.94, 293.66, 392.0, 329.63, 261.63], timbre: 'guitar' },
  { filename: 'city_pulse.wav', durationSec: 12, bpm: 120, notesHz: [130.81, 196.0, 261.63, 311.13, 392.0, 233.08], timbre: 'synth' },
  { filename: 'desert_ney.wav', durationSec: 12, bpm: 68, notesHz: [329.63, 349.23, 415.3, 440.0, 493.88, 392.0], timbre: 'ney' },
  { filename: 'jazz_cafe.wav', durationSec: 12, bpm: 88, notesHz: [261.63, 329.63, 392.0, 466.16, 293.66, 369.99], timbre: 'jazz' },
  { filename: 'trap_beat.wav', durationSec: 12, bpm: 132, notesHz: [65.41, 77.78, 98.0, 116.54, 65.41, 87.31], timbre: 'trap' },
  { filename: 'calm_serenity.wav', durationSec: 12, bpm: 60, notesHz: [220.0, 277.18, 329.63, 440.0, 369.99, 293.66], timbre: 'ambient' },
];

export function synthesizeTrackWavBuffer(spec: SeedMusicSpec, sampleRate = 22050): Buffer {
  const numSamples = Math.floor(sampleRate * spec.durationSec);
  const buffer = Buffer.alloc(44 + numSamples * 2);

  // Standard 16-bit PCM Mono RIFF/WAVE header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  const beatSec = 60 / spec.bpm;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatIdx = Math.floor(t / beatSec);
    const beatPos = (t % beatSec) / beatSec;
    const freq = spec.notesHz[beatIdx % spec.notesHz.length];
    const fifth = freq * 1.5;
    const octave = freq * 2;

    // Gentle fade-in and fade-out at track edges to avoid clicks
    const edgeEnv = Math.min(1, t / 0.12) * Math.min(1, Math.max(0, (spec.durationSec - t) / 0.2));

    let sample = 0;
    switch (spec.timbre) {
      case 'piano':
      case 'guitar':
      case 'oud': {
        const decay = Math.exp(-beatPos * (spec.timbre === 'piano' ? 3.2 : 4.2));
        sample =
          (Math.sin(2 * Math.PI * freq * t) * 0.58 +
            Math.sin(2 * Math.PI * octave * t) * 0.24 +
            Math.sin(2 * Math.PI * fifth * t) * 0.14) *
          decay;
        break;
      }
      case 'ney':
      case 'cinema':
      case 'ambient': {
        const vibrato = 1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * t);
        const swell = 0.55 + 0.45 * Math.sin(Math.PI * beatPos);
        sample =
          (Math.sin(2 * Math.PI * freq * vibrato * t) * 0.62 +
            Math.sin(2 * Math.PI * fifth * t) * 0.26 +
            Math.sin(2 * Math.PI * (freq * 0.5) * t) * 0.18) *
          swell;
        break;
      }
      case 'synth':
      case 'trap': {
        const pulse = Math.exp(-beatPos * 5.5);
        const kick = beatPos < 0.15 ? Math.sin(2 * Math.PI * (110 - beatPos * 420) * beatPos) * 0.55 : 0;
        const bass = Math.sin(2 * Math.PI * freq * t) * 0.5 + Math.tanh(Math.sin(2 * Math.PI * octave * t) * 2) * 0.22;
        sample = bass * pulse + kick;
        break;
      }
      default: {
        const warm = Math.exp(-beatPos * 2.4);
        sample =
          (Math.sin(2 * Math.PI * freq * t) * 0.52 +
            Math.sin(2 * Math.PI * (freq * 1.25) * t) * 0.28 +
            Math.sin(2 * Math.PI * fifth * t) * 0.2) *
          warm;
        break;
      }
    }

    const pcm = Math.max(-32767, Math.min(32767, Math.floor(sample * edgeEnv * 0.42 * 32767)));
    buffer.writeInt16LE(pcm, 44 + i * 2);
  }

  return buffer;
}

/**
 * Ensures all local CC0 LM Studio seed music tracks exist under `<uploadsDir>/music/`.
 * Idempotent and fast: only synthesizes missing tracks so binary WAV files do not bloat Git.
 */
export function ensureSeedMusicTracks(
  uploadsDir: string,
  opts: { force?: boolean; sampleRate?: number } = {}
): { created: string[]; skipped: string[] } {
  const musicDir = path.join(uploadsDir, 'music');
  if (!fs.existsSync(musicDir)) fs.mkdirSync(musicDir, { recursive: true });

  const created: string[] = [];
  const skipped: string[] = [];

  for (const spec of SEED_MUSIC_SPECS) {
    const dest = path.join(musicDir, spec.filename);
    if (!opts.force && fs.existsSync(dest) && fs.statSync(dest).size > 4096) {
      skipped.push(spec.filename);
      continue;
    }
    const wav = synthesizeTrackWavBuffer(spec, opts.sampleRate ?? 22050);
    fs.writeFileSync(dest, wav);
    created.push(spec.filename);
  }

  return { created, skipped };
}

export interface StickerSfxSpec {
  id: string;
  filename: string;
  labelAr: string;
  labelEn: string;
  durationSec: number;
  bpm: number;
  notesHz: number[];
  timbre: SeedMusicSpec['timbre'];
}

export const STICKER_SFX_SPECS: StickerSfxSpec[] = [
  { id: 'pop', filename: 'sfx_pop.wav', labelAr: 'بوب مبهج', labelEn: 'Pop Chime', durationSec: 0.9, bpm: 210, notesHz: [523.25, 659.25, 783.99, 1046.5], timbre: 'piano' },
  { id: 'cheer', filename: 'sfx_cheer.wav', labelAr: 'احتفال', labelEn: 'Celebration', durationSec: 1.4, bpm: 185, notesHz: [392.0, 493.88, 587.33, 783.99, 987.77], timbre: 'synth' },
  { id: 'sparkle', filename: 'sfx_sparkle.wav', labelAr: 'سحر / واو', labelEn: 'Sparkle', durationSec: 1.3, bpm: 200, notesHz: [659.25, 783.99, 987.77, 1318.5, 1567.98], timbre: 'ambient' },
  { id: 'heart', filename: 'sfx_heart.wav', labelAr: 'نبض حب', labelEn: 'Warm Heart', durationSec: 1.2, bpm: 130, notesHz: [261.63, 329.63, 392.0, 523.25], timbre: 'guitar' },
  { id: 'laugh', filename: 'sfx_laugh.wav', labelAr: 'ضحكة لطيفة', labelEn: 'Giggle Pop', durationSec: 1.1, bpm: 240, notesHz: [440.0, 554.37, 659.25, 880.0, 659.25], timbre: 'piano' },
];

/**
 * Generates lightweight real PCM WAV sound-effect clips for Sound Stickers.
 */
export function ensureStickerSfxClips(uploadsDir: string): string[] {
  const musicDir = path.join(uploadsDir, 'music');
  if (!fs.existsSync(musicDir)) fs.mkdirSync(musicDir, { recursive: true });
  const created: string[] = [];
  for (const spec of STICKER_SFX_SPECS) {
    const dest = path.join(musicDir, spec.filename);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) continue;
    const wav = synthesizeTrackWavBuffer(
      {
        filename: spec.filename,
        durationSec: spec.durationSec,
        bpm: spec.bpm,
        notesHz: spec.notesHz,
        timbre: spec.timbre,
      },
      22050
    );
    fs.writeFileSync(dest, wav);
    created.push(spec.filename);
  }
  return created;
}

// Allow standalone execution via `npm run seed:music`
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const targetUploads = process.env.LM_UPLOADS_DIR
    ? path.resolve(process.env.LM_UPLOADS_DIR)
    : path.resolve(__dirname, '../uploads');
  const force = process.argv.includes('--force');
  const res = ensureSeedMusicTracks(targetUploads, { force });
  console.log(
    `[LM Seed Music] Ready in ${path.join(targetUploads, 'music')} (created=${res.created.length}, skipped=${res.skipped.length})`
  );
}
