import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import { db } from '../db.ts';
import { getTop5TrendingHashtags } from '../aiAgentEngine.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createSeoRouter(): Router {
  const router = Router();

  function escapeHtmlAttr(str: string): string {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function buildDynamicOgMeta(req: express.Request): {
    title: string;
    description: string;
    image: string;
    url: string;
    type: string;
    video?: string;
  } {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:4000');
    const origin = `${proto}://${host}`;
    const fullUrl = `${origin}${req.originalUrl}`;
    const toAbs = (p?: string | null) => {
      const clean = typeof p === 'string' ? p.trim() : '';
      if (!clean || clean.startsWith('lm:') || clean.startsWith('data:')) {
        return `${origin}/lm-share-world.jpg`;
      }
      if (/^https?:\/\//i.test(clean)) return clean;
      return `${origin}${clean.startsWith('/') ? clean : `/${clean}`}`;
    };

    let title = 'LM — Connected World';
    let description = 'LM Connected World — social feed, short videos, live rooms, instant chat, and LM AI in one unified platform.';
    let image = `${origin}/lm-share-world.jpg`;
    let type = 'website';

    const postMatch = req.path.match(/^\/post\/([^/]+)$/);
    const postId = postMatch ? decodeURIComponent(postMatch[1]) : String(req.query.post || '').trim();
    if (postId) {
      const r = db.prepare(`
        SELECT p.content, p.media_url, p.media_urls_json, p.music_title, p.score, p.comments_count, u.display_name
        FROM posts p JOIN users u ON p.user_id = u.id WHERE p.id = ?
      `).get(postId) as Record<string, unknown> | undefined;
      if (r) {
        let mediaUrls: string[] = [];
        try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
        if (r.media_url && !mediaUrls.includes(String(r.media_url))) {
          mediaUrls.unshift(String(r.media_url));
        }
        const isVid = (u: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u);
        const firstImg = mediaUrls.find((u) => u && !isVid(u)) || null;
        const firstVid = mediaUrls.find((u) => u && isVid(u)) || null;
        const snippet = String(r.content || '').replace(/\s+/g, ' ').trim();
        const shortHead = snippet ? (snippet.length > 64 ? `${snippet.slice(0, 61)}...` : snippet) : '';
        title = shortHead
          ? `${shortHead} — ${String(r.display_name)}`
          : r.music_title
            ? `مقطع صوتي: ${String(r.music_title)} — ${String(r.display_name)}`
            : `منشور بقلم ${String(r.display_name)} على LM`;
        const statsSuffix = ` (${Number(r.score || 0)} إعجاب · ${Number(r.comments_count || 0)} تعليق)`;
        description = snippet
          ? `${snippet.length > 140 ? `${snippet.slice(0, 137)}...` : snippet}${statsSuffix}`
          : `منشور مشارَك على منصة LM${statsSuffix}`;
        image = toAbs(firstImg || '/lm-icon-512.png');
        type = firstVid && !firstImg ? 'video.other' : 'article';
        return {
          title,
          description,
          image,
          url: fullUrl,
          type,
          ...(firstVid ? { video: toAbs(firstVid) } : {}),
        };
      }
    }

    const userMatch = req.path.match(/^\/u\/([^/]+)$/);
    const handle = userMatch
      ? decodeURIComponent(userMatch[1])
      : String(req.query.user || req.query.u || '').trim();
    if (handle) {
      const clean = handle.replace(/^@/, '').toLowerCase();
      const u = db.prepare('SELECT * FROM users WHERE LOWER(username) = ? OR id = ?').get(clean, handle) as Record<string, unknown> | undefined;
      if (u) {
        title = `${String(u.display_name)} (@${String(u.username)}) • LM`;
        const bio = String(u.bio || '').replace(/\s+/g, ' ').trim();
        const isPublicLoc = String(u.location_visibility || 'public') !== 'private';
        const loc = isPublicLoc && u.location ? ` • ${String(u.location)}` : '';
        description = bio ? `${bio.slice(0, 150)}${loc}` : `الملف الشخصي لـ ${String(u.display_name)} على LM`;
        const rawCover = typeof u.cover_url === 'string' && !u.cover_url.startsWith('lm:') ? u.cover_url : null;
        const rawAvatar = typeof u.avatar_url === 'string' && !u.avatar_url.startsWith('lm:') ? u.avatar_url : null;
        image = toAbs(rawAvatar || rawCover);
        type = 'profile';
        return { title, description, image, url: fullUrl, type };
      }
    }

    const videoMatch = req.path.match(/^\/pulse\/([^/]+)$/);
    const videoId = videoMatch ? decodeURIComponent(videoMatch[1]) : String(req.query.video || '').trim();
    if (videoId) {
      const v = db.prepare(`
        SELECT v.title, v.description, v.tags, v.poster_url, u.display_name, u.username, u.avatar_url
        FROM short_videos v JOIN users u ON v.user_id = u.id WHERE v.id = ?
      `).get(videoId) as Record<string, unknown> | undefined;
      if (v) {
        title = `${String(v.title)} — ${String(v.display_name)} على نبض LM`;
        const desc = String(v.description || v.tags || '').trim();
        description = desc || `شاهد هذا الفيديو القصير من @${String(v.username)} على LM`;
        image = toAbs((v.poster_url as string | null) || (v.avatar_url as string | null));
        type = 'video.other';
        return { title, description, image, url: fullUrl, type };
      }
    }

    const liveMatch = req.path.match(/^\/live\/([^/]+)$/);
    const liveId = liveMatch ? decodeURIComponent(liveMatch[1]) : String(req.query.live || '').trim();
    if (liveId) {
      const lr = db.prepare(`
        SELECT r.title, r.category, u.display_name, u.avatar_url
        FROM live_rooms r JOIN users u ON r.host_id = u.id WHERE r.id = ?
      `).get(liveId) as Record<string, unknown> | undefined;
      if (lr) {
        title = `🔴 بث مباشر: ${String(lr.title)} • ${String(lr.display_name)}`;
        description = `شاهد البث المباشر الآن على LM (${String(lr.category || 'عام')})`;
        image = toAbs(lr.avatar_url as string | null);
        type = 'video.other';
        return { title, description, image, url: fullUrl, type };
      }
    }

    const callMatch = req.path.match(/^\/call\/([^/]+)$/);
    const callCode = callMatch ? decodeURIComponent(callMatch[1]) : String(req.query.call || '').trim();
    if (callCode) {
      const cr = db.prepare(`
        SELECT c.title, c.call_scope, u.display_name, u.avatar_url
        FROM call_logs c JOIN users u ON c.host_id = u.id WHERE c.room_code = ?
      `).get(callCode) as Record<string, unknown> | undefined;
      if (cr) {
        title = `مكالمة صوتية: ${String(cr.title)} • LM`;
        description = `انضم الآن إلى المكالمة الصوتية مع ${String(cr.display_name)} على منصة LM`;
        image = toAbs(cr.avatar_url as string | null);
        type = 'website';
        return { title, description, image, url: fullUrl, type };
      }
    }

    return { title, description, image, url: fullUrl, type };
  }

  const distDir = path.resolve(__dirname, '../../dist');
  if (fs.existsSync(distDir)) {
    const staticGzipCache = new Map<string, { gz: Buffer; contentType: string; etag: string }>();
    const COMPRESSIBLE_TYPES: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.webmanifest': 'application/manifest+json; charset=utf-8',
    };

    router.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const ext = path.extname(req.path).toLowerCase();
      const contentType = COMPRESSIBLE_TYPES[ext];
      const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
      if (!contentType || !acceptsGzip) return next();

      let decodedPath: string;
      try {
        decodedPath = decodeURIComponent(req.path);
      } catch {
        return next();
      }
      const safeRel = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
      const fullPath = path.resolve(distDir, safeRel);
      if (!fullPath.startsWith(distDir + path.sep) || !fs.existsSync(fullPath)) return next();

      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return next();
        const cacheKey = `${fullPath}:${stat.mtimeMs}:${stat.size}`;
        let entry = staticGzipCache.get(cacheKey);
        if (!entry) {
          const raw = fs.readFileSync(fullPath);
          const gz = zlib.gzipSync(raw, { level: 6 });
          const etag = `W/"${crypto.createHash('sha1').update(gz).digest('hex').slice(0, 16)}"`;
          entry = { gz, contentType, etag };
          if (staticGzipCache.size > 80) staticGzipCache.clear();
          staticGzipCache.set(cacheKey, entry);
        }
        res.setHeader('Content-Type', entry.contentType);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('ETag', entry.etag);
        res.setHeader(
          'Cache-Control',
          req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
        );
        if (req.headers['if-none-match'] === entry.etag) {
          return res.status(304).end();
        }
        res.setHeader('Content-Length', String(entry.gz.length));
        if (req.method === 'HEAD') return res.status(200).end();
        return res.status(200).end(entry.gz);
      } catch {
        return next();
      }
    });

    // =========================================================================
    // DYNAMIC BROWSER SEO / SITEMAP / ROBOTS / DISCOVERY TELEMETRY (Grows automatically!)
    // =========================================================================
    router.get('/robots.txt', (req, res) => {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:4000');
      const origin = `${proto}://${host}`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
    });

    router.get('/sitemap.xml', (req, res) => {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:4000');
      const origin = `${proto}://${host}`;

      const urls: Array<{ loc: string; priority: string; changefreq: string }> = [
        { loc: `${origin}/`, priority: '1.0', changefreq: 'always' },
      ];
      try {
        const publicPosts = db.prepare('SELECT id FROM posts ORDER BY rowid DESC LIMIT 120').all() as Array<{ id: string }>;
        for (const p of publicPosts) {
          urls.push({ loc: `${origin}/post/${encodeURIComponent(p.id)}`, priority: '0.8', changefreq: 'daily' });
        }
        const publicVideos = db.prepare('SELECT id FROM short_videos ORDER BY rowid DESC LIMIT 80').all() as Array<{ id: string }>;
        for (const v of publicVideos) {
          urls.push({ loc: `${origin}/pulse/${encodeURIComponent(v.id)}`, priority: '0.8', changefreq: 'daily' });
        }
        const publicUsers = db.prepare('SELECT username FROM users WHERE COALESCE(is_private, 0) = 0 ORDER BY followers_count DESC LIMIT 100').all() as Array<{ username: string }>;
        for (const u of publicUsers) {
          urls.push({ loc: `${origin}/u/${encodeURIComponent(u.username)}`, priority: '0.7', changefreq: 'weekly' });
        }
      } catch {
        // keep base url cleanly
      }

      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
        .map(
          u =>
            `  <url>\n    <loc>${escapeHtmlAttr(u.loc)}</loc>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
        )
        .join('\n')}\n</urlset>`;
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(xml);
    });

    router.get('/api/discover/stats', (_req, res) => {
      const usersTotal = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      const postsTotal = (db.prepare('SELECT COUNT(*) as c FROM posts').get() as { c: number }).c;
      const videosTotal = (db.prepare('SELECT COUNT(*) as c FROM short_videos').get() as { c: number }).c;
      res.json({ ok: true, usersTotal, postsTotal, videosTotal, trendingHashtags: getTop5TrendingHashtags() });
    });

    router.use(
      express.static(distDir, {
        index: false,
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    router.get('*', (req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      try {
        let html = fs.readFileSync(indexPath, 'utf-8');
        const og = buildDynamicOgMeta(req);
        const canonicalOrigin = (() => {
          try {
            return new URL(og.url).origin;
          } catch {
            return '';
          }
        })();
        const structuredDataJson = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': og.type === 'profile' ? 'ProfilePage' : og.type.startsWith('video') ? 'VideoObject' : 'WebSite',
          name: og.title,
          description: og.description,
          url: og.url,
          image: og.image,
          inLanguage: ['ar', 'en'],
          ...(canonicalOrigin
            ? {
                potentialAction: {
                  '@type': 'SearchAction',
                  target: `${canonicalOrigin}/?q={search_term_string}`,
                  'query-input': 'required name=search_term_string',
                },
              }
            : {}),
        }).replace(/</g, '\\u003c');
        const ogTags = `
      <link rel="canonical" href="${escapeHtmlAttr(og.url)}" />
      <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
      <meta property="og:site_name" content="LM" />
      <meta property="og:type" content="${escapeHtmlAttr(og.type)}" />
      <meta property="og:title" content="${escapeHtmlAttr(og.title)}" />
      <meta property="og:description" content="${escapeHtmlAttr(og.description)}" />
      <meta property="og:image" content="${escapeHtmlAttr(og.image)}" />
      <meta property="og:image:secure_url" content="${escapeHtmlAttr(og.image)}" />
      <meta property="og:image:width" content="512" />
      <meta property="og:image:height" content="512" />${
        og.video
          ? `\n    <meta property="og:video" content="${escapeHtmlAttr(og.video)}" />\n    <meta property="og:video:secure_url" content="${escapeHtmlAttr(og.video)}" />\n    <meta property="og:video:type" content="video/mp4" />`
          : ''
      }
      <meta property="og:url" content="${escapeHtmlAttr(og.url)}" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content="${escapeHtmlAttr(og.title)}" />
      <meta name="twitter:description" content="${escapeHtmlAttr(og.description)}" />
      <meta name="twitter:image" content="${escapeHtmlAttr(og.image)}" />
      <script type="application/ld+json">${structuredDataJson}</script>`;
        html = html
          .replace(/<title>.*?<\/title>/i, `<title>${escapeHtmlAttr(og.title)}</title>`)
          .replace(/<meta name="description" content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escapeHtmlAttr(og.description)}" />`)
          .replace('</head>', `${ogTags}\n  </head>`);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
        if (acceptsGzip) {
          const gz = zlib.gzipSync(Buffer.from(html, 'utf8'), { level: 6 });
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(gz.length));
          if (req.method === 'HEAD') return res.status(200).end();
          return res.status(200).end(gz);
        }
        if (req.method === 'HEAD') return res.status(200).end();
        res.send(html);
      } catch {
        res.sendFile(indexPath);
      }
    });
  }

  return router;
}
