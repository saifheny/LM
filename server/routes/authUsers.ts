import crypto from 'node:crypto';
import express, { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { db, mapUserRow } from '../db.ts';
import { provisionAiCompanionForUser } from '../aiAgentEngine.ts';
import { liveEngine } from '../liveEngine.ts';
import { LICENSED_MUSIC_LIBRARY, recordUserInteraction } from '../recommendEngine.ts';
import type { CountryCode, UserProfile } from '../types.ts';
import { validateOfficialProfileWebsite } from '../../src/lib/safeExternalUrl.ts';
import {
  extractDeviceId,
  extractRequestToken,
  hashPassword,
  isHashedPassword,
  verifyPassword,
  verifySessionToken,
  clearSessionCookie,
  signSessionToken,
  setSessionCookie,
} from '../authSecurity.ts';
import { computeSensitiveReportThreshold, isContentSensitive } from '../moderation.ts';
import { broadcast } from '../services/realtime.ts';
import {
  AuthenticatedRequest,
  requireAuthenticatedSession,
} from '../services/requestSecurity.ts';
import { searchPostIdsFts, searchUserIdsFts, searchVideoIdsFts } from '../ftsSearch.ts';
import {
  authLimiter,
  capHashtagsInText,
  createNotification,
  getActiveStoryUserSet,
  getMutualFollowSet,
  getReportCountsMap,
  getUserOrNull,
  isUserBlockedBy,
  loadFeedPreviewCommentsMap,
  loadQuotedPostMap,
} from '../services/common.ts';

export function createAuthUsersRouter(): Router {
  const router = Router();

  const RESERVED_HANDLES = new Set([
    'admin', 'administrator', 'root', 'system', 'support', 'help',
    'lm', 'lm_ai', 'ai', 'mod', 'moderator', 'staff', 'official',
    'security', 'api', 'null', 'undefined', 'me', 'profile', 'settings',
    'live', 'chat', 'social', 'videos', 'pulse',
  ]);
  const USERNAME_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
  const DISPLAY_NAME_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

  function parseUtcTimestampMs(raw?: string | null): number {
    if (!raw) return 0;
    const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
  }

  function normalizeCandidateHandle(raw: string): string {
    return String(raw || '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 24);
  }

  function isHandleTaken(handle: string, excludeUserId?: string): boolean {
    const row = excludeUserId
      ? db.prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id != ?').get(handle, excludeUserId)
      : db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(handle);
    return Boolean(row);
  }

  function buildAvailableHandleSuggestions(seedRaw: string, excludeUserId?: string): string[] {
    const asciiSeed = String(seedRaw || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 15);
    const stem = asciiSeed.length >= 3 && /[a-z]/.test(asciiSeed) ? asciiSeed : 'lm_member';
    const candidates = [
      stem,
      `${stem}_lm`,
      `${stem}_2026`,
      `${stem}_${Math.floor(100 + Math.random() * 899)}`,
      `${stem}_pro`,
      `eg_${stem.slice(0, 14)}_${Math.floor(10 + Math.random() * 89)}`,
      `user_${Math.floor(10000 + Math.random() * 89999)}`,
    ].map(c => normalizeCandidateHandle(c));

    const valid: string[] = [];
    const seen = new Set<string>();
    for (const c of candidates) {
      if (c.length < 3 || !/[a-z]/.test(c) || RESERVED_HANDLES.has(c) || seen.has(c)) continue;
      seen.add(c);
      if (!isHandleTaken(c, excludeUserId)) {
        valid.push(c);
      }
      if (valid.length >= 4) break;
    }
    return valid;
  }

  function inspectHandleAvailability(
    rawUsername: string,
    excludeUserId?: string,
    suggestionSeed?: string
  ): {
    available: boolean;
    normalized: string;
    statusCode: number;
    reason?: string;
    suggestions: string[];
  } {
    const normalized = normalizeCandidateHandle(rawUsername);
    const suggestions = buildAvailableHandleSuggestions(suggestionSeed || normalized || 'lm_member', excludeUserId);
    if (normalized.length < 3 || normalized.length > 24) {
      return {
        available: false,
        normalized,
        statusCode: 400,
        reason: 'المعرف يجب أن يكون من 3 إلى 24 حرفًا بالإنجليزية أو الأرقام أو (_).',
        suggestions,
      };
    }
    if (!/[a-z]/.test(normalized)) {
      return {
        available: false,
        normalized,
        statusCode: 400,
        reason: 'المعرف يجب أن يحتوي على حرف إنجليزي واحد على الأقل.',
        suggestions,
      };
    }
    if (RESERVED_HANDLES.has(normalized)) {
      return {
        available: false,
        normalized,
        statusCode: 400,
        reason: 'هذا المعرف محجوز لإدارة المنصة ولا يمكن اختياره.',
        suggestions,
      };
    }
    if (isHandleTaken(normalized, excludeUserId)) {
      return {
        available: false,
        normalized,
        statusCode: 409,
        reason: 'هذا المعرف محجوز لشخص آخر بالفعل — لا يمكن تكراره، يرجى اختيار معرف آخر.',
        suggestions,
      };
    }
    return { available: true, normalized, statusCode: 200, suggestions };
  }

  function resolveVerifiedViewerId(req: express.Request): string {
    const token = extractRequestToken(req);
    const verified = verifySessionToken(token);
    return verified?.userId || '';
  }

  function sanitizeUserForViewer(user: UserProfile, viewerId?: string): UserProfile {
    if (user.locationVisibility === 'private' && (!viewerId || viewerId !== user.id)) {
      return { ...user, location: '' };
    }
    return user;
  }

  // ============================================================
  // AUTH, DEVICE-BOUND IDENTITY & ANTI-IMPERSONATION SECURITY
  // ============================================================
  function getClientIp(req: express.Request): string {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return (fwd || req.ip || req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '').slice(0, 64);
  }

  function parseDeviceProfileHeader(req: express.Request): {
    deviceName: string;
    platform: string;
    browser: string;
    screenInfo: string;
    timezone: string;
    userAgent: string;
  } {
    const ua = String(req.headers['user-agent'] || '').slice(0, 220);
    let platform = /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/i.test(ua)
        ? 'iOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : /Macintosh|Mac OS/i.test(ua)
            ? 'macOS'
            : /Linux/i.test(ua)
              ? 'Linux'
              : 'Web';
    let browser = /Edg\//i.test(ua)
      ? 'Edge'
      : /OPR\//i.test(ua)
        ? 'Opera'
        : /Chrome\//i.test(ua)
          ? 'Chrome'
          : /Safari\//i.test(ua)
            ? 'Safari'
            : /Firefox\//i.test(ua)
              ? 'Firefox'
              : 'Browser';
    let screenInfo = '';
    let timezone = '';
    try {
      const raw = String(req.headers['x-lm-device-profile'] || '');
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        if (parsed.platform) platform = String(parsed.platform).slice(0, 32);
        if (parsed.browser) browser = String(parsed.browser).slice(0, 32);
        if (parsed.screen) screenInfo = String(parsed.screen).slice(0, 32);
        if (parsed.tz) timezone = String(parsed.tz).slice(0, 48);
      }
    } catch {
      // ignore malformed header
    }
    return {
      deviceName: `${platform} · ${browser}`,
      platform,
      browser,
      screenInfo,
      timezone,
      userAgent: ua,
    };
  }

  function bindDeviceToUser(req: express.Request, res: express.Response, userId: string): string {
    const deviceId = extractDeviceId(req) || `dev_${crypto.randomBytes(12).toString('hex')}`;
    const info = parseDeviceProfileHeader(req);
    const ip = getClientIp(req);

    // Deactivate any other account previously marked active on this exact physical device
    db.prepare('UPDATE user_devices SET is_active = 0 WHERE device_id = ? AND user_id != ?').run(deviceId, userId);

    db.prepare(`
      INSERT INTO user_devices (device_id, user_id, device_name, platform, browser, screen_info, timezone, last_ip, user_agent, is_active, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
      ON CONFLICT(device_id, user_id) DO UPDATE SET
        device_name = excluded.device_name,
        platform = excluded.platform,
        browser = excluded.browser,
        screen_info = excluded.screen_info,
        timezone = excluded.timezone,
        last_ip = excluded.last_ip,
        user_agent = excluded.user_agent,
        is_active = 1,
        last_seen_at = datetime('now')
    `).run(deviceId, userId, info.deviceName, info.platform, info.browser, info.screenInfo, info.timezone, ip, info.userAgent);

    const token = signSessionToken(userId);
    setSessionCookie(res, token, deviceId);
    return token;
  }

  router.get('/api/auth/users', (req, res) => {
    const verifiedViewerId = resolveVerifiedViewerId(req);
    const rows = db.prepare('SELECT * FROM users ORDER BY followers_count DESC LIMIT 120').all() as Array<Record<string, unknown>>;
    res.json({ ok: true, users: rows.map(r => sanitizeUserForViewer(mapUserRow(r), verifiedViewerId)) });
  });

  router.get('/api/auth/me', (req, res) => {
    const deviceId = extractDeviceId(req);
    const token = extractRequestToken(req);
    const verified = verifySessionToken(token);

    if (verified) {
      const user = getUserOrNull(verified.userId);
      if (user) {
        if (deviceId) {
          const info = parseDeviceProfileHeader(req);
          const ip = getClientIp(req);
          db.prepare(`
            INSERT INTO user_devices (device_id, user_id, device_name, platform, browser, screen_info, timezone, last_ip, user_agent, is_active, last_seen_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
            ON CONFLICT(device_id, user_id) DO UPDATE SET
              last_ip = excluded.last_ip,
              last_seen_at = datetime('now'),
              is_active = 1
          `).run(deviceId, user.id, info.deviceName, info.platform, info.browser, info.screenInfo, info.timezone, ip, info.userAgent);
        }
        return res.json({ ok: true, user, deviceBound: Boolean(deviceId) });
      }
    }

    // Seamless Device-Bound Auto-Login: If user's device is already bound & active, resume automatically (ZERO re-typing!)
    if (deviceId) {
      const bound = db
        .prepare('SELECT user_id FROM user_devices WHERE device_id = ? AND is_active = 1 ORDER BY last_seen_at DESC LIMIT 1')
        .get(deviceId) as { user_id: string } | undefined;
      if (bound?.user_id) {
        const user = getUserOrNull(bound.user_id);
        if (user) {
          const freshToken = bindDeviceToUser(req, res, user.id);
          return res.json({ ok: true, user, token: freshToken, autoResumed: true, deviceBound: true });
        }
      }
    }

    return res.json({ ok: true, user: null });
  });

  // Returns ONLY accounts previously created/signed-in on THIS exact physical device (ZERO exposure of other people's accounts!)
  router.get('/api/auth/device-accounts', (req, res) => {
    const deviceId = extractDeviceId(req);
    if (!deviceId) return res.json({ ok: true, accounts: [] });
    const rows = db
      .prepare(`
        SELECT u.*, d.last_seen_at
        FROM user_devices d
        JOIN users u ON d.user_id = u.id
        WHERE d.device_id = ?
        ORDER BY d.last_seen_at DESC
        LIMIT 4
      `)
      .all(deviceId) as Array<Record<string, unknown>>;
    return res.json({ ok: true, accounts: rows.map(mapUserRow) });
  });

  // Resume ONLY an account cryptographically verified to belong to THIS exact physical device
  router.post('/api/auth/device-resume', authLimiter, (req, res) => {
    const deviceId = extractDeviceId(req);
    const { userId } = req.body as { userId?: string };
    if (!deviceId || !userId) {
      return res.status(403).json({ ok: false, error: 'هذا الجهاز غير مرتبط بهذا الحساب.' });
    }
    const bound = db
      .prepare('SELECT 1 FROM user_devices WHERE device_id = ? AND user_id = ?')
      .get(deviceId, userId);
    if (!bound) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك الدخول لحساب غير مرتبط بجهازك.' });
    }
    const user = getUserOrNull(userId);
    if (!user) return res.status(404).json({ ok: false, error: 'الحساب غير موجود.' });
    const token = bindDeviceToUser(req, res, user.id);
    return res.json({ ok: true, user, token });
  });

  // List trusted devices for the currently signed-in account
  router.get('/api/auth/devices', (req, res) => {
    const token = extractRequestToken(req);
    const verified = verifySessionToken(token);
    if (!verified) return res.status(401).json({ ok: false, error: 'غير مصرح.' });
    const currentDeviceId = extractDeviceId(req);
    const rows = db
      .prepare('SELECT device_id, device_name, platform, browser, screen_info, timezone, last_ip, is_active, created_at, last_seen_at FROM user_devices WHERE user_id = ? ORDER BY last_seen_at DESC')
      .all(verified.userId) as Array<Record<string, unknown>>;
    res.json({
      ok: true,
      devices: rows.map(r => ({
        deviceId: String(r.device_id),
        deviceName: String(r.device_name || 'Unknown Device'),
        platform: String(r.platform || ''),
        browser: String(r.browser || ''),
        screenInfo: String(r.screen_info || ''),
        timezone: String(r.timezone || ''),
        lastIp: String(r.last_ip || ''),
        isActive: Boolean(r.is_active),
        isCurrent: Boolean(currentDeviceId && String(r.device_id) === currentDeviceId),
        createdAt: String(r.created_at || ''),
        lastSeenAt: String(r.last_seen_at || ''),
      })),
    });
  });

  // Optional: Let quick-registered users set a personal password to log in from another device
  router.post('/api/auth/set-password', authLimiter, (req, res) => {
    const token = extractRequestToken(req);
    const verified = verifySessionToken(token);
    if (!verified) return res.status(401).json({ ok: false, error: 'يجب تسجيل الدخول أولًا.' });
    const { password } = req.body as { password?: string };
    const clean = String(password || '').trim();
    if (clean.length < 4) return res.status(400).json({ ok: false, error: 'كلمة المرور 4 أحرف على الأقل.' });
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(clean), verified.userId);
    res.json({ ok: true });
  });

  router.post('/api/auth/logout', (req, res) => {
    const deviceId = extractDeviceId(req);
    if (deviceId) {
      db.prepare('UPDATE user_devices SET is_active = 0 WHERE device_id = ?').run(deviceId);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.post('/api/auth/login', authLimiter, (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username) return res.status(400).json({ ok: false, error: 'Enter your username.' });
    const clean = username.trim().replace(/^@/, '').toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(clean) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'Account not found.' });
    const storedPassword = String(row.password || '');
    // STRICT anti-impersonation check: password is ALWAYS required (ZERO empty-password bypass!)
    if (!password || !verifyPassword(password, storedPassword)) {
      return res.status(401).json({ ok: false, error: 'Incorrect password.' });
    }
    // Transparently upgrade legacy plaintext passwords to Scrypt hash on successful login!
    if (!isHashedPassword(storedPassword)) {
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(password), String(row.id));
    }
    const user = mapUserRow(row);
    const token = bindDeviceToUser(req, res, user.id);
    res.json({ ok: true, user, token });
  });

  router.post('/api/auth/register', authLimiter, (req, res) => {
    const { username, displayName, password, country, aiConsentAccepted, mediaReuseConsent } = req.body as {
      username?: string;
      displayName?: string;
      password?: string;
      country?: CountryCode;
      aiConsentAccepted?: boolean;
      mediaReuseConsent?: boolean;
    };
    if (mediaReuseConsent === false) {
      return res.status(400).json({ ok: false, error: 'يجب الموافقة على شروط استخدام الصور والمحتوى داخل المنصة لإتمام التسجيل.' });
    }
    if (!username || !displayName) return res.status(400).json({ ok: false, error: 'الاسم واسم المستخدم مطلوبان.' });
    const cleanDisplayName = displayName.trim().replace(/\s+/g, ' ');
    const displayWords = cleanDisplayName.split(' ').filter(Boolean);
    if (displayWords.length === 0 || displayWords.length > 3) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى للاسم الظاهر هو 3 أسماء فقط.' });
    }
    if (cleanDisplayName.length > 48) {
      return res.status(400).json({ ok: false, error: 'الاسم طويل جداً (الحد الأقصى 48 حرفًا).' });
    }
    const handleCheck = inspectHandleAvailability(username, undefined, cleanDisplayName);
    if (!handleCheck.available) {
      return res.status(handleCheck.statusCode).json({
        ok: false,
        error: handleCheck.reason || 'المعرف غير صالح أو مستخدم بالفعل.',
        suggestions: handleCheck.suggestions,
      });
    }
    const cleanUser = handleCheck.normalized;

    const id = `u_${uuid().slice(0, 8)}`;
    const initials = displayWords.slice(0, 2).map(p => p[0]).join('') || 'LM';
    const hashedPw = hashPassword((password || '123456').trim() || '123456');
    const aiConsentFlag = aiConsentAccepted === false ? 0 : 1;
    const mediaReuseFlag = 1;

    db.prepare(`
      INSERT INTO users (id, username, password, display_name, display_name_en, bio, avatar_color, avatar_initials, country, demo_balance_egp, ai_consent_accepted, media_reuse_consent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, cleanUser, hashedPw, cleanDisplayName, cleanDisplayName, 'عضو في LM', '#27272A', initials, country || 'EG', 10000, aiConsentFlag, mediaReuseFlag);

    const aiCompanion = aiConsentFlag ? provisionAiCompanionForUser(id, cleanDisplayName) : null;
    const user = getUserOrNull(id);
    const token = bindDeviceToUser(req, res, id);
    res.json({ ok: true, user, token, aiCompanion });
  });

  function randomAlphaNum(len: number): string {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  // Frictionless Name-Only Registration (Strict 3-word max, bound permanently to THIS device!)
  router.post('/api/auth/quick-register', authLimiter, (req, res) => {
    const { displayName, country, aiConsentAccepted, mediaReuseConsent } = req.body as {
      displayName?: string;
      country?: CountryCode;
      aiConsentAccepted?: boolean;
      mediaReuseConsent?: boolean;
    };
    if (mediaReuseConsent === false) {
      return res.status(400).json({ ok: false, error: 'يرجى الموافقة على شرط استخدام الصور والمحتوى داخل المنصة للمتابعة.' });
    }
    const cleanName = String(displayName || '').trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      return res.status(400).json({ ok: false, error: 'Please enter your name.' });
    }
    if (cleanName.length > 48) {
      return res.status(400).json({ ok: false, error: 'Name is too long.' });
    }
    const words = cleanName.split(' ').filter(Boolean);
    if (words.length > 3) {
      return res.status(400).json({ ok: false, error: 'Maximum 3 words allowed.' });
    }

    const asciiBase = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 12);
    let cleanUser = asciiBase.length >= 3 ? `${asciiBase}_${randomAlphaNum(4)}` : `lm_${randomAlphaNum(7)}`;
    while (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(cleanUser)) {
      cleanUser = `lm_${randomAlphaNum(8)}`;
    }

    const id = `u_${uuid().slice(0, 8)}`;
    const initials = words.slice(0, 2).map(w => w[0]).join('') || 'LM';
    const hashedPw = hashPassword(uuid());
    const aiConsentFlag = aiConsentAccepted === false ? 0 : 1;
    const mediaReuseFlag = 1;

    db.prepare(`
      INSERT INTO users (id, username, password, display_name, display_name_en, bio, avatar_color, avatar_initials, avatar_url, country, demo_balance_egp, ai_consent_accepted, media_reuse_consent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, cleanUser, hashedPw, cleanName, cleanName, 'عضو جديد في منصة LM', '#27272A', initials, 'lm:neutral', country || 'EG', 10000, aiConsentFlag, mediaReuseFlag);

    const aiCompanion = aiConsentFlag ? provisionAiCompanionForUser(id, cleanName) : null;
    const user = getUserOrNull(id);
    const token = bindDeviceToUser(req, res, id);
    res.json({ ok: true, user, token, aiCompanion });
  });

  // TikTok-Style Instant Guest / Trial Account (Bound permanently to THIS device so guest stays signed in!)
  router.post('/api/auth/guest', authLimiter, (req, res) => {
    const { aiConsentAccepted, mediaReuseConsent } = (req.body || {}) as {
      aiConsentAccepted?: boolean;
      mediaReuseConsent?: boolean;
    };
    if (mediaReuseConsent === false) {
      return res.status(400).json({ ok: false, error: 'يرجى الموافقة على شرط استخدام الصور والمحتوى داخل المنصة للمتابعة.' });
    }
    let guestHandle = `user_${randomAlphaNum(8)}`;
    while (db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(guestHandle)) {
      guestHandle = `user_${randomAlphaNum(9)}`;
    }
    const id = `u_g_${uuid().slice(0, 7)}`;
    const hashedPw = hashPassword(uuid());
    const aiConsentFlag = aiConsentAccepted === false ? 0 : 1;
    const mediaReuseFlag = 1;

    db.prepare(`
      INSERT INTO users (id, username, password, display_name, display_name_en, bio, avatar_color, avatar_initials, avatar_url, country, demo_balance_egp, ai_consent_accepted, media_reuse_consent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, guestHandle, hashedPw, guestHandle, guestHandle, 'حساب تجريبي على منصة LM', '#27272A', 'LM', 'lm:neutral', 'EG', 10000, aiConsentFlag, mediaReuseFlag);

    const existingPersonaCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_ai_account = 1').get() as { c: number }).c;
    const aiCompanion = aiConsentFlag && existingPersonaCount < 16 ? provisionAiCompanionForUser(id, guestHandle) : null;
    const user = getUserOrNull(id);
    const token = bindDeviceToUser(req, res, id);
    res.json({ ok: true, user, token, isGuest: true, aiCompanion });
  });

  router.get('/api/users/check-username', (req, res) => {
    const raw = String(req.query.username || '');
    const excludeUserId = req.query.excludeUserId ? String(req.query.excludeUserId) : undefined;
    const displaySeed = req.query.displayName ? String(req.query.displayName) : undefined;
    const check = inspectHandleAvailability(raw, excludeUserId, displaySeed);
    res.json({
      ok: true,
      available: check.available,
      normalized: check.normalized,
      reason: check.reason || null,
      suggestions: check.suggestions,
    });
  });

  router.get('/api/users/by-username/:username', (req, res) => {
    const handle = String(req.params.username || '').replace(/^@/, '').trim().toLowerCase();
    if (!handle) return res.status(400).json({ ok: false, error: 'اسم المستخدم مطلوب.' });
    const row = db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(handle) as Record<string, unknown> | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    res.json({ ok: true, user: sanitizeUserForViewer(mapUserRow(row), resolveVerifiedViewerId(req)) });
  });

  router.get('/api/users/:id', (req, res) => {
    const user = getUserOrNull(req.params.id);
    if (!user) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    res.json({ ok: true, user: sanitizeUserForViewer(user, resolveVerifiedViewerId(req)) });
  });


  router.get('/api/users/:id/blocks', (req, res) => {
    const rows = db.prepare(`
      SELECT u.id, u.username, u.display_name, u.avatar_color, u.avatar_initials, u.avatar_url, b.created_at
      FROM user_blocks b
      JOIN users u ON b.blocked_id = u.id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC
    `).all(req.params.id) as Array<Record<string, unknown>>;
    res.json({
      ok: true,
      blockedUsers: rows.map(r => ({
        id: String(r.id),
        username: String(r.username || ''),
        displayName: String(r.display_name || 'مستخدم'),
        avatarColor: String(r.avatar_color || '#27272A'),
        avatarInitials: String(r.avatar_initials || 'LM'),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        createdAt: String(r.created_at || ''),
      })),
    });
  });

  router.post('/api/users/:id/block', (req, res) => {
    const targetId = req.params.id;
    const { blockerId } = req.body as { blockerId?: string };
    if (!blockerId || !targetId || blockerId === targetId) {
      return res.status(400).json({ ok: false, error: 'طلب حظر غير صالح.' });
    }
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(blockerId, targetId);
    db.prepare('DELETE FROM user_follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)').run(
      blockerId,
      targetId,
      targetId,
      blockerId
    );
    // Immediately ban user from all active live broadcasts hosted by blockerId
    const hostRooms = db.prepare('SELECT id FROM live_rooms WHERE host_id = ? AND is_active = 1').all(blockerId) as Array<{ id: string }>;
    for (const hr of hostRooms) {
      liveEngine.moderate(hr.id, 'ban_user', { userId: targetId });
    }
    broadcast('live:user_blocked', { hostId: blockerId, blockedUserId: targetId });
    res.json({ ok: true, blocked: true });
  });

  router.delete('/api/users/:id/block', (req, res) => {
    const targetId = req.params.id;
    const blockerId = String(req.query.blockerId || '');
    if (!blockerId || !targetId) {
      return res.status(400).json({ ok: false, error: 'بيانات إلغاء الحظر غير مكتملة.' });
    }
    db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, targetId);
    const hostRooms = db.prepare('SELECT id FROM live_rooms WHERE host_id = ? AND is_active = 1').all(blockerId) as Array<{ id: string }>;
    for (const hr of hostRooms) {
      liveEngine.moderate(hr.id, 'unban_user', { userId: targetId });
    }
    res.json({ ok: true, blocked: false });
  });

  router.get('/api/users/:id/profile', (req, res) => {
    const targetId = req.params.id;
    const viewerId = String(req.query.viewerId || '');
    const user = getUserOrNull(targetId);
    if (!user) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    if (viewerId && isUserBlockedBy(targetId, viewerId)) {
      return res.status(403).json({
        ok: false,
        blocked: true,
        error: 'هذا الملف الشخصي غير متاح لك.',
      });
    }
    const blockedByMe = viewerId ? isUserBlockedBy(viewerId, targetId) : false;

    const isFollowing = viewerId
      ? Boolean(db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(viewerId, targetId))
      : false;
    const followsViewer = viewerId
      ? Boolean(db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(targetId, viewerId))
      : false;
    const isFriend = Boolean(isFollowing && followsViewer);

    const postRows = db.prepare(`
      SELECT p.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account, 0 as is_repost, p.rowid as sort_ord
      FROM posts p JOIN users u ON p.user_id = u.id
      WHERE p.user_id = ?
      UNION ALL
      SELECT p.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, u.is_ai_account, 1 as is_repost, (pr.rowid + 1000000) as sort_ord
      FROM post_reposts pr
      JOIN posts p ON pr.post_id = p.id
      JOIN users u ON p.user_id = u.id
      WHERE pr.user_id = ? AND p.user_id != ?
      ORDER BY sort_ord DESC
    `).all(targetId, targetId, targetId) as Array<Record<string, unknown>>;

    const viewerRepostSet = new Set(
      (viewerId
        ? (db.prepare('SELECT post_id FROM post_reposts WHERE user_id = ?').all(viewerId) as Array<{ post_id: string }>)
        : []
      ).map(r => r.post_id)
    );

    const profileQuotedMap = loadQuotedPostMap(postRows.map(r => String(r.quoted_post_id || '')));

    // Load real live reactions, viewer's reaction, saves, poll votes & preview comments for profile posts!
    const profilePostIds = Array.from(new Set(postRows.map(r => String(r.id))));
    const profilePreviewMap = loadFeedPreviewCommentsMap(profilePostIds, viewerId);
    const profileReactionsMap = new Map<string, Record<string, number>>();
    const profileMyReactionMap = new Map<string, string>();
    const profileSavedSet = new Set<string>();
    const profilePollVoteMap = new Map<string, string>();

    if (profilePostIds.length > 0) {
      const ph = profilePostIds.map(() => '?').join(',');
      const rxRows = db
        .prepare(`SELECT post_id, user_id, reaction FROM post_reactions WHERE post_id IN (${ph})`)
        .all(...profilePostIds) as Array<{ post_id: string; user_id: string; reaction: string }>;
      for (const rx of rxRows) {
        const bucket = profileReactionsMap.get(rx.post_id) || {};
        bucket[rx.reaction] = (bucket[rx.reaction] || 0) + 1;
        profileReactionsMap.set(rx.post_id, bucket);
        if (viewerId && rx.user_id === viewerId) profileMyReactionMap.set(rx.post_id, rx.reaction);
      }
      if (viewerId) {
        const sRows = db
          .prepare(`SELECT post_id FROM post_saves WHERE user_id = ? AND post_id IN (${ph})`)
          .all(viewerId, ...profilePostIds) as Array<{ post_id: string }>;
        for (const sr of sRows) profileSavedSet.add(sr.post_id);

        const pvRows = db
          .prepare(`SELECT post_id, option_id FROM post_poll_votes WHERE user_id = ? AND post_id IN (${ph})`)
          .all(viewerId, ...profilePostIds) as Array<{ post_id: string; option_id: string }>;
        for (const pvr of pvRows) profilePollVoteMap.set(pvr.post_id, pvr.option_id);
      }
    }

    const posts = postRows.map(r => {
      let mediaUrls: string[] = [];
      try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
      if (mediaUrls.length === 0 && r.media_url) mediaUrls = [String(r.media_url)];
      let poll = null;
      if (r.poll_json) {
        try {
          const parsed = JSON.parse(String(r.poll_json));
          poll = { ...parsed, votedOptionId: profilePollVoteMap.get(String(r.id)) || null };
        } catch {
          poll = null;
        }
      }
      const isRepost = Number(r.is_repost || 0) === 1;
      const quotedId = r.quoted_post_id ? String(r.quoted_post_id) : '';
      const pid = String(r.id);
      const rxBucket = profileReactionsMap.get(pid) || {};
      const myRx = profileMyReactionMap.get(pid) || null;
      const rxTotal = Object.values(rxBucket).reduce((a, b) => a + b, 0);
      const baseScore = Number(r.score ?? r.likes_count ?? 0);
      return {
        id: pid,
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
        isAiAccount: Boolean(r.is_ai_account),
        topic: r.topic || 'عام',
        content: r.content,
        mediaUrl: r.media_url,
        mediaUrls,
        mediaSummary: r.media_summary ? String(r.media_summary) : null,
        musicUrl: r.music_url ? String(r.music_url) : null,
        musicTitle: r.music_title ? String(r.music_title) : null,
        musicTranscript: r.music_transcript ? String(r.music_transcript) : null,
        stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
        stickerAudioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
        location: r.location || 'القاهرة',
        poll,
        score: Math.max(baseScore, rxTotal),
        myVote: myRx ? 1 : 0,
        reactions: rxBucket,
        myReaction: myRx,
        likesCount: Math.max(Number(r.likes_count || 0), rxTotal),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
        likedByMe: Boolean(myRx),
        savedByMe: profileSavedSet.has(pid),
        repostedByMe: viewerRepostSet.has(pid),
        repostedBy: isRepost
          ? { userId: user.id, displayName: user.displayName, username: user.username }
          : null,
        quotedPost: quotedId ? profileQuotedMap.get(quotedId) || null : null,
        previewComments: profilePreviewMap.get(pid) || [],
        isEdited: Boolean(r.is_edited),
        isSensitive: Boolean(Number(r.auto_sensitive || 0) === 1),
        createdAt: r.created_at,
      };
    });

    const videoRows = db.prepare(`
      SELECT v.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified
      FROM short_videos v JOIN users u ON v.user_id = u.id
      WHERE v.user_id = ? ORDER BY v.rowid DESC
    `).all(targetId) as Array<Record<string, unknown>>;

    const videos = videoRows.map(r => ({
      id: r.id,
      userId: r.user_id,
      displayName: r.display_name,
      username: r.username,
      avatarColor: r.avatar_color,
      avatarInitials: r.avatar_initials,
      avatarUrl: r.avatar_url,
      verified: Boolean(r.verified),
      title: r.title,
      description: r.description,
      tags: r.tags,
      audioTitle: r.audio_title || 'الصوت الأصلي',
      audioUrl: r.audio_url || null,
      videoUrl: r.video_url,
      posterUrl: r.poster_url,
      scenePreset: r.scene_preset,
      orientation: String(r.orientation || 'portrait') === 'landscape' ? 'landscape' : 'portrait',
      durationSec: Number(r.duration_sec),
      likesCount: Number(r.likes_count),
      commentsCount: Number(r.comments_count),
      savesCount: Number(r.saves_count),
      sharesCount: Number(r.shares_count || 0),
      viewsCount: Number(r.views_count),
      likedByMe: false,
      savedByMe: false,
      isSensitive: Boolean(Number(r.auto_sensitive || 0) === 1),
      createdAt: r.created_at,
    }));

    const savedRows = db.prepare(`
      SELECT v.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified
      FROM video_saves vs
      JOIN short_videos v ON vs.video_id = v.id
      JOIN users u ON v.user_id = u.id
      WHERE vs.user_id = ? ORDER BY vs.rowid DESC
    `).all(targetId) as Array<Record<string, unknown>>;

    const savedVideos = savedRows.map(r => ({
      id: r.id,
      userId: r.user_id,
      displayName: r.display_name,
      username: r.username,
      avatarColor: r.avatar_color,
      avatarInitials: r.avatar_initials,
      avatarUrl: r.avatar_url,
      verified: Boolean(r.verified),
      title: r.title,
      description: r.description,
      tags: r.tags,
      audioTitle: r.audio_title || 'الصوت الأصلي',
      audioUrl: r.audio_url || null,
      videoUrl: r.video_url,
      posterUrl: r.poster_url,
      scenePreset: r.scene_preset,
      orientation: String(r.orientation || 'portrait') === 'landscape' ? 'landscape' : 'portrait',
      durationSec: Number(r.duration_sec),
      likesCount: Number(r.likes_count),
      commentsCount: Number(r.comments_count),
      savesCount: Number(r.saves_count),
      sharesCount: Number(r.shares_count || 0),
      viewsCount: Number(r.views_count),
      likedByMe: false,
      savedByMe: true,
      isSensitive: Boolean(Number(r.auto_sensitive || 0) === 1),
      createdAt: r.created_at,
    }));

    const savedPostRows = db.prepare(`
      SELECT p.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified
      FROM post_saves ps
      JOIN posts p ON ps.post_id = p.id
      JOIN users u ON p.user_id = u.id
      WHERE ps.user_id = ? ORDER BY ps.rowid DESC
    `).all(targetId) as Array<Record<string, unknown>>;

    const savedPosts = savedPostRows.map(r => {
      let mediaUrls: string[] = [];
      try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
      if (mediaUrls.length === 0 && r.media_url) mediaUrls = [String(r.media_url)];
      return {
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
        topic: r.topic || 'عام',
        content: r.content,
        mediaUrl: r.media_url,
        mediaUrls,
        location: r.location || 'القاهرة',
        poll: null,
        score: Number(r.score ?? r.likes_count ?? 0),
        myVote: 0,
        reactions: {},
        myReaction: null,
        likesCount: Number(r.likes_count || 0),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
        likedByMe: false,
        savedByMe: true,
        isEdited: Boolean(r.is_edited),
        isSensitive: Boolean(Number(r.auto_sensitive || 0) === 1),
        createdAt: r.created_at,
      };
    });

    const likedPostRows = db.prepare(`
      SELECT p.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url, u.verified, pr.reaction as my_rx
      FROM post_reactions pr
      JOIN posts p ON pr.post_id = p.id
      JOIN users u ON p.user_id = u.id
      WHERE pr.user_id = ? ORDER BY pr.rowid DESC LIMIT 50
    `).all(targetId) as Array<Record<string, unknown>>;

    const likedPosts = likedPostRows.map(r => {
      let mediaUrls: string[] = [];
      try { mediaUrls = JSON.parse(String(r.media_urls_json || '[]')); } catch { mediaUrls = []; }
      if (mediaUrls.length === 0 && r.media_url) mediaUrls = [String(r.media_url)];
      return {
        id: r.id,
        userId: r.user_id,
        displayName: r.display_name,
        username: r.username,
        avatarColor: r.avatar_color,
        avatarInitials: r.avatar_initials,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
        isAiAccount: Boolean(r.is_ai_account),
        topic: r.topic || 'عام',
        content: r.content,
        mediaUrl: r.media_url,
        mediaUrls,
        mediaSummary: r.media_summary ? String(r.media_summary) : null,
        musicUrl: r.music_url ? String(r.music_url) : null,
        musicTitle: r.music_title ? String(r.music_title) : null,
        musicTranscript: r.music_transcript ? String(r.music_transcript) : null,
        stickerUrl: r.sticker_url ? String(r.sticker_url) : null,
        stickerAudioUrl: r.sticker_audio_url ? String(r.sticker_audio_url) : null,
        location: r.location || 'القاهرة',
        poll: null,
        score: Number(r.score ?? r.likes_count ?? 0),
        myVote: 1,
        reactions: {},
        myReaction: String(r.my_rx || 'love'),
        likesCount: Number(r.likes_count || 0),
        commentsCount: Number(r.comments_count || 0),
        sharesCount: Number(r.shares_count || 0),
        likedByMe: true,
        savedByMe: false,
        previewComments: [],
        isEdited: Boolean(r.is_edited),
        isSensitive: Boolean(Number(r.auto_sensitive || 0) === 1),
        createdAt: r.created_at,
      };
    });

    // Hoist user's pinned post cleanly to #1 on their Profile!
    const sortedPosts = user.pinnedPostId
      ? [...posts.filter((p: Record<string, unknown>) => p.id === user.pinnedPostId && !p.repostedBy), ...posts.filter((p: Record<string, unknown>) => !(p.id === user.pinnedPostId && !p.repostedBy))]
      : posts;

    const verifiedViewerId = resolveVerifiedViewerId(req);

    const followersList = (db.prepare(`
      SELECT u.* FROM user_follows f JOIN users u ON f.follower_id = u.id
      WHERE f.following_id = ? LIMIT 40
    `).all(targetId) as Array<Record<string, unknown>>).map(r => sanitizeUserForViewer(mapUserRow(r), verifiedViewerId));

    const followingList = (db.prepare(`
      SELECT u.* FROM user_follows f JOIN users u ON f.following_id = u.id
      WHERE f.follower_id = ? LIMIT 40
    `).all(targetId) as Array<Record<string, unknown>>).map(r => sanitizeUserForViewer(mapUserRow(r), verifiedViewerId));

    const hasActiveStory = getActiveStoryUserSet().has(targetId);
    const hideOwnerLocation = user.locationVisibility === 'private' && verifiedViewerId !== targetId;
    const safeUser = sanitizeUserForViewer(user, verifiedViewerId);
    const safeSortedPosts = hideOwnerLocation
      ? sortedPosts.map(p => (p.userId === targetId ? { ...p, location: '' } : p))
      : sortedPosts;

    res.json({ ok: true, user: safeUser, isFollowing, followsViewer, isFriend, blockedByMe, hasActiveStory, posts: safeSortedPosts, videos, savedPosts, savedVideos, likedPosts, followersList, followingList });
  });

  router.post('/api/users/:id/pin-post', (req, res) => {
    const userId = req.params.id;
    const { postId } = req.body as { postId?: string | null };
    const u = getUserOrNull(userId);
    if (!u) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    const nextPin = postId && u.pinnedPostId !== postId ? postId : null;
    if (nextPin) {
      const owned = db.prepare('SELECT 1 FROM posts WHERE id = ? AND user_id = ?').get(nextPin, userId);
      if (!owned) return res.status(403).json({ ok: false, error: 'يمكنك تثبيت منشوراتك فقط.' });
    }
    db.prepare('UPDATE users SET pinned_post_id = ? WHERE id = ?').run(nextPin, userId);
    res.json({ ok: true, pinnedPostId: nextPin, user: getUserOrNull(userId) });
  });

  router.patch('/api/users/:id/privacy', (req, res) => {
    const userId = req.params.id;
    const { isPrivate, hideOnline } = req.body as { isPrivate?: boolean; hideOnline?: boolean };
    const u = getUserOrNull(userId);
    if (!u) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
    const nextPrivate = typeof isPrivate === 'boolean' ? (isPrivate ? 1 : 0) : (u.isPrivate ? 1 : 0);
    const nextHideOnline = typeof hideOnline === 'boolean' ? (hideOnline ? 1 : 0) : (u.hideOnline ? 1 : 0);
    db.prepare('UPDATE users SET is_private = ?, hide_online = ? WHERE id = ?').run(nextPrivate, nextHideOnline, userId);
    res.json({ ok: true, user: getUserOrNull(userId) });
  });

  router.patch('/api/users/:id', (req, res) => {
    const targetId = req.params.id;
    const { displayName, username, bio, avatarUrl, coverUrl, location, locationVisibility, website } = req.body as {
      displayName?: string;
      username?: string;
      bio?: string;
      avatarUrl?: string | null;
      coverUrl?: string | null;
      location?: string;
      locationVisibility?: 'public' | 'private';
      website?: string;
    };
    const existing = getUserOrNull(targetId);
    if (!existing) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    const rawNextName = (displayName ?? existing.displayName).trim().replace(/\s+/g, ' ');
    const nameWords = rawNextName.split(' ').filter(Boolean);
    if (nameWords.length === 0) {
      return res.status(400).json({ ok: false, error: 'الاسم مطلوب.' });
    }
    if (nameWords.length > 3) {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى للاسم هو 3 أسماء فقط.' });
    }
    if (rawNextName.length > 48) {
      return res.status(400).json({ ok: false, error: 'الاسم طويل جداً (الحد الأقصى 48 حرفًا).' });
    }

    const nameChanged = rawNextName !== existing.displayName;
    if (nameChanged && existing.lastNameChangedAt) {
      const elapsed = Date.now() - parseUtcTimestampMs(existing.lastNameChangedAt);
      if (elapsed >= 0 && elapsed < DISPLAY_NAME_COOLDOWN_MS) {
        const remDays = Math.max(1, Math.ceil((DISPLAY_NAME_COOLDOWN_MS - elapsed) / (24 * 60 * 60 * 1000)));
        return res.status(429).json({
          ok: false,
          code: 'NAME_COOLDOWN',
          error: `حمايةً للهوية، لا يمكن تغيير الاسم الظاهر باستمرار — يمكنك تغييره مجددًا بعد ${remDays} يوم.`,
        });
      }
    }

    let nextUsername = existing.username;
    let usernameChanged = false;
    if (username !== undefined) {
      const normalizedNext = normalizeCandidateHandle(username);
      if (normalizedNext !== existing.username.toLowerCase()) {
        if (existing.lastUsernameChangedAt) {
          const elapsed = Date.now() - parseUtcTimestampMs(existing.lastUsernameChangedAt);
          if (elapsed >= 0 && elapsed < USERNAME_COOLDOWN_MS) {
            const remDays = Math.max(1, Math.ceil((USERNAME_COOLDOWN_MS - elapsed) / (24 * 60 * 60 * 1000)));
            return res.status(429).json({
              ok: false,
              code: 'USERNAME_COOLDOWN',
              error: `حمايةً للهوية، لا يمكن تغيير المعرف باستمرار — يمكنك تغييره مجددًا بعد ${remDays} يوم.`,
            });
          }
        }
        const check = inspectHandleAvailability(username, targetId, rawNextName);
        if (!check.available) {
          return res.status(check.statusCode).json({
            ok: false,
            error: check.reason || 'المعرف محجوز لشخص آخر بالفعل — يرجى اختيار معرف مختلف.',
            suggestions: check.suggestions,
          });
        }
        nextUsername = check.normalized;
        usernameChanged = true;
      }
    }

    const nextName = rawNextName;
    const nextBio = (bio ?? existing.bio).trim();
    const nextAvatar = avatarUrl !== undefined ? avatarUrl : existing.avatarUrl;
    const nextCover = coverUrl !== undefined ? coverUrl : (existing.coverUrl ?? null);
    const nextLocation = (location ?? existing.location ?? '').trim().slice(0, 80);
    const nextLocationVisibility: 'public' | 'private' =
      locationVisibility === 'private'
        ? 'private'
        : locationVisibility === 'public'
        ? 'public'
        : existing.locationVisibility === 'private'
        ? 'private'
        : 'public';
    let nextWebsite = (existing.website ?? '').trim();
    if (typeof website === 'string') {
      const check = validateOfficialProfileWebsite(website);
      if (!check.ok) {
        return res.status(400).json({ ok: false, error: check.error || 'الرابط غير آمن أو غير رسمي.' });
      }
      nextWebsite = check.normalized;
    }
    const nextInitials =
      nameWords
        .slice(0, 2)
        .map(p => p[0])
        .join('') || existing.avatarInitials;

    try {
      db.prepare(`
        UPDATE users
        SET display_name = ?,
            username = ?,
            bio = ?,
            avatar_url = ?,
            cover_url = ?,
            location = ?,
            location_visibility = ?,
            website = ?,
            avatar_initials = ?,
            last_username_changed_at = CASE WHEN ? THEN datetime('now') ELSE last_username_changed_at END,
            last_name_changed_at = CASE WHEN ? THEN datetime('now') ELSE last_name_changed_at END
        WHERE id = ?
      `).run(
        nextName,
        nextUsername,
        nextBio,
        nextAvatar,
        nextCover,
        nextLocation,
        nextLocationVisibility,
        nextWebsite,
        nextInitials,
        usernameChanged ? 1 : 0,
        nameChanged ? 1 : 0,
        targetId
      );
    } catch {
      return res.status(409).json({
        ok: false,
        error: 'هذا المعرف محجوز لشخص آخر بالفعل — يرجى اختيار معرف مختلف.',
      });
    }

    // Keep DM conversation display names/avatars synced if user updated their profile
    db.prepare(`
      UPDATE conversations SET title = ?, avatar_url = ?
      WHERE type = 'dm' AND peer_user_id = ?
    `).run(nextName, nextAvatar, targetId);

    res.json({ ok: true, user: getUserOrNull(targetId) });
  });

  router.post('/api/users/:id/follow', (req, res) => {
    const targetId = req.params.id;
    const { followerId } = req.body as { followerId?: string };
    if (!followerId || followerId === targetId) {
      return res.status(400).json({ ok: false, error: 'عملية متابعة غير صالحة.' });
    }
    const target = getUserOrNull(targetId);
    if (!target) return res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });

    const exists = db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(followerId, targetId);
    let following = false;
    if (exists) {
      db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(followerId, targetId);
      db.prepare('UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE id = ?').run(targetId);
      db.prepare('UPDATE users SET following_count = MAX(0, following_count - 1) WHERE id = ?').run(followerId);
      following = false;
    } else {
      db.prepare('INSERT INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(followerId, targetId);
      db.prepare('UPDATE users SET followers_count = followers_count + 1 WHERE id = ?').run(targetId);
      db.prepare('UPDATE users SET following_count = following_count + 1 WHERE id = ?').run(followerId);
      following = true;
      recordUserInteraction({
        userId: followerId,
        targetType: 'user',
        targetId,
        authorId: targetId,
        text: `${target.displayName} ${target.bio || ''}`,
        action: 'follow',
        weight: 7,
      });
      createNotification({
        userId: targetId,
        actorId: followerId,
        type: 'follow',
        text: 'بدأ بمتابعتك الآن',
        refTab: 'profile',
        refId: followerId,
      });
    }

    const updated = getUserOrNull(targetId);
    res.json({ ok: true, following, followersCount: updated?.followersCount || 0 });
  });

  // ============================================================
  // SIMPLE REAL-TIME NOTIFICATIONS
  // ============================================================
  router.get('/api/notifications', (req, res) => {
    const verified = verifySessionToken(extractRequestToken(req));
    const requestedId = String(req.query.userId || '');
    if (verified && requestedId && requestedId !== verified.userId) {
      return res.status(403).json({ ok: false, error: 'لا يمكنك عرض إشعارات مستخدم آخر.' });
    }
    const userId = verified?.userId || requestedId;
    if (!userId) return res.json({ ok: true, notifications: [], unreadCount: 0, hasMore: false });

    const limit = Math.min(80, Math.max(10, Number(req.query.limit || 40)));
    const beforeRowId = Number(req.query.beforeRowId || 0);
    const hasCursor = Number.isFinite(beforeRowId) && beforeRowId > 0;

    const rows = db.prepare(`
      SELECT n.*, n.rowid as row_id, u.display_name as actor_name, u.avatar_initials as actor_initials, u.avatar_url as actor_avatar
      FROM notifications n LEFT JOIN users u ON n.actor_id = u.id
      WHERE n.user_id = ? ${hasCursor ? 'AND n.rowid < ?' : ''}
      ORDER BY n.rowid DESC LIMIT ?
    `).all(...(hasCursor ? [userId, beforeRowId, limit + 1] : [userId, limit + 1])) as Array<Record<string, unknown>>;

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextBeforeRowId = pageRows.length > 0 ? Number(pageRows[pageRows.length - 1].row_id || 0) : null;

    const notifications = pageRows.map(r => ({
      id: String(r.id),
      userId: String(r.user_id),
      actorId: String(r.actor_id),
      actorName: r.actor_id === 'lm_ai' ? 'LM AI' : String(r.actor_name || 'مستخدم'),
      actorInitials: r.actor_id === 'lm_ai' ? 'AI' : String(r.actor_initials || 'LM'),
      actorAvatarUrl: r.actor_avatar ? String(r.actor_avatar) : null,
      type: String(r.type) as 'follow' | 'react' | 'comment' | 'message',
      text: String(r.text),
      refTab: String(r.ref_tab || 'social'),
      refId: r.ref_id ? String(r.ref_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at || new Date().toISOString()),
    }));
    const unreadRow = db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0').get(userId) as { c?: number } | undefined;
    res.json({ ok: true, notifications, unreadCount: Number(unreadRow?.c || 0), hasMore, nextBeforeRowId });
  });

  router.post('/api/notifications/read', (req, res) => {
    const { userId, id } = req.body as { userId?: string; id?: string };
    if (!userId) return res.status(400).json({ ok: false });
    if (id) {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, userId);
    } else {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(userId);
    }
    res.json({ ok: true });
  });

  // ============================================================
  // FTS5 FULL-TEXT + SMART SEMANTIC PLATFORM SEARCH & TRENDING
  // ============================================================
  router.get('/api/search/trending', (_req, res) => {
    const items: Array<{ query: string; kind: 'hashtag' | 'music' | 'video' | 'creator' | 'topic'; sublabel: string; hot?: boolean }> = [];
    const seen = new Set<string>();
    const addItem = (
      query: string,
      kind: 'hashtag' | 'music' | 'video' | 'creator' | 'topic',
      sublabel: string,
      hot = false
    ) => {
      const clean = query.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) return;
      seen.add(key);
      items.push({ query: clean, kind, sublabel, hot });
    };

    try {
      const recentTagsRows = db
        .prepare("SELECT content FROM posts WHERE content LIKE '%#%' ORDER BY rowid DESC LIMIT 60")
        .all() as Array<{ content: string }>;
      const tagFreq = new Map<string, number>();
      for (const r of recentTagsRows) {
        const matches = r.content.match(/#[\p{L}\p{N}_]+/gu) || [];
        for (const t of matches) {
          tagFreq.set(t, (tagFreq.get(t) || 0) + 1);
        }
      }
      Array.from(tagFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .forEach(([tag, cnt], idx) => {
          addItem(tag, 'hashtag', `${cnt} منشور متداول`, idx < 2);
        });
    } catch {
      // ignore
    }

    try {
      const topVideos = db
        .prepare('SELECT title, audio_title, views_count FROM short_videos ORDER BY views_count DESC LIMIT 5')
        .all() as Array<{ title: string; audio_title?: string | null; views_count: number }>;
      for (const v of topVideos) {
        const shortTitle = (v.title || '').split(/[#\n]/)[0].trim().slice(0, 34);
        if (shortTitle) addItem(shortTitle, 'video', 'فيديو نبض رائج', items.length < 3);
      }
    } catch {
      // ignore
    }

    try {
      const userAudio = db
        .prepare('SELECT title, kind FROM user_audio_tracks ORDER BY rowid DESC LIMIT 4')
        .all() as Array<{ title: string; kind?: string | null }>;
      for (const tr of userAudio) {
        addItem(tr.title, 'music', tr.kind === 'voice' ? 'تسجيل صوتي' : 'موسيقى مرفوعة', false);
      }
      for (const tr of LICENSED_MUSIC_LIBRARY.slice(0, 4)) {
        addItem(tr.title, 'music', tr.artist || 'LM Studio', false);
      }
    } catch {
      // ignore
    }

    try {
      const topCreators = db
        .prepare('SELECT display_name, username FROM users ORDER BY followers_count DESC LIMIT 4')
        .all() as Array<{ display_name: string; username: string }>;
      for (const u of topCreators) {
        addItem(u.display_name, 'creator', `@${u.username}`, false);
      }
    } catch {
      // ignore
    }

    res.json({ ok: true, trending: items.slice(0, 12) });
  });

  router.get('/api/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ ok: true, users: [], posts: [], videos: [], groups: [], tracks: [], hashtags: [] });

    const normAr = (s: string) =>
      s
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[\u064B-\u065F\u0670]/g, '');

    const cleanQ = q.replace(/^[#@]+/, '').trim();
    const like = `%${cleanQ || q}%`;
    const normQuery = normAr(cleanQ || q);

    let userIds = searchUserIdsFts(q, 12);
    if (userIds.length < 5 && cleanQ) {
      const fallbackUsers = (
        db.prepare('SELECT id, display_name, display_name_en, username FROM users ORDER BY followers_count DESC LIMIT 80').all() as Array<{
          id: string;
          display_name: string;
          display_name_en?: string | null;
          username: string;
        }>
      )
        .filter(
          u =>
            normAr(u.display_name).includes(normQuery) ||
            normAr(u.display_name_en || '').includes(normQuery) ||
            u.username.toLowerCase().includes(normQuery)
        )
        .map(u => u.id);
      userIds = Array.from(new Set([...userIds, ...fallbackUsers])).slice(0, 12);
    }

    const users = userIds.length
      ? (db
          .prepare(`SELECT * FROM users WHERE id IN (${userIds.map(() => '?').join(',')}) ORDER BY followers_count DESC LIMIT 10`)
          .all(...userIds) as Array<Record<string, unknown>>).map(r => sanitizeUserForViewer(mapUserRow(r), resolveVerifiedViewerId(req)))
      : [];

    let postIds = searchPostIdsFts(q, 24);
    if (postIds.length < 6 && normQuery) {
      const recentPosts = (
        db.prepare('SELECT id, content, music_title FROM posts ORDER BY rowid DESC LIMIT 120').all() as Array<{
          id: string;
          content: string;
          music_title?: string | null;
        }>
      )
        .filter(p => normAr(`${p.content} ${p.music_title || ''}`).includes(normQuery))
        .map(p => p.id);
      postIds = Array.from(new Set([...postIds, ...recentPosts])).slice(0, 24);
    }

    const posts = postIds.length
      ? db
          .prepare(`
            SELECT p.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url
            FROM posts p JOIN users u ON p.user_id = u.id
            WHERE p.id IN (${postIds.map(() => '?').join(',')})
            ORDER BY p.rowid DESC LIMIT 24
          `)
          .all(...postIds)
      : [];

    let videoIds = searchVideoIdsFts(q, 24);
    if (videoIds.length < 6 && normQuery) {
      const recentVids = (
        db.prepare('SELECT id, title, description, tags, audio_title FROM short_videos ORDER BY views_count DESC LIMIT 80').all() as Array<{
          id: string;
          title: string;
          description?: string | null;
          tags?: string | null;
          audio_title?: string | null;
        }>
      )
        .filter(v => normAr(`${v.title} ${v.description || ''} ${v.tags || ''} ${v.audio_title || ''}`).includes(normQuery))
        .map(v => v.id);
      videoIds = Array.from(new Set([...videoIds, ...recentVids])).slice(0, 24);
    }

    const videos = videoIds.length
      ? db
          .prepare(`
            SELECT v.*, u.display_name, u.username, u.avatar_color, u.avatar_initials, u.avatar_url
            FROM short_videos v JOIN users u ON v.user_id = u.id
            WHERE v.id IN (${videoIds.map(() => '?').join(',')})
            ORDER BY v.views_count DESC LIMIT 24
          `)
          .all(...videoIds)
      : [];

    const groups = db
      .prepare('SELECT * FROM conversations WHERE type != ? AND (LOWER(title) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?)) LIMIT 8')
      .all('dm', like, like);

    const tracksMap = new Map<
      string,
      { id: string; title: string; artist?: string | null; mood: string; duration_sec: number; url: string }
    >();
    try {
      const userAudioRows = db
        .prepare(
          `SELECT t.id, t.title, t.url, t.duration_sec, t.kind, u.display_name
           FROM user_audio_tracks t LEFT JOIN users u ON t.user_id = u.id
           ORDER BY t.rowid DESC LIMIT 120`
        )
        .all() as Array<{
        id: string;
        title: string;
        url: string;
        duration_sec?: number;
        kind?: string;
        display_name?: string | null;
      }>;
      for (const tr of userAudioRows) {
        if (normAr(`${tr.title} ${tr.display_name || ''} ${tr.kind || ''}`).includes(normQuery)) {
          tracksMap.set(tr.url, {
            id: tr.id,
            title: tr.title,
            artist: tr.display_name || 'LM Audio',
            mood: tr.kind === 'voice' ? 'صوتي' : 'مقطع مرفوع',
            duration_sec: Number(tr.duration_sec || 15),
            url: tr.url,
          });
        }
      }
    } catch {
      // ignore
    }
    for (const st of LICENSED_MUSIC_LIBRARY) {
      if (normAr(`${st.title} ${st.artist || ''} ${st.mood || ''}`).includes(normQuery) && !tracksMap.has(st.url)) {
        tracksMap.set(st.url, {
          id: st.id,
          title: st.title,
          artist: st.artist || 'LM Studio',
          mood: st.mood || 'موسيقى',
          duration_sec: Number(st.durationSec || 15),
          url: st.url,
        });
      }
    }
    for (const p of posts as Array<{ id?: string; music_url?: string | null; music_title?: string | null; display_name?: string }>) {
      if (p.music_url && p.music_title && !tracksMap.has(p.music_url)) {
        if (normAr(`${p.music_title} ${p.display_name || ''}`).includes(normQuery)) {
          tracksMap.set(p.music_url, {
            id: `post_aud_${p.id || p.music_url}`,
            title: p.music_title,
            artist: p.display_name || 'LM Community',
            mood: 'من منشور',
            duration_sec: 30,
            url: p.music_url,
          });
        }
      }
    }
    const tracks = Array.from(tracksMap.values()).slice(0, 12);

    const hashtagsSet = new Set<string>();
    for (const p of posts as Array<{ content?: string }>) {
      for (const m of String(p.content || '').match(/#[\p{L}\p{N}_]+/gu) || []) {
        hashtagsSet.add(m);
      }
    }
    for (const v of videos as Array<{ tags?: string; title?: string }>) {
      for (const m of `${v.tags || ''} ${v.title || ''}`.match(/#[\p{L}\p{N}_]+/gu) || []) {
        hashtagsSet.add(m);
      }
    }
    if (hashtagsSet.size === 0 && cleanQ) {
      hashtagsSet.add(`#${cleanQ.replace(/\s+/g, '_')}`);
    }

    res.json({
      ok: true,
      users,
      posts,
      videos,
      groups,
      tracks,
      hashtags: Array.from(hashtagsSet).slice(0, 10),
    });
  });

  router.post('/api/push/subscribe', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const { endpoint, keys } = req.body as { endpoint?: string; keys?: Record<string, string> };
    if (!endpoint || !/^https?:\/\//i.test(endpoint) || !keys || typeof keys !== 'object') {
      return res.status(400).json({ ok: false, error: 'بيانات اشتراك الإشعارات غير صالحة.' });
    }
    const ua = String(req.headers['user-agent'] || '').slice(0, 180);
    db.prepare(`
      INSERT INTO push_subscriptions (id, user_id, endpoint, keys_json, user_agent)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        user_id = excluded.user_id,
        keys_json = excluded.keys_json,
        user_agent = excluded.user_agent
    `).run(`ps_${uuid().slice(0, 8)}`, uid, endpoint.slice(0, 500), JSON.stringify(keys), ua);
    res.json({ ok: true });
  });

  router.delete('/api/push/subscribe', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const endpoint = String(req.body?.endpoint || req.query.endpoint || '').trim();
    if (endpoint) {
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(uid, endpoint);
    } else {
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(uid);
    }
    res.json({ ok: true });
  });

  router.post('/api/e2ee/keys', requireAuthenticatedSession, (req: AuthenticatedRequest, res) => {
    const uid = req.authUserId!;
    const { publicJwk, fingerprint } = req.body as { publicJwk?: Record<string, unknown>; fingerprint?: string };
    if (!publicJwk || typeof publicJwk !== 'object' || !fingerprint) {
      return res.status(400).json({ ok: false, error: 'المفتاح العام غير صالح.' });
    }
    db.prepare(`
      INSERT INTO user_e2ee_keys (user_id, public_jwk, key_fingerprint, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET
        public_jwk = excluded.public_jwk,
        key_fingerprint = excluded.key_fingerprint,
        updated_at = datetime('now')
    `).run(uid, JSON.stringify(publicJwk), String(fingerprint).slice(0, 64));
    res.json({ ok: true, userId: uid, fingerprint });
  });

  router.get('/api/e2ee/keys/:userId', (req, res) => {
    const row = db
      .prepare('SELECT user_id, public_jwk, key_fingerprint, updated_at FROM user_e2ee_keys WHERE user_id = ?')
      .get(req.params.userId) as { user_id: string; public_jwk: string; key_fingerprint: string; updated_at: string } | undefined;
    if (!row) return res.status(404).json({ ok: false, error: 'لا يوجد مفتاح تشفير مسجل لهذا المستخدم.' });
    let publicJwk: unknown = null;
    try {
      publicJwk = JSON.parse(row.public_jwk);
    } catch {
      publicJwk = null;
    }
    res.json({ ok: true, userId: row.user_id, publicJwk, fingerprint: row.key_fingerprint, updatedAt: row.updated_at });
  });

  return router;
}
