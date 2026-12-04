import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, isHashedPassword } from './authSecurity.ts';

export interface DbMigration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

const VALID_IDENT_RX = /^[a-z_][a-z0-9_]*$/i;

function assertSafeIdent(ident: string): string {
  if (!VALID_IDENT_RX.test(ident)) {
    throw new Error(`Unsafe SQL identifier: ${ident}`);
  }
  return ident;
}

export function getTableColumns(db: DatabaseSync, table: string): Set<string> {
  const safeTable = assertSafeIdent(table);
  const rows = db.prepare(`PRAGMA table_info("${safeTable}")`).all() as Array<{ name?: string }>;
  return new Set(rows.map(r => String(r.name || '').toLowerCase()).filter(Boolean));
}

export function addColumnIfMissing(
  db: DatabaseSync,
  table: string,
  column: string,
  columnDefinition: string
): boolean {
  const safeTable = assertSafeIdent(table);
  const safeCol = assertSafeIdent(column);
  const cols = getTableColumns(db, safeTable);
  if (cols.has(safeCol.toLowerCase())) return false;
  db.exec(`ALTER TABLE "${safeTable}" ADD COLUMN "${safeCol}" ${columnDefinition};`);
  return true;
}

export const DB_INDEX_STATEMENTS: string[] = [
  // Social Posts & Comments
  'CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_posts_quoted_post_id ON posts(quoted_post_id);',
  'CREATE INDEX IF NOT EXISTS idx_post_comments_post_id ON post_comments(post_id);',
  'CREATE INDEX IF NOT EXISTS idx_post_comments_parent_id ON post_comments(parent_id);',
  'CREATE INDEX IF NOT EXISTS idx_post_comments_user_id ON post_comments(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_post_likes_user_id ON post_likes(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_post_saves_user_id ON post_saves(user_id, created_at);',
  'CREATE INDEX IF NOT EXISTS idx_post_reactions_user_id ON post_reactions(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_post_reposts_user_id ON post_reposts(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_stories_user_created ON stories(user_id, created_at);',

  // Pulse Short Videos & Comments
  'CREATE INDEX IF NOT EXISTS idx_short_videos_user_id ON short_videos(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_video_comments_video_id ON video_comments(video_id);',
  'CREATE INDEX IF NOT EXISTS idx_video_comments_parent_id ON video_comments(parent_id);',
  'CREATE INDEX IF NOT EXISTS idx_video_comments_user_id ON video_comments(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_video_likes_user_id ON video_likes(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_video_saves_user_id ON video_saves(user_id);',

  // Real-Time Chat, Conversations & Calls
  'CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);',
  'CREATE INDEX IF NOT EXISTS idx_messages_sender_id ON messages(sender_id);',
  'CREATE INDEX IF NOT EXISTS idx_messages_reply_to_id ON messages(reply_to_id);',
  'CREATE INDEX IF NOT EXISTS idx_conversations_dm_key ON conversations(dm_key);',
  'CREATE INDEX IF NOT EXISTS idx_conversations_type ON conversations(type);',
  'CREATE INDEX IF NOT EXISTS idx_conversation_members_user_status ON conversation_members(user_id, status);',
  'CREATE INDEX IF NOT EXISTS idx_call_logs_conv_status ON call_logs(conv_id, status);',

  // Users, Follows, Blocks, Notifications, Auth & Recommendations
  'CREATE INDEX IF NOT EXISTS idx_users_is_ai_owner ON users(is_ai_account, owner_user_id);',
  'CREATE INDEX IF NOT EXISTS idx_user_follows_following_id ON user_follows(following_id);',
  'CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_id ON user_blocks(blocked_id);',
  'CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);',
  'CREATE INDEX IF NOT EXISTS idx_user_devices_user_active ON user_devices(user_id, is_active);',
  'CREATE INDEX IF NOT EXISTS idx_user_interactions_user_type ON user_interactions(user_id, target_type, created_at);',
  'CREATE INDEX IF NOT EXISTS idx_content_reports_target ON content_reports(target_type, target_id);',
  'CREATE INDEX IF NOT EXISTS idx_user_audio_tracks_user_id ON user_audio_tracks(user_id);',

  // AI Sessions, Messages & Scheduled Persona Queue
  'CREATE INDEX IF NOT EXISTS idx_ai_sessions_user_updated ON ai_sessions(user_id, updated_at);',
  'CREATE INDEX IF NOT EXISTS idx_ai_messages_session_id ON ai_messages(session_id);',
  'CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_due ON ai_pending_actions(status, target_type, due_at_ms);',
  'CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_target ON ai_pending_actions(target_id, status);',
  'CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_conv ON ai_pending_actions(conv_id, status);',
];

