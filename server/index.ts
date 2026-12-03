import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import zlib from 'node:zlib';

import { db, DB_PATH, initDatabase, UPLOADS_DIR } from './db.ts';
import { getCloudStorageStatus } from './cloudStorage.ts';
import { flushCloudDbBeforeExit, scheduleCloudDbSync } from './cloudPersistence.ts';
import {
  backfillAiCompanionsForHumans,
  processDueAiActions,
  runAutonomousAiAgentStep,
} from './aiAgentEngine.ts';
import { broadcast, initRealtime, onUserDisconnected } from './services/realtime.ts';
import { scanUncheckedRecentMedia } from './explicitMediaDetector.ts';
import { createCorsDelegate } from './services/corsPolicy.ts';
import { enforceSessionIdentity } from './services/requestSecurity.ts';
import { ensureSeedMusicTracks, ensureStickerSfxClips } from './seedMusic.ts';

import { createMediaRouter } from './routes/media.ts';
import { createAuthUsersRouter } from './routes/authUsers.ts';
import { createMusicRouter } from './routes/music.ts';
import { createSocialRouter } from './routes/social.ts';
import { createVideosRouter } from './routes/videos.ts';
import { createChatRouter } from './routes/chat.ts';
import { createLiveRouter } from './routes/live.ts';
import { createAiProvidersRouter } from './routes/aiProviders.ts';
import { createSeoRouter } from './routes/seo.ts';
import { createStickersRouter } from './routes/stickers.ts';

initDatabase();
try {
  // End any stale WebRTC live broadcasts from prior server runs (no camera stream survives a reboot)
  db.prepare("UPDATE live_rooms SET is_active = 0 WHERE scene_preset = 'webrtc_live' AND is_active = 1").run();
} catch {
  // ignore cleanup error on boot
}
try {
  ensureSeedMusicTracks(UPLOADS_DIR);
  ensureStickerSfxClips(UPLOADS_DIR);
} catch {
  // ignore seed music generation errors on read-only environments
}
onUserDisconnected(uid => {
  try {
    const info = db
      .prepare("UPDATE live_rooms SET is_active = 0 WHERE host_id = ? AND scene_preset = 'webrtc_live' AND is_active = 1")
      .run(uid);
    if (Number(info.changes || 0) > 0) {
      broadcast('live:rooms_updated', { endedHostId: uid });
    }
  } catch {
    // ignore cleanup error
  }
});
try {
  backfillAiCompanionsForHumans();
} catch {
  // ignore backfill errors on boot
}

const app = express();
app.set('trust proxy', 1);

app.use(cors(createCorsDelegate()));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Allow embedding cleanly inside Hugging Face Spaces iframe while preventing clickjacking elsewhere
  if (process.env.SPACE_ID) {
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://huggingface.co https://*.hf.space");
  } else {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }

  // Lightweight non-blocking async gzip for JSON API responses (> 1 KB)
  const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  if (acceptsGzip && req.method !== 'HEAD' && req.path.startsWith('/api/') && !req.path.includes('stream')) {
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent) return origJson(body);
      try {
        const raw = Buffer.from(JSON.stringify(body), 'utf8');
        if (raw.length >= 1024) {
          zlib.gzip(raw, { level: 6 }, (gzErr, gz) => {
            if (res.headersSent) return;
            if (gzErr || !gz) {
              origJson(body);
              return;
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('Content-Length', String(gz.length));
            res.end(gz);
          });
          return res;
        }
      } catch {
        // fallback to normal JSON response
      }
      return origJson(body);
    }) as typeof res.json;
  }
  next();
});

app.use(express.json({ limit: '16mb' }));
app.use(enforceSessionIdentity);

// Trigger debounced encrypted-in-transit SQLite cloud snapshot on Supabase after any mutating API call
app.use((req, res, next) => {
  if (
    req.path.startsWith('/api/') &&
    (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') &&
    req.path !== '/api/upload' &&
    req.path !== '/api/translate'
  ) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        scheduleCloudDbSync(db, DB_PATH);
      }
    });
  }
  next();
});

app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=86400');
    next();
  },
  express.static(UPLOADS_DIR, { maxAge: '1d', acceptRanges: true })
);

// Mount Modular Feature Routers
app.use(createMediaRouter());
app.use(createAuthUsersRouter());
app.use(createMusicRouter());
app.use(createSocialRouter());
app.use(createVideosRouter());
app.use(createChatRouter());
app.use(createLiveRouter());
app.use(createAiProvidersRouter());
app.use(createStickersRouter());
app.use(createSeoRouter());

// Global Express error shield + process crash guards
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const rawMsg = err instanceof Error ? err.message : 'Internal server error';
  console.error('[LM Express Error]', rawMsg);
  if (!res.headersSent) {
    const safeMsg = process.env.NODE_ENV === 'production' ? 'حدث خطأ داخلي في الخادم.' : rawMsg;
    res.status(500).json({ ok: false, error: safeMsg });
  }
});

const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;
server.requestTimeout = 45_000;

initRealtime(server);

const PORT = Number(process.env.PORT || 4000);
server.listen(PORT, '0.0.0.0', () => {
  const cloud = getCloudStorageStatus();
  console.log(
    `\n  ✦ LM Core v6 (Modular Architecture) running at http://localhost:${PORT} [DB: ${cloud.dbPersistence} | Media: ${cloud.mediaProvider}]\n`
  );
  // Process queued delayed AI persona actions every 25s + periodic organic AI step
  setTimeout(() => void scanUncheckedRecentMedia(broadcast), 10_000).unref();
  setTimeout(() => void runAutonomousAiAgentStep(broadcast), 18_000).unref();
  setInterval(() => void processDueAiActions(broadcast), 25_000).unref();
  setInterval(() => void runAutonomousAiAgentStep(broadcast), 240_000).unref();
});

process.on('uncaughtException', err => {
  console.error('[LM UncaughtException]', err?.message || err);
});
process.on('unhandledRejection', err => {
  console.error('[LM UnhandledRejection]', err instanceof Error ? err.message : err);
});

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n  [LM] Received ${signal} — syncing cloud DB & checkpointing SQLite WAL...`);
  try {
    await flushCloudDbBeforeExit(db, DB_PATH);
  } catch {
    // ignore
  }
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 6000).unref();
}
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
