---
title: LM
emoji: 🌐
colorFrom: purple
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# LM — Unified Social, Pulse, Live, Chat & AI Platform

**LM** is an integrated real-time web & PWA super app built with **React 19, Vite 6, Tailwind CSS v4, Three.js WebGL, Express, WebSockets, WebRTC, and native Node SQLite**.

## Architecture

### Backend (`server/`)
- **Entrypoint (`server/index.ts`)**: Express server with non-blocking async JSON gzip, strict CORS delegate, centralized IDOR identity enforcement, graceful `SIGINT`/`SIGTERM` shutdown, and global error shielding.
- **Modular Routers (`server/routes/`)**: Split by domain into `authUsers.ts`, `social.ts`, `videos.ts`, `live.ts`, `chat.ts`, `music.ts`, `media.ts`, `aiProviders.ts`, and `seo.ts`.
- **Core Services (`server/services/`)**:
  - `realtime.ts`: WebSocket & WebRTC signaling hub with signed session token authentication, CSWSH `Origin` validation, `256 KB` `maxPayload` cap, and per-socket rate limiting.
  - `corsPolicy.ts`: Strict origin validation (never defaults to `*` in production; permits same-origin proxies/tunnels and explicit `CORS_ORIGIN` allowlists).
  - `requestSecurity.ts`: Centralized IDOR guard (`enforceSessionIdentity`), route authentication guard, and SSRF endpoint validator.
  - `aiGuard.ts`: Financial isolation & calibrated no-code-generation policy (allows conceptual tech questions while blocking code synthesis/debugging).
- **Database & Migrations (`server/db.ts`, `server/migrations.ts`)**: WAL-mode SQLite with transactional incremental migrations (`v1`–`v7`, zero destructive `DROP TABLE`), 41 query indexes, real UTC timestamps, and `scrypt` password hashing.
- **Cloud Persistence & Seed Media (`server/cloudPersistence.ts`, `server/seedMusic.ts`)**: Non-blocking async `VACUUM INTO` + async gzip snapshots to private Supabase Storage with exponential failure backoff; on-demand PCM WAV studio music generation (`npm run seed:music`) so binary audio assets stay out of Git.

### Frontend (`src/components/`)
- Route-level `React.lazy` code splitting across `SocialView`, `ShortVideosView`, `LiveView`, `ChatView`, `AiView`, `ProfileView`, and `ApiHubView`.
- Each major view is decomposed into cohesive `React.memo`-isolated sub-components so keystrokes, timers, audio visualizers, and swipe gestures do not re-render parent feeds.

## Commands

```bash
npm install
npm run seed:music   # Generates local CC0 studio WAV tracks (also auto-runs on boot)
npm test             # Runs Vitest unit & integration test suite
npm run typecheck    # Runs strict TypeScript checks across src, server, and tests
npm run build        # Builds production Vite bundle into dist/
npm start            # Starts the Express + WebSocket server on http://localhost:4000
```

## Security Model

- **Authentication**: Per-user random-salt `scrypt` password hashing + `crypto.timingSafeEqual` + HMAC-SHA256 signed session tokens (`HttpOnly` cookie & Bearer token).
- **WebSockets & WebRTC**: Upgrade `Origin` verification (CSWSH protection), token-verified identity registration, server-enforced `fromUserId` on signaling frames, `256 KB` frame cap, and per-socket rate limiting.
- **Uploads**: Magic-byte signature sniffing, executable/SVG/HTML XSS rejection, image dimension bomb protection, canonical extension enforcement, and strict 60-second audio/video cap.
- **CORS & SSRF**: No wildcard `*` default in production; cloud IMDS (`169.254.169.254`, `*.internal`) and non-HTTP schemes blocked on API Hub endpoints.

## Environment Variables (Optional Cloud Stack — $0 Tier)

- `PORT`: Server port (default `4000`).
- `NODE_ENV`: Set to `production` for strict CORS and masked 500 error responses.
- `CORS_ORIGIN`: Comma-separated list of additional permitted external origins.
- `PUBLIC_ORIGIN`: Public canonical origin (optional; same-origin requests are auto-permitted).
- `SESSION_SECRET`: 32+ char HMAC signing secret (auto-generated in `data/.session_secret` if unset).
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`: Enables async compressed SQLite cloud snapshots & media failover.
- `CLOUDINARY_URL`: Enables Cloudinary CDN for user uploads.
- `GEMINI_API_KEY`: Enables Google Gemini AI responses, grounding, and audio transcription.

Verify live health, migration version, index count, and cloud status anytime at `GET /api/health`.
