import type { NextFunction, Request, Response } from 'express';
import { extractRequestToken, verifySessionToken } from '../authSecurity.ts';
export { extractRequestToken, verifySessionToken };

export interface AuthenticatedRequest extends Request {
  authUserId?: string;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const STANDARD_ACTOR_FIELDS = [
  'userId',
  'senderId',
  'followerId',
  'blockerId',
  'reporterId',
  'hostId',
  'creatorId',
] as const;

const BLOCKED_SSRF_HOSTS = new Set([
  '0.0.0.0',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.com',
  'instance-data',
]);

/**
 * Validates external/self-hosted service URLs configured in the API Hub
 * to block non-HTTP schemes and cloud instance metadata (IMDS / SSRF) targets.
 */
export function validateSafeEndpointUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { ok: true, url: '' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'صيغة الرابط غير صالحة.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'يُسمح فقط ببروتوكول HTTP أو HTTPS.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    BLOCKED_SSRF_HOSTS.has(host) ||
    host.startsWith('169.254.') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc00:') ||
    host.startsWith('fd00:') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'هذا العنوان محظور أمنيًا (حماية ضد SSRF).' };
  }
  return { ok: true, url: trimmed.replace(/\/+$/, '') };
}

/**
 * Centralized IDOR protection middleware:
 * When an HTTP request carries a verified LM session token (cookie or Bearer),
 * prevents mutating requests from impersonating another user via body/query actor IDs.
 */
export function enforceSessionIdentity(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractRequestToken(req);
  const verified = verifySessionToken(token);
  if (verified) {
    req.authUserId = verified.userId;
  }

  if (!verified || !MUTATING_METHODS.has(req.method) || !req.path.startsWith('/api/')) {
    next();
    return;
  }

  // Auth endpoints legitimately switch accounts or register new ones
  if (req.path.startsWith('/api/auth/')) {
    next();
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

  // Live room moderation uses `hostId` as actor and `userId` as the moderated target viewer
  if (/^\/api\/live\/rooms\/[^/]+\/moderate$/.test(req.path)) {
    const claimedHost = typeof body.hostId === 'string' ? body.hostId.trim() : '';
    if (claimedHost && claimedHost !== verified.userId) {
      res.status(403).json({
        ok: false,
        code: 'IDENTITY_MISMATCH',
        error: 'لا يمكنك تنفيذ هذا الإجراء نيابةً عن مضيف آخر.',
      });
      return;
    }
    next();
    return;
  }

  // Check standard actor identity fields in request body
  for (const field of STANDARD_ACTOR_FIELDS) {
    const val = body[field];
    if (typeof val === 'string' && val.trim() && val.trim() !== verified.userId) {
      res.status(403).json({
        ok: false,
        code: 'IDENTITY_MISMATCH',
        error: 'لا يمكنك تنفيذ هذا الإجراء نيابةً عن مستخدم آخر.',
      });
      return;
    }
  }

  // Check query `userId` on DELETE / PATCH / PUT mutations (e.g. DELETE /api/posts/:id?userId=...)
  if (req.method === 'DELETE' || req.method === 'PATCH' || req.method === 'PUT') {
    const qUserId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (qUserId && qUserId !== verified.userId) {
      res.status(403).json({
        ok: false,
        code: 'IDENTITY_MISMATCH',
        error: 'لا يمكنك تعديل أو حذف محتوى مستخدم آخر.',
      });
      return;
    }
  }

  next();
}

/**
 * Route guard requiring a valid cryptographically verified LM session token.
 */
export function requireAuthenticatedSession(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (req.authUserId) {
    next();
    return;
  }
  const verified = verifySessionToken(extractRequestToken(req));
  if (!verified) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'يجب تسجيل الدخول لتنفيذ هذا الإجراء.',
    });
    return;
  }
  req.authUserId = verified.userId;
  next();
}