export function parseLegacyTimestampToIso(raw: unknown, fallbackOffsetMin = 5): string {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) return `${s.replace(' ', 'T')}Z`;

  const now = Date.now();
  if (!s || s === 'الآن') return new Date(now).toISOString();
  if (s.includes('دقيقتين')) return new Date(now - 2 * 60_000).toISOString();
  if (s.includes('دقيقة')) return new Date(now - 1 * 60_000).toISOString();
  if (s.includes('ساعتين')) return new Date(now - 120 * 60_000).toISOString();
  if (s.includes('ساعة')) return new Date(now - 60 * 60_000).toISOString();

  const minMatch = s.match(/(\d+)\s*(?:د|دقائق|دقيقة)/);
  if (minMatch) return new Date(now - Number(minMatch[1]) * 60_000).toISOString();

  const hrMatch = s.match(/(\d+)\s*(?:س|ساعات|ساعة)/);
  if (hrMatch) return new Date(now - Number(hrMatch[1]) * 3600_000).toISOString();

  const clockMatch = s.match(/^(\d{1,2}):(\d{2})\s*([صم]|AM|PM)?$/i);
  if (clockMatch) {
    let hh = Number(clockMatch[1]);
    const mm = Number(clockMatch[2]);
    const mer = (clockMatch[3] || '').toLowerCase();
    if ((mer === 'م' || mer === 'pm') && hh < 12) hh += 12;
    if ((mer === 'ص' || mer === 'am') && hh === 12) hh = 0;
    const d = new Date(now);
    d.setHours(hh, mm, 0, 0);
    if (d.getTime() > now) d.setDate(d.getDate() - 1);
    return d.toISOString();
  }

  return new Date(now - fallbackOffsetMin * 60_000).toISOString();
}

