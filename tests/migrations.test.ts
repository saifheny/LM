import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { isHashedPassword, verifyPassword } from '../server/authSecurity.ts';
import { getMigrationStatus, parseLegacyTimestampToIso, runMigrations } from '../server/migrations.ts';

function createBaselineSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL DEFAULT '123456',
      display_name TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE stories (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, media_url TEXT NOT NULL, created_at TEXT);
    CREATE TABLE story_reactions (story_id TEXT NOT NULL, user_id TEXT NOT NULL, reaction TEXT NOT NULL);
    CREATE TABLE posts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT);
    CREATE TABLE post_comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, user_id TEXT NOT NULL, parent_id TEXT, content TEXT, created_at TEXT);
    CREATE TABLE post_likes (post_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (post_id, user_id));
    CREATE TABLE post_saves (post_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
    CREATE TABLE post_reactions (post_id TEXT NOT NULL, user_id TEXT NOT NULL, reaction TEXT NOT NULL, PRIMARY KEY (post_id, user_id));
    CREATE TABLE post_reposts (post_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
    CREATE TABLE short_videos (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT);
    CREATE TABLE video_comments (id TEXT PRIMARY KEY, video_id TEXT NOT NULL, user_id TEXT NOT NULL, parent_id TEXT, content TEXT, created_at TEXT);
    CREATE TABLE video_likes (video_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (video_id, user_id));
    CREATE TABLE video_saves (video_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (video_id, user_id));
    CREATE TABLE live_rooms (id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL);
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      folder TEXT DEFAULT 'personal',
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      avatar_color TEXT DEFAULT '#27272A',
      avatar_url TEXT,
      online_text TEXT DEFAULT 'متصل الآن',
      pinned_message TEXT,
      is_pinned INTEGER DEFAULT 0,
      unread_count INTEGER DEFAULT 0,
      is_large_group INTEGER DEFAULT 0,
      is_encrypted INTEGER DEFAULT 1,
      ai_enabled INTEGER DEFAULT 0,
      creator_id TEXT DEFAULT 'u_youssef',
      dm_key TEXT,
      peer_user_id TEXT,
      member_count INTEGER DEFAULT 2,
      created_at TEXT DEFAULT 'منذ دقيقتين'
    );
    CREATE TABLE conversation_members (conversation_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT DEFAULT 'active', PRIMARY KEY (conversation_id, user_id));
    CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, sender_id TEXT NOT NULL, reply_to_id TEXT, content TEXT, created_at TEXT);
    CREATE TABLE call_logs (id TEXT PRIMARY KEY, conv_id TEXT, status TEXT, created_at TEXT);
    CREATE TABLE user_follows (follower_id TEXT NOT NULL, following_id TEXT NOT NULL, PRIMARY KEY (follower_id, following_id));
    CREATE TABLE user_blocks (blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
    CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, is_read INTEGER DEFAULT 0, created_at TEXT);
    CREATE TABLE user_devices (device_id TEXT NOT NULL, user_id TEXT NOT NULL, is_active INTEGER DEFAULT 1, PRIMARY KEY (device_id, user_id));
    CREATE TABLE user_interactions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, target_type TEXT NOT NULL, created_at TEXT);
    CREATE TABLE content_reports (id TEXT PRIMARY KEY, target_type TEXT NOT NULL, target_id TEXT NOT NULL, created_at TEXT);
    CREATE TABLE user_audio_tracks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT);
    CREATE TABLE ai_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE ai_messages (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, content TEXT, created_at TEXT);
    CREATE TABLE ai_pending_actions (id TEXT PRIMARY KEY, status TEXT, target_type TEXT, target_id TEXT, conv_id TEXT, due_at_ms INTEGER);
  `);
}

describe('Incremental Database Migrations & Indexes', () => {
  it('applies v1..v6 without dropping user data, creates all critical indexes, and normalizes legacy timestamps', () => {
    const db = new DatabaseSync(':memory:');
    createBaselineSchema(db);

    // Seed pre-migration user data & legacy frozen Arabic timestamps
    db.prepare("INSERT INTO users (id, username, display_name) VALUES ('u_alice', 'alice', 'Alice')").run();
    db.prepare("INSERT INTO posts (id, user_id, content, created_at) VALUES ('p_1', 'u_alice', 'Hello', 'منذ 18 د')").run();
    db.prepare(
      "INSERT INTO conversations (id, type, title, avatar_color, creator_id, created_at) VALUES ('c_1', 'group', 'Test Room', '#111', 'u_alice', 'منذ دقيقتين')"
    ).run();
    db.prepare(
      "INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES ('m_1', 'c_1', 'u_alice', 'Hi!', '10:42 م')"
    ).run();

    const first = runMigrations(db);
    expect(first.currentVersion).toBe(16);
    expect(first.newlyApplied).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);

    // Idempotent second run must apply zero new migrations
    const second = runMigrations(db);
    expect(second.newlyApplied).toEqual([]);

    // 1. Zero data loss across all upgrades + plaintext passwords upgraded to scrypt (v7)
    const userRow = db.prepare("SELECT id, username, password FROM users WHERE id = 'u_alice'").get() as {
      id: string;
      username: string;
      password: string;
    };
    const postRow = db.prepare("SELECT id, created_at FROM posts WHERE id = 'p_1'").get() as { id: string; created_at: string };
    const convRow = db.prepare("SELECT id, creator_id, created_at FROM conversations WHERE id = 'c_1'").get() as {
      id: string;
      creator_id: string | null;
      created_at: string;
    };
    const msgRow = db.prepare("SELECT id, created_at FROM messages WHERE id = 'm_1'").get() as { id: string; created_at: string };

    expect(userRow.id).toBe('u_alice');
    expect(isHashedPassword(userRow.password)).toBe(true);
    expect(verifyPassword('123456', userRow.password)).toBe(true);
    expect(postRow.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(convRow.creator_id).toBe('u_alice');
    expect(convRow.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(msgRow.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // 2. conversations.creator_id must NOT default to hardcoded 'u_youssef'
    db.prepare("INSERT INTO conversations (id, type, title, avatar_color) VALUES ('c_2', 'dm', 'DM', '#222')").run();
    const conv2 = db.prepare("SELECT creator_id FROM conversations WHERE id = 'c_2'").get() as { creator_id: string | null };
    expect(conv2.creator_id).toBeNull();

    // 3. All critical performance indexes exist
    const idxNames = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map(r => r.name)
    );
    expect(idxNames.has('idx_posts_user_id')).toBe(true);
    expect(idxNames.has('idx_posts_user_created')).toBe(true);
    expect(idxNames.has('idx_messages_conv_created')).toBe(true);
    expect(idxNames.has('idx_notifications_user_read')).toBe(true);
    expect(idxNames.has('idx_video_likes_video_id')).toBe(true);
    expect(idxNames.has('idx_post_comments_post_id')).toBe(true);
    expect(idxNames.has('idx_user_stickers_user_id')).toBe(true);

    const status = getMigrationStatus(db);
    expect(status.migrationVersion).toBe(16);
    expect(status.indexCount).toBeGreaterThanOrEqual(46);

    const ftsHit = db.prepare("SELECT id FROM fts_posts WHERE fts_posts MATCH 'Hello'").all() as Array<{ id: string }>;
    expect(ftsHit.some(r => r.id === 'p_1')).toBe(true);
    db.close();
  });

  it('converts legacy Arabic relative timestamps and SQLite UTC strings into ISO timestamps', () => {
    expect(parseLegacyTimestampToIso('2026-12-01 08:30:00')).toBe('2026-12-01T08:30:00Z');
    expect(parseLegacyTimestampToIso('منذ 5 د')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parseLegacyTimestampToIso('منذ دقيقتين')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parseLegacyTimestampToIso('10:42 م')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
