import { apiGet, apiPost } from './api';

const STORAGE_PREFIX = 'lm_e2ee_kp_';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24);
}

export async function ensureE2eeKeyRegistered(userId: string): Promise<string | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle || !userId || userId.startsWith('guest_')) {
    return null;
  }
  try {
    const keyName = `${STORAGE_PREFIX}${userId}`;
    let stored = localStorage.getItem(keyName);
    let publicJwk: JsonWebKey;
    if (stored) {
      const parsed = JSON.parse(stored) as { pub?: JsonWebKey };
      if (!parsed.pub) throw new Error('Invalid local E2EE record');
      publicJwk = parsed.pub;
    } else {
      const pair = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveKey', 'deriveBits']
      );
      publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
      stored = JSON.stringify({ pub: publicJwk, priv: privateJwk });
      localStorage.setItem(keyName, stored);
    }

    const pubStr = JSON.stringify(publicJwk);
    const fingerprint = await sha256Hex(pubStr);
    const markerKey = `${STORAGE_PREFIX}fp_${userId}`;
    if (localStorage.getItem(markerKey) !== fingerprint) {
      await apiPost('/api/e2ee/keys', { publicJwk, fingerprint });
      localStorage.setItem(markerKey, fingerprint);
    }
    return fingerprint;
  } catch {
    return null;
  }
}

export async function fetchPeerE2eeKey(peerUserId: string): Promise<{ publicJwk: JsonWebKey; fingerprint: string } | null> {
  if (!peerUserId) return null;
  try {
    const res = await apiGet<{ ok: boolean; publicJwk?: JsonWebKey | null; fingerprint?: string }>(
      `/api/e2ee/keys/${encodeURIComponent(peerUserId)}`
    );
    if (!res.publicJwk || !res.fingerprint) return null;
    return { publicJwk: res.publicJwk, fingerprint: res.fingerprint };
  } catch {
    return null;
  }
}
