import { db } from './db.ts';

/**
 * Escapes arbitrary user input into a safe SQLite FTS5 prefix MATCH expression.
 * Returns null if the query contains fewer than 2 searchable characters.
 */
export function buildSafeFtsMatchQuery(raw: string): string | null {
  const cleaned = String(raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}\s_]/gu, ' ')
    .trim();
  if (!cleaned) return null;

  const tokens = cleaned
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2)
    .slice(0, 6);

  if (tokens.length === 0) return null;
  return tokens.map(t => `"${t.replace(/"/g, '')}"*`).join(' AND ');
}

export function searchUserIdsFts(query: string, limit = 15): string[] {
  const ftsQ = buildSafeFtsMatchQuery(query);
  if (ftsQ) {
    try {
      const rows = db
        .prepare("SELECT id FROM fts_users WHERE fts_users MATCH ? ORDER BY rank LIMIT ?")
        .all(ftsQ, limit) as Array<{ id: string }>;
      if (rows.length > 0) return rows.map(r => r.id);
    } catch {
      // fallback cleanly to LIKE if FTS syntax cannot parse a token
    }
  }
  const like = `%${String(query || '').trim().toLowerCase()}%`;
  if (like === '%%') return [];
  const rows = db
    .prepare(`
      SELECT id FROM users
      WHERE LOWER(display_name) LIKE ? OR LOWER(username) LIKE ? OR LOWER(bio) LIKE ?
      ORDER BY followers_count DESC LIMIT ?
    `)
    .all(like, like, like, limit) as Array<{ id: string }>;
  return rows.map(r => r.id);
}

export function searchPostIdsFts(query: string, limit = 20): string[] {
  const ftsQ = buildSafeFtsMatchQuery(query);
  if (ftsQ) {
    try {
      const rows = db
        .prepare('SELECT id FROM fts_posts WHERE fts_posts MATCH ? ORDER BY rank LIMIT ?')
        .all(ftsQ, limit) as Array<{ id: string }>;
      if (rows.length > 0) return rows.map(r => r.id);
    } catch {
      // fallback cleanly
    }
  }
  const like = `%${String(query || '').trim().toLowerCase()}%`;
  if (like === '%%') return [];
  const rows = db
    .prepare('SELECT id FROM posts WHERE LOWER(content) LIKE ? ORDER BY rowid DESC LIMIT ?')
    .all(like, limit) as Array<{ id: string }>;
  return rows.map(r => r.id);
}

export function searchVideoIdsFts(query: string, limit = 15): string[] {
  const ftsQ = buildSafeFtsMatchQuery(query);
  if (ftsQ) {
    try {
      const rows = db
        .prepare('SELECT id FROM fts_videos WHERE fts_videos MATCH ? ORDER BY rank LIMIT ?')
        .all(ftsQ, limit) as Array<{ id: string }>;
      if (rows.length > 0) return rows.map(r => r.id);
    } catch {
      // fallback cleanly
    }
  }
  const like = `%${String(query || '').trim().toLowerCase()}%`;
  if (like === '%%') return [];
  const rows = db
    .prepare('SELECT id FROM short_videos WHERE LOWER(title) LIKE ? ORDER BY rowid DESC LIMIT ?')
    .all(like, limit) as Array<{ id: string }>;
  return rows.map(r => r.id);
}
