import type { CorsOptionsDelegate } from 'cors';
import type { Request } from 'express';

export interface CorsPolicyOptions {
  nodeEnv?: string;
  corsOriginEnv?: string;
  publicOriginEnv?: string;
  spaceHostEnv?: string;
}

const LOCAL_DEV_ORIGIN_RX = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function normalizeOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Evaluates whether an incoming HTTP Origin is permitted to call the LM API.
 * - Never defaults to wildcard `*` in production (or with credentials).
 * - Always permits same-origin requests (Origin host === Request host), enabling
 *   reverse proxies, Cloudflare Tunnels, and custom domains safely out-of-the-box.
 * - Explicitly allows origins listed in `CORS_ORIGIN` (comma-separated) and `PUBLIC_ORIGIN`.
 * - Permits loopback dev origins (`localhost` / `127.0.0.1`) only outside production.
 */
export function isOriginAllowed(
  origin: string | undefined,
  requestHost: string | undefined,
  opts: CorsPolicyOptions = {}
): boolean {
  // Non-CORS / same-origin requests without an Origin header (curl, healthchecks, SSR)
  if (!origin) return true;

  const nodeEnv = opts.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';
  const normalized = normalizeOrigin(origin);

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(normalized);
  } catch {
    return false;
  }
  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return false;
  }

  // 1. Same-origin check against Host header (works seamlessly with HTTPS proxies / tunnels)
  if (requestHost) {
    const cleanHost = requestHost.split(',')[0].trim().toLowerCase();
    if (cleanHost && parsedOrigin.host.toLowerCase() === cleanHost) {
      return true;
    }
  }

  // 2. Explicit configured allowlist via CORS_ORIGIN / PUBLIC_ORIGIN / SPACE_HOST
  const envOrigins = (opts.corsOriginEnv ?? process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map(normalizeOrigin)
    .filter(s => s.length > 0 && s !== '*');

  const publicOrigin = opts.publicOriginEnv ?? process.env.PUBLIC_ORIGIN ?? '';
  if (publicOrigin.trim()) envOrigins.push(normalizeOrigin(publicOrigin));

  const spaceHost = opts.spaceHostEnv ?? process.env.SPACE_HOST ?? '';
  if (spaceHost.trim()) envOrigins.push(normalizeOrigin(`https://${spaceHost.trim()}`));

  if (envOrigins.includes(normalized)) {
    return true;
  }

  // 3. Development-only loopback allowance (Vite :5173 -> Express :4000)
  if (!isProd && LOCAL_DEV_ORIGIN_RX.test(normalized)) {
    return true;
  }

  return false;
}

export function createCorsDelegate(opts: CorsPolicyOptions = {}): CorsOptionsDelegate<Request> {
  return (req, callback) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const hostHeader =
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host']
        : typeof req.headers.host === 'string'
          ? req.headers.host
          : undefined;
    const allowed = isOriginAllowed(origin, hostHeader, opts);
    callback(null, {
      origin: allowed,
      credentials: allowed,
    });
  };
}
