import type { DatabaseSync } from 'node:sqlite';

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