export const MIGRATIONS: DbMigration[] = [
  {
    version: 1,
    name: 'legacy_column_backfill',
    up: database => {
      addColumnIfMissing(database, 'users', 'pinned_post_id', 'TEXT');
      addColumnIfMissing(database, 'users', 'is_private', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'users', 'hide_online', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'users', 'is_ai_account', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'users', 'owner_user_id', 'TEXT');
      addColumnIfMissing(database, 'users', 'ai_consent_accepted', 'INTEGER DEFAULT 1');
      addColumnIfMissing(database, 'users', 'media_reuse_consent', 'INTEGER DEFAULT 1');

      addColumnIfMissing(database, 'posts', 'music_url', 'TEXT');
      addColumnIfMissing(database, 'posts', 'music_title', 'TEXT');
      addColumnIfMissing(database, 'posts', 'quoted_post_id', 'TEXT');
      addColumnIfMissing(database, 'posts', 'music_transcript', 'TEXT');
      addColumnIfMissing(database, 'posts', 'media_summary', 'TEXT');
      addColumnIfMissing(database, 'post_comments', 'is_edited', 'INTEGER DEFAULT 0');

      addColumnIfMissing(database, 'video_comments', 'is_edited', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'short_videos', 'orientation', "TEXT DEFAULT 'portrait'");
      addColumnIfMissing(database, 'short_videos', 'audio_url', 'TEXT');
      addColumnIfMissing(database, 'short_videos', 'audio_transcript', 'TEXT');
      addColumnIfMissing(database, 'short_videos', 'video_summary', 'TEXT');

      addColumnIfMissing(database, 'live_rooms', 'likes_count', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'live_rooms', 'orientation', "TEXT DEFAULT 'portrait'");

      addColumnIfMissing(database, 'ai_messages', 'attachment_url', 'TEXT');
      addColumnIfMissing(database, 'conversations', 'max_members', 'INTEGER DEFAULT 1000');
      addColumnIfMissing(database, 'conversations', 'ai_companion_requested_by', 'TEXT');
      addColumnIfMissing(database, 'conversations', 'ai_companion_status', "TEXT DEFAULT 'off'");
      addColumnIfMissing(database, 'story_reactions', 'count', 'INTEGER DEFAULT 1');
    },
  },
  {
    version: 2,
    name: 'performance_indexes',
    up: database => {
      for (const stmt of DB_INDEX_STATEMENTS) {
        database.exec(stmt);
      }
    },
  },
  {
    version: 3,
    name: 'query_planner_analyze',
    up: database => {
      database.exec('ANALYZE;');
    },
  },
  {
    version: 4,
    name: 'normalize_legacy_timestamps',
    up: database => {
      const tablesWithCreatedAt = [
        'posts',
        'post_comments',
        'video_comments',
        'stories',
        'notifications',
        'messages',
        'call_logs',
        'short_videos',
        'ai_messages',
        'conversations',
      ];
      for (const tbl of tablesWithCreatedAt) {
        const safeTbl = assertSafeIdent(tbl);
        const rows = database
          .prepare(`SELECT rowid, created_at FROM "${safeTbl}" WHERE created_at IS NULL OR created_at NOT LIKE '____-__-__%'`)
          .all() as Array<{ rowid: number; created_at?: string | null }>;
        if (rows.length === 0) continue;
        const upd = database.prepare(`UPDATE "${safeTbl}" SET created_at = ? WHERE rowid = ?`);
        rows.forEach((r, idx) => {
          upd.run(parseLegacyTimestampToIso(r.created_at, Math.max(1, rows.length - idx)), r.rowid);
        });
      }
    },
  },
  {
    version: 5,
    name: 'remove_conversations_hardcoded_creator_default',
    up: database => {
      const schemaRow = database
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'conversations'")
        .get() as { sql?: string } | undefined;
      if (!schemaRow?.sql || !schemaRow.sql.includes('u_youssef')) return;

      database.exec(`
        CREATE TABLE conversations_v5 (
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
          creator_id TEXT,
          dm_key TEXT,
          peer_user_id TEXT,
          member_count INTEGER DEFAULT 2,
          max_members INTEGER DEFAULT 1000,
          ai_companion_requested_by TEXT,
          ai_companion_status TEXT DEFAULT 'off',
          created_at TEXT DEFAULT (datetime('now'))
        );

        INSERT INTO conversations_v5 (
          id, type, folder, title, description, avatar_color, avatar_url,
          online_text, pinned_message, is_pinned, unread_count, is_large_group,
          is_encrypted, ai_enabled, creator_id, dm_key, peer_user_id,
          member_count, max_members, ai_companion_requested_by, ai_companion_status, created_at
        )
        SELECT
          id, type, folder, title, description, avatar_color, avatar_url,
          online_text, pinned_message, is_pinned, unread_count, is_large_group,
          is_encrypted, ai_enabled, creator_id, dm_key, peer_user_id,
          member_count, COALESCE(max_members, 1000), ai_companion_requested_by, COALESCE(ai_companion_status, 'off'), created_at
        FROM conversations;

        DROP TABLE conversations;
        ALTER TABLE conversations_v5 RENAME TO conversations;
        CREATE INDEX IF NOT EXISTS idx_conversations_dm_key ON conversations(dm_key);
        CREATE INDEX IF NOT EXISTS idx_conversations_type ON conversations(type);
      `);
    },
  },
  {
    version: 6,
    name: 'composite_query_indexes',
    up: database => {
      const legacyConvs = database
        .prepare(`SELECT rowid, created_at FROM conversations WHERE created_at IS NULL OR created_at NOT LIKE '____-__-__%'`)
        .all() as Array<{ rowid: number; created_at?: string | null }>;
      if (legacyConvs.length > 0) {
        const upd = database.prepare('UPDATE conversations SET created_at = ? WHERE rowid = ?');
        legacyConvs.forEach((r, idx) => {
          upd.run(parseLegacyTimestampToIso(r.created_at, Math.max(1, legacyConvs.length - idx)), r.rowid);
        });
      }
      database.exec(`
        CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_video_likes_video_id ON video_likes(video_id);
        CREATE INDEX IF NOT EXISTS idx_posts_user_created ON posts(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_post_comments_post_created ON post_comments(post_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at);
        ANALYZE;
      `);
    },
  },
  {
    version: 7,
    name: 'hash_plaintext_passwords',
    up: database => {
      const cols = getTableColumns(database, 'users');
      if (!cols.has('password')) return;
      const rows = database
        .prepare("SELECT id, password FROM users WHERE password IS NOT NULL AND password != ''")
        .all() as Array<{ id: string; password: string }>;
      const upd = database.prepare('UPDATE users SET password = ? WHERE id = ?');
      for (const r of rows) {
        if (!isHashedPassword(r.password)) {
          upd.run(hashPassword(r.password), r.id);
        }
      }
    },
  },
  {
    version: 8,
    name: 'chat_pin_id_and_audio_duration',
    up: database => {
      addColumnIfMissing(database, 'conversations', 'pinned_message_id', 'TEXT');
      addColumnIfMissing(database, 'messages', 'audio_duration_sec', 'INTEGER DEFAULT 0');
      const convs = database
        .prepare("SELECT id, pinned_message FROM conversations WHERE pinned_message IS NOT NULL AND pinned_message != '' AND (pinned_message_id IS NULL OR pinned_message_id = '')")
        .all() as Array<{ id: string; pinned_message: string }>;
      for (const cv of convs) {
        const snippet = String(cv.pinned_message || '').trim().slice(0, 40);
        if (!snippet) continue;
        const hit = database
          .prepare('SELECT id FROM messages WHERE conversation_id = ? AND (content LIKE ? OR transcript LIKE ?) ORDER BY rowid DESC LIMIT 1')
          .get(cv.id, `%${snippet}%`, `%${snippet}%`) as { id?: string } | undefined;
        if (hit?.id) {
          database.prepare('UPDATE conversations SET pinned_message_id = ? WHERE id = ?').run(hit.id, cv.id);
        }
      }
    },
  },
  {
    version: 9,
    name: 'autonomous_agents_and_ai_permissions',
    up: database => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS agent_profiles (
          user_id TEXT PRIMARY KEY,
          temperament TEXT NOT NULL DEFAULT 'warm',
          morality TEXT NOT NULL DEFAULT 'balanced',
          education_level TEXT NOT NULL DEFAULT 'everyday',
          current_mood TEXT NOT NULL DEFAULT 'رايق',
          interests_json TEXT DEFAULT '[]',
          memory_notes TEXT DEFAULT '',
          freedom_directive TEXT DEFAULT '',
          proactive_score INTEGER DEFAULT 55,
          last_proactive_at TEXT,
          created_by TEXT DEFAULT 'system_director',
          updated_at TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS agent_relationships (
          agent_id TEXT NOT NULL,
          target_user_id TEXT NOT NULL,
          affinity INTEGER DEFAULT 50,
          offense_count INTEGER DEFAULT 0,
          relation_status TEXT DEFAULT 'neutral',
          relationship_note TEXT DEFAULT '',
          last_interaction_at TEXT DEFAULT (datetime('now')),
          PRIMARY KEY (agent_id, target_user_id)
        );

        CREATE TABLE IF NOT EXISTS ai_permissions (
          user_id TEXT PRIMARY KEY,
          auto_execute_actions INTEGER DEFAULT 0,
          allow_chat_search INTEGER DEFAULT 1,
          allow_send_messages INTEGER DEFAULT 1,
          allow_post_social INTEGER DEFAULT 1,
          allow_comment INTEGER DEFAULT 1,
          allow_agent_control INTEGER DEFAULT 1,
          updated_at TEXT DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_agent_rel_agent ON agent_relationships(agent_id, relation_status);
        CREATE INDEX IF NOT EXISTS idx_agent_prof_mood ON agent_profiles(temperament);
      `);
    },
  },
  {
    version: 10,
    name: 'security_read_receipts_fts5_and_memory',
    up: database => {
      const userCols = (database.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map(c => c.name);
      const hasUserBio = userCols.includes('bio');

      database.exec(`
        CREATE TABLE IF NOT EXISTS conversation_read_state (
          conversation_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          last_read_rowid INTEGER DEFAULT 0,
          updated_at TEXT DEFAULT (datetime('now')),
          PRIMARY KEY (conversation_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS agent_memories (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL,
          subject_user_id TEXT DEFAULT '',
          kind TEXT DEFAULT 'fact',
          memory_text TEXT NOT NULL,
          importance INTEGER DEFAULT 5,
          created_at TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          endpoint TEXT UNIQUE NOT NULL,
          keys_json TEXT NOT NULL,
          user_agent TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS user_e2ee_keys (
          user_id TEXT PRIMARY KEY,
          public_jwk TEXT NOT NULL,
          key_fingerprint TEXT NOT NULL,
          updated_at TEXT DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_read_state_user ON conversation_read_state(user_id, conversation_id);
        CREATE INDEX IF NOT EXISTS idx_agent_mem_lookup ON agent_memories(agent_id, subject_user_id, importance DESC);
        CREATE INDEX IF NOT EXISTS idx_push_sub_user ON push_subscriptions(user_id);

        CREATE VIRTUAL TABLE IF NOT EXISTS fts_posts USING fts5(id UNINDEXED, content, tokenize='unicode61 remove_diacritics 2');
        CREATE VIRTUAL TABLE IF NOT EXISTS fts_users USING fts5(id UNINDEXED, username, display_name, bio, tokenize='unicode61 remove_diacritics 2');
        CREATE VIRTUAL TABLE IF NOT EXISTS fts_videos USING fts5(id UNINDEXED, title, tokenize='unicode61 remove_diacritics 2');

        DELETE FROM fts_posts;
        INSERT INTO fts_posts(id, content) SELECT id, COALESCE(content, '') FROM posts;

        DELETE FROM fts_videos;
        INSERT INTO fts_videos(id, title) SELECT id, COALESCE(title, '') FROM short_videos;

        CREATE TRIGGER IF NOT EXISTS trg_fts_posts_ai AFTER INSERT ON posts BEGIN
          INSERT INTO fts_posts(id, content) VALUES (NEW.id, COALESCE(NEW.content, ''));
        END;
        CREATE TRIGGER IF NOT EXISTS trg_fts_posts_au AFTER UPDATE OF content ON posts BEGIN
          DELETE FROM fts_posts WHERE id = OLD.id;
          INSERT INTO fts_posts(id, content) VALUES (NEW.id, COALESCE(NEW.content, ''));
        END;
        CREATE TRIGGER IF NOT EXISTS trg_fts_posts_ad AFTER DELETE ON posts BEGIN
          DELETE FROM fts_posts WHERE id = OLD.id;
        END;

        CREATE TRIGGER IF NOT EXISTS trg_fts_videos_ai AFTER INSERT ON short_videos BEGIN
          INSERT INTO fts_videos(id, title) VALUES (NEW.id, COALESCE(NEW.title, ''));
        END;
        CREATE TRIGGER IF NOT EXISTS trg_fts_videos_au AFTER UPDATE OF title ON short_videos BEGIN
          DELETE FROM fts_videos WHERE id = OLD.id;
          INSERT INTO fts_videos(id, title) VALUES (NEW.id, COALESCE(NEW.title, ''));
        END;
        CREATE TRIGGER IF NOT EXISTS trg_fts_videos_ad AFTER DELETE ON short_videos BEGIN
          DELETE FROM fts_videos WHERE id = OLD.id;
        END;
      `);

      database.exec(
        hasUserBio
          ? `
            DELETE FROM fts_users;
            INSERT INTO fts_users(id, username, display_name, bio)
            SELECT id, COALESCE(username, ''), COALESCE(display_name, ''), COALESCE(bio, '') FROM users;

            CREATE TRIGGER IF NOT EXISTS trg_fts_users_ai AFTER INSERT ON users BEGIN
              INSERT INTO fts_users(id, username, display_name, bio)
              VALUES (NEW.id, COALESCE(NEW.username, ''), COALESCE(NEW.display_name, ''), COALESCE(NEW.bio, ''));
            END;
            CREATE TRIGGER IF NOT EXISTS trg_fts_users_au AFTER UPDATE OF username, display_name, bio ON users BEGIN
              DELETE FROM fts_users WHERE id = OLD.id;
              INSERT INTO fts_users(id, username, display_name, bio)
              VALUES (NEW.id, COALESCE(NEW.username, ''), COALESCE(NEW.display_name, ''), COALESCE(NEW.bio, ''));
            END;
            CREATE TRIGGER IF NOT EXISTS trg_fts_users_ad AFTER DELETE ON users BEGIN
              DELETE FROM fts_users WHERE id = OLD.id;
            END;
          `
          : `
            DELETE FROM fts_users;
            INSERT INTO fts_users(id, username, display_name, bio)
            SELECT id, COALESCE(username, ''), COALESCE(display_name, ''), '' FROM users;

            CREATE TRIGGER IF NOT EXISTS trg_fts_users_ai AFTER INSERT ON users BEGIN
              INSERT INTO fts_users(id, username, display_name, bio)
              VALUES (NEW.id, COALESCE(NEW.username, ''), COALESCE(NEW.display_name, ''), '');
            END;
            CREATE TRIGGER IF NOT EXISTS trg_fts_users_au AFTER UPDATE OF username, display_name ON users BEGIN
              DELETE FROM fts_users WHERE id = OLD.id;
              INSERT INTO fts_users(id, username, display_name, bio)
              VALUES (NEW.id, COALESCE(NEW.username, ''), COALESCE(NEW.display_name, ''), '');
            END;
            CREATE TRIGGER IF NOT EXISTS trg_fts_users_ad AFTER DELETE ON users BEGIN
              DELETE FROM fts_users WHERE id = OLD.id;
            END;
          `
      );
    },
  },
  {
    version: 11,
    name: 'v11_auto_sensitive_media',
    up: db => {
      addColumnIfMissing(db, 'posts', 'auto_sensitive', 'INTEGER DEFAULT 0');
      addColumnIfMissing(db, 'short_videos', 'auto_sensitive', 'INTEGER DEFAULT 0');
      addColumnIfMissing(db, 'messages', 'auto_sensitive', 'INTEGER DEFAULT 0');
    },
  },
  {
    version: 12,
    name: 'v12_repair_missing_audio_seeds',
    up: database => {
      const tamallyLocal = '/uploads/seed/tamally_maak_preview.m4a';
      const fallbackStudio = '/uploads/music/nile_oud.wav';
      const hasTamally = fs.existsSync(path.join(process.cwd(), 'uploads/seed/tamally_maak_preview.m4a'));
      const hasStudio = fs.existsSync(path.join(process.cwd(), 'uploads/music/nile_oud.wav'));

      if (hasTamally) {
        database
          .prepare(`
            UPDATE posts
            SET music_url = ?
            WHERE music_url = '/uploads/seed/music_sunset_nile.wav'
              AND (
                COALESCE(music_title, '') LIKE '%تملي معاك%'
                OR COALESCE(music_title, '') LIKE '%عمرو دياب%'
                OR COALESCE(content, '') LIKE '%تملي معاك%'
                OR COALESCE(content, '') LIKE '%عمرو دياب%'
              )
          `)
          .run(tamallyLocal);
      }

      if (hasStudio) {
        const localAudioPosts = database
          .prepare("SELECT id, music_url FROM posts WHERE music_url LIKE '/uploads/%'")
          .all() as Array<{ id: string; music_url: string }>;
        for (const row of localAudioPosts) {
          const absPath = path.join(process.cwd(), String(row.music_url).replace(/^\/+/, ''));
          if (!fs.existsSync(absPath)) {
            database.prepare('UPDATE posts SET music_url = ? WHERE id = ?').run(fallbackStudio, row.id);
          }
        }
      }
    },
  },
  {
    version: 13,
    name: 'v13_stickers_comment_media_pinning',
    up: database => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS user_stickers (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          title TEXT DEFAULT '',
          image_url TEXT NOT NULL,
          audio_url TEXT,
          audio_duration_sec INTEGER DEFAULT 0,
          shape TEXT DEFAULT 'freeform',
          created_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_user_stickers_user_id ON user_stickers(user_id);
      `);

      addColumnIfMissing(database, 'posts', 'sticker_url', 'TEXT');
      addColumnIfMissing(database, 'posts', 'sticker_audio_url', 'TEXT');
      addColumnIfMissing(database, 'post_comments', 'image_url', 'TEXT');
      addColumnIfMissing(database, 'post_comments', 'sticker_url', 'TEXT');
      addColumnIfMissing(database, 'post_comments', 'sticker_audio_url', 'TEXT');
      addColumnIfMissing(database, 'post_comments', 'is_pinned', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'video_comments', 'image_url', 'TEXT');
      addColumnIfMissing(database, 'video_comments', 'sticker_url', 'TEXT');
      addColumnIfMissing(database, 'video_comments', 'sticker_audio_url', 'TEXT');
      addColumnIfMissing(database, 'video_comments', 'is_pinned', 'INTEGER DEFAULT 0');
      addColumnIfMissing(database, 'messages', 'sticker_audio_url', 'TEXT');
    },
  },
  {
    version: 14,
    name: 'v14_tiktok_stickers_favorites_and_user_recovery',
    up: database => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS user_favorite_stickers (
          user_id TEXT NOT NULL,
          sticker_url TEXT NOT NULL,
          sticker_audio_url TEXT,
          title TEXT DEFAULT '',
          media_type TEXT DEFAULT 'image',
          source_sticker_id TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, sticker_url)
        );
        CREATE INDEX IF NOT EXISTS idx_user_fav_stickers_user_id ON user_favorite_stickers(user_id);
      `);
      addColumnIfMissing(database, 'user_stickers', 'media_type', "TEXT DEFAULT 'image'");

      const userCols = getTableColumns(database, 'users');

      // Repair any AI account display names broken by earlier signed bitshift ('... undefined')
      if (userCols.has('is_ai_account') && userCols.has('display_name')) {
        const fallbackSurnames = ['شوقي', 'ناجي', 'صلاح', 'فهمي', 'حلمي', 'علام', 'رمزي', 'شاكر', 'رفعت', 'منصور'];
        const brokenAi = database
          .prepare("SELECT id, display_name FROM users WHERE is_ai_account = 1 AND display_name LIKE '%undefined%'")
          .all() as Array<{ id: string; display_name: string }>;
        brokenAi.forEach((row, idx) => {
          const cleanFirst = String(row.display_name || '').replace(/undefined/gi, '').trim() || 'عضو';
          const fixed = `${cleanFirst} ${fallbackSurnames[idx % fallbackSurnames.length]}`.trim();
          database.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(fixed, row.id);
        });
      }

      // Recover clean member records for any orphan user_ids still referenced by posts/comments/messages/notifications
      // so former accounts never display broken blank labels or 404 profile drawers.
      const orphanQueries: string[] = [];
      if (getTableColumns(database, 'posts').has('user_id')) orphanQueries.push('SELECT user_id AS uid FROM posts');
      if (getTableColumns(database, 'post_comments').has('user_id')) orphanQueries.push('SELECT user_id AS uid FROM post_comments');
      if (getTableColumns(database, 'video_comments').has('user_id')) orphanQueries.push('SELECT user_id AS uid FROM video_comments');
      if (getTableColumns(database, 'messages').has('sender_id')) orphanQueries.push('SELECT sender_id AS uid FROM messages');
      if (getTableColumns(database, 'notifications').has('actor_id')) orphanQueries.push('SELECT actor_id AS uid FROM notifications');

      const orphanRows = orphanQueries.length > 0
        ? (database
            .prepare(`
              SELECT DISTINCT uid FROM (${orphanQueries.join(' UNION ')}) refs
              WHERE uid IS NOT NULL AND uid != '' AND uid != 'lm_ai'
                AND uid NOT IN (SELECT id FROM users)
            `)
            .all() as Array<{ uid: string }>)
        : [];
      for (const orp of orphanRows) {
        const uid = String(orp.uid);
        const tag = uid.replace(/^u_(?:g_)?/, '').slice(0, 6) || 'member';
        const handle = `former_${tag}_${Math.random().toString(36).slice(2, 5)}`.toLowerCase().replace(/[^a-z0-9_]/g, '_');
        const label = 'عضو سابق';
        try {
          if (userCols.has('display_name_en') && userCols.has('is_ai_account') && userCols.has('avatar_initials')) {
            database
              .prepare(`
                INSERT OR IGNORE INTO users (
                  id, username, password, display_name, display_name_en, bio,
                  avatar_color, avatar_initials, verified, is_ai_account, country
                ) VALUES (?, ?, 'archived_account', ?, 'Former Member', 'عضو شارك سابقًا على منصة LM', '#27272A', 'عس', 0, 0, 'EG')
              `)
              .run(uid, handle, label);
          } else {
            database
              .prepare(`
                INSERT OR IGNORE INTO users (id, username, password, display_name)
                VALUES (?, ?, 'archived_account', ?)
              `)
              .run(uid, handle, label);
          }
        } catch {
          // ignore uniqueness conflict
        }
      }

      // Clean leftover device rows whose accounts no longer exist
      try {
        database.exec('DELETE FROM user_devices WHERE user_id NOT IN (SELECT id FROM users);');
      } catch {
        // ignore if user_devices absent in baseline test schema
      }
    },
  },
  {
    version: 15,
    name: 'v15_username_uniqueness_and_ai_meta',
    up(database) {
      addColumnIfMissing(database, 'users', 'last_username_changed_at', 'TEXT');
      addColumnIfMissing(database, 'users', 'last_name_changed_at', 'TEXT');
      addColumnIfMissing(database, 'ai_messages', 'meta_json', 'TEXT');

      // Normalize any legacy case collisions before enforcing case-insensitive unique handle index
      const usersRows = database
        .prepare('SELECT id, username FROM users ORDER BY rowid ASC')
        .all() as Array<{ id: string; username: string }>;
      const seenLower = new Set<string>();
      for (const u of usersRows) {
        const clean = String(u.username || '').trim().toLowerCase() || `user_${u.id.slice(-4)}`;
        if (seenLower.has(clean)) {
          const uniqueHandle = `${clean.slice(0, 18)}_${u.id.replace(/[^a-z0-9]/gi, '').slice(-4).toLowerCase()}`;
          database.prepare('UPDATE users SET username = ? WHERE id = ?').run(uniqueHandle, u.id);
          seenLower.add(uniqueHandle.toLowerCase());
        } else {
          if (clean !== u.username) {
            database.prepare('UPDATE users SET username = ? WHERE id = ?').run(clean, u.id);
          }
          seenLower.add(clean);
        }
      }
      database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_nocase ON users(LOWER(username));');
    },
  },
  {
    version: 16,
    name: 'v16_location_visibility',
    up(database) {
      addColumnIfMissing(database, 'users', 'location_visibility', "TEXT DEFAULT 'public'");
    },
  },
];

export function runMigrations(database: DatabaseSync): {
  currentVersion: number;
  newlyApplied: number[];
} {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT DEFAULT (datetime('now'))
    );
  `);

  const appliedRows = database
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map(r => Number(r.version)));

  const sorted = [...MIGRATIONS].sort((a, b) => a.version - b.version);
  const newlyApplied: number[] = [];

  for (const mig of sorted) {
    if (applied.has(mig.version)) continue;
    database.exec('BEGIN IMMEDIATE;');
    try {
      mig.up(database);
      database
        .prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)')
        .run(mig.version, mig.name);
      database.exec('COMMIT;');
      newlyApplied.push(mig.version);
      applied.add(mig.version);
    } catch (err) {
      try {
        database.exec('ROLLBACK;');
      } catch {
        // ignore rollback error if transaction already closed
      }
      throw new Error(
        `Migration v${mig.version} (${mig.name}) failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const maxVersion = sorted.length > 0 ? sorted[sorted.length - 1].version : 0;
  // Keep PRAGMA user_version at 14 + maxVersion so legacy readers stay >= 13 cleanly
  const targetPragma = Math.max(14, 13 + maxVersion);
  const curPragma = (database.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (curPragma < targetPragma) {
    database.exec(`PRAGMA user_version = ${targetPragma};`);
  }

  return { currentVersion: maxVersion, newlyApplied };
}

export function getMigrationStatus(database: DatabaseSync): {
  migrationVersion: number;
  appliedMigrations: Array<{ version: number; name: string; appliedAt: string }>;
  indexCount: number;
} {
  const rows = database
    .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number; name: string; applied_at: string }>;

  const idxRow = database
    .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
    .get() as { cnt?: number } | undefined;

  return {
    migrationVersion: rows.length > 0 ? Number(rows[rows.length - 1].version) : 0,
    appliedMigrations: rows.map(r => ({
      version: Number(r.version),
      name: String(r.name),
      appliedAt: String(r.applied_at || ''),
    })),
    indexCount: Number(idxRow?.cnt || 0),
  };
}
