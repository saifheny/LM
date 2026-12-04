import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UserProfile, ProviderConfig } from './types.ts';
import { restoreDatabaseSnapshotIfConfigured } from './cloudPersistence.ts';
import { addColumnIfMissing, runMigrations } from './migrations.ts';
import { hashPassword } from './authSecurity.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.LM_DATA_DIR
  ? path.resolve(process.env.LM_DATA_DIR)
  : path.resolve(__dirname, '../data');
export const UPLOADS_DIR = process.env.LM_UPLOADS_DIR
  ? path.resolve(process.env.LM_UPLOADS_DIR)
  : path.resolve(__dirname, '../uploads');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'lm.db');
await restoreDatabaseSnapshotIfConfigured(DB_PATH);

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

export function initDatabase() {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      display_name TEXT NOT NULL,
      display_name_en TEXT NOT NULL,
      bio TEXT DEFAULT '',
      avatar_color TEXT NOT NULL,
      avatar_initials TEXT NOT NULL,
      avatar_url TEXT,
      cover_url TEXT,
      location TEXT DEFAULT 'القاهرة',
      website TEXT DEFAULT '',
      verified INTEGER DEFAULT 0,
      vip_tier INTEGER DEFAULT 0,
      priority_support INTEGER DEFAULT 0,
      rank_id TEXT DEFAULT 'soldier',
      supreme_title TEXT,
      ai_tier TEXT DEFAULT 'free',
      ai_used_today INTEGER DEFAULT 0,
      ad_removal_json TEXT DEFAULT '{"videos":false,"largeGroups":false,"ai":false,"investment":false}',
      custom_app_name TEXT DEFAULT 'LM',
      custom_app_icon TEXT DEFAULT 'default',
      theme TEXT DEFAULT 'obsidian',
      country TEXT DEFAULT 'EG',
      travel_exception_active INTEGER DEFAULT 0,
      travel_exception_note TEXT,
      months_abroad INTEGER DEFAULT 0,
      target_country TEXT,
      demo_balance_egp REAL DEFAULT 25000,
      creator_earnings_egp REAL DEFAULT 0,
      followers_count INTEGER DEFAULT 0,
      following_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      media_url TEXT NOT NULL,
      caption TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      topic TEXT DEFAULT 'عام',
      content TEXT NOT NULL,
      media_url TEXT,
      media_urls_json TEXT DEFAULT '[]',
      poll_json TEXT,
      location TEXT DEFAULT 'القاهرة',
      score INTEGER DEFAULT 0,
      likes_count INTEGER DEFAULT 0,
      comments_count INTEGER DEFAULT 0,
      shares_count INTEGER DEFAULT 0,
      is_edited INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS post_votes (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      vote INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_poll_votes (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      option_id TEXT NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_likes (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_saves (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_reactions (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      reaction TEXT NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      parent_id TEXT,
      content TEXT DEFAULT '',
      audio_url TEXT,
      audio_duration_sec INTEGER DEFAULT 6,
      transcript TEXT,
      ai_summoned INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS short_videos (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      tags TEXT DEFAULT '',
      audio_title TEXT DEFAULT 'Original Sound — Cairo Studio',
      video_url TEXT,
      poster_url TEXT,
      scene_preset TEXT DEFAULT 'cairo-skyline',
      duration_sec INTEGER DEFAULT 15,
      likes_count INTEGER DEFAULT 0,
      comments_count INTEGER DEFAULT 0,
      saves_count INTEGER DEFAULT 0,
      shares_count INTEGER DEFAULT 0,
      views_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS video_likes (
      video_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (video_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS video_saves (
      video_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      PRIMARY KEY (video_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS content_shares (
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      channel TEXT DEFAULT 'link',
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (target_type, target_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS user_devices (
      device_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      device_name TEXT DEFAULT 'Unknown Device',
      platform TEXT DEFAULT '',
      browser TEXT DEFAULT '',
      screen_info TEXT DEFAULT '',
      timezone TEXT DEFAULT '',
      last_ip TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      last_seen_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (device_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS video_comments (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      parent_id TEXT,
      content TEXT DEFAULT '',
      audio_url TEXT,
      audio_duration_sec INTEGER DEFAULT 6,
      transcript TEXT,
      ai_summoned INTEGER DEFAULT 0,
      likes_count INTEGER DEFAULT 0,
      liked_by_json TEXT DEFAULT '[]',
      is_edited INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      folder TEXT DEFAULT 'personal',
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      avatar_color TEXT DEFAULT '#27272A',
      avatar_url TEXT,
      online_text TEXT DEFAULT 'متصل الآن',
      pinned_message TEXT,
      pinned_message_id TEXT,
      is_pinned INTEGER DEFAULT 0,
      unread_count INTEGER DEFAULT 0,
      is_large_group INTEGER DEFAULT 0,
      is_encrypted INTEGER DEFAULT 1,
      ai_enabled INTEGER DEFAULT 0,
      creator_id TEXT,
      dm_key TEXT,
      peer_user_id TEXT,
      member_count INTEGER DEFAULT 2,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      content TEXT NOT NULL,
      msg_type TEXT DEFAULT 'text',
      media_url TEXT,
      audio_duration_sec INTEGER DEFAULT 0,
      transcript TEXT,
      is_spoiler INTEGER DEFAULT 0,
      auto_sensitive INTEGER DEFAULT 0,
      is_edited INTEGER DEFAULT 0,
      ai_summoned INTEGER DEFAULT 0,
      reply_to_id TEXT,
      reply_sender TEXT,
      reply_text TEXT,
      reactions_json TEXT DEFAULT '{}',
      ai_consent_ref TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS live_rooms (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      video_url TEXT,
      scene_preset TEXT NOT NULL,
      viewers_count INTEGER DEFAULT 4280,
      highlights_enabled INTEGER DEFAULT 1,
      cooldown_sec INTEGER DEFAULT 10,
      platform_cut_pct INTEGER DEFAULT 25,
      total_gifts_egp REAL DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      amount_egp REAL NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT DEFAULT 'posted_sandbox',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_security_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      decision TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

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

    CREATE TABLE IF NOT EXISTS ai_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      company_id TEXT DEFAULT 'gemini',
      model_id TEXT DEFAULT 'gemini-3.8-flash',
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      audio_url TEXT,
      transcript TEXT,
      company_id TEXT,
      model_label TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES ai_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_follows (
      follower_id TEXT NOT NULL,
      following_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (follower_id, following_id)
    );

    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id TEXT NOT NULL,
      blocked_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      ref_tab TEXT DEFAULT 'social',
      ref_id TEXT,
      is_read INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_interactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      author_id TEXT,
      action TEXT NOT NULL,
      keywords_json TEXT DEFAULT '[]',
      weight REAL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      reporter_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(target_type, target_id, reporter_id)
    );

    CREATE TABLE IF NOT EXISTS story_reactions (
      id TEXT PRIMARY KEY,
      story_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      reaction TEXT NOT NULL,
      count INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(story_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_reposts (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS user_audio_tracks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      duration_sec INTEGER DEFAULT 15,
      kind TEXT DEFAULT 'upload',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS call_logs (
      id TEXT PRIMARY KEY,
      room_code TEXT UNIQUE NOT NULL,
      conv_id TEXT,
      host_id TEXT NOT NULL,
      peer_id TEXT,
      title TEXT NOT NULL,
      call_scope TEXT DEFAULT 'dm',
      join_mode TEXT DEFAULT 'open',
      invited_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS story_views (
      story_id TEXT NOT NULL,
      viewer_id TEXT NOT NULL,
      viewed_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (story_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS user_stickers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT DEFAULT '',
      image_url TEXT NOT NULL,
      audio_url TEXT,
      audio_duration_sec INTEGER DEFAULT 0,
      shape TEXT DEFAULT 'freeform',
      media_type TEXT DEFAULT 'image',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_user_stickers_user_id ON user_stickers(user_id);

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

    CREATE TABLE IF NOT EXISTS post_comment_likes (
      comment_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (comment_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS conversation_ai_consents (
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS ai_pending_actions (
      id TEXT PRIMARY KEY,
      ai_user_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      conv_id TEXT,
      reply_to_comment_id TEXT,
      trigger_user_id TEXT,
      context_json TEXT,
      due_at_ms INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audio_transcripts (
      url TEXT PRIMARY KEY,
      transcript TEXT NOT NULL,
      chunks_count INTEGER DEFAULT 1,
      duration_sec INTEGER DEFAULT 0,
      model_used TEXT DEFAULT 'lm',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audio_song_ids (
      url TEXT PRIMARY KEY,
      title TEXT,
      artist TEXT,
      status TEXT DEFAULT 'none',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      status TEXT DEFAULT 'joined',
      joined_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (conversation_id, user_id)
    );
  `);

  // Apply versioned transactional schema migrations & performance indexes safely
  runMigrations(db);
  addColumnIfMissing(db, 'messages', 'ai_private_for_user_id', 'TEXT');
  addColumnIfMissing(db, 'post_comments', 'ai_reaction', 'TEXT');
  addColumnIfMissing(db, 'video_comments', 'ai_reaction', 'TEXT');
  addColumnIfMissing(db, 'ai_permissions', 'last_checkin_at', 'TEXT');
  addColumnIfMissing(db, 'ai_permissions', 'last_checkin_text', 'TEXT');

  // Ensure vertical Live feed has at least 4 rich rooms to swipe through
  const liveCount = (db.prepare('SELECT COUNT(*) as c FROM live_rooms WHERE is_active = 1').get() as { c: number }).c;
  if (liveCount > 0 && liveCount < 4) {
    db.prepare(`
      INSERT OR IGNORE INTO live_rooms (id, host_id, title, category, video_url, scene_preset, viewers_count, is_active)
      VALUES
        ('live_3', 'u_karim', 'مراجعة أحدث تقنيات الذكاء الاصطناعي والبرمجة 2026', 'تقنية', '/uploads/seed/reel3.mp4', 'tech-studio', 3640, 1),
        ('live_4', 'u_nour', 'جولة ليلية هادئة وتصوير سينمائي على الكورنيش', 'تصوير', '/uploads/seed/reel4.mp4', 'nile-night', 2190, 1)
    `).run();
  }

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount === 0) {
    seedInitialData();
  }
}

function seedInitialData() {
  const defaultDemoHash = hashPassword('123456');
  const insertUser = db.prepare(`
    INSERT INTO users (
      id, username, password, display_name, display_name_en, bio,
      avatar_color, avatar_initials, avatar_url, cover_url, location, website, verified, country,
      demo_balance_egp, creator_earnings_egp, followers_count, following_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run(
    'u_youssef', 'youssef', defaultDemoHash, 'يوسف المنصوري', 'Youssef El-Mansoury',
    'مهندس منتجات وأنظمة مفتوحة المصدر • بناء الجيل القادم من المنصات الذكية',
    '#27272A', 'يم', '/uploads/seed/avatar_youssef.jpg', '/uploads/seed/post_cairo.jpg', 'القاهرة، مصر', 'https://lm.app/youssef', 1, 'EG', 48500, 12400, 284900, 310
  );

  insertUser.run(
    'u_mariam', 'mariam', defaultDemoHash, 'مريم الشريف', 'Mariam El-Sherif',
    'مخرجة بصرية ومقدمة بثوث مباشرة • سينما وإضاءة ليلية في القاهرة',
    '#27272A', 'مش', '/uploads/seed/avatar_mariam.jpg', '/uploads/seed/post_studio.jpg', 'الزمالك، القاهرة', 'https://lm.app/mariam', 1, 'EG', 15200, 34900, 192400, 520
  );

  insertUser.run(
    'u_karim', 'karim', defaultDemoHash, 'كريم فؤاد', 'Karim Fouad',
    'تقنية وإعلام رقمي • بين نيويورك والقاهرة',
    '#27272A', 'كف', '/uploads/seed/avatar_karim.jpg', '/uploads/seed/post_tech1.jpg', 'نيويورك / القاهرة', 'https://lm.app/karim', 1, 'US', 31000, 6200, 94200, 184
  );

  insertUser.run(
    'u_nour', 'nour', defaultDemoHash, 'نور حسن', 'Nour Hassan',
    'مصورة سينمائية وصانعة محتوى • تفاصيل هادئة وإيقاع بصري',
    '#27272A', 'نح', '/uploads/seed/avatar_nour.jpg', '/uploads/seed/post_nile.jpg', 'الإسكندرية، مصر', '', 1, 'EG', 4300, 1850, 67800, 412
  );

  insertUser.run(
    'u_omar', 'omar', defaultDemoHash, 'عمر طارق', 'Omar Tarek',
    'مهندس صوتيات ومطور مفتوح المصدر',
    '#27272A', 'عط', '/uploads/seed/avatar_omar.jpg', '/uploads/seed/post_studio.jpg', 'المعادي، القاهرة', '', 0, 'EG', 5400, 0, 5420, 290
  );

  const insertStory = db.prepare('INSERT INTO stories (id, user_id, media_url, caption) VALUES (?, ?, ?, ?)');
  insertStory.run('s_1', 'u_mariam', '/uploads/seed/story_1.jpg', 'كواليس السيت أب قبل البث المباشر');
  insertStory.run('s_2', 'u_youssef', '/uploads/seed/post_cairo.jpg', 'القاهرة وقت الغروب');
  insertStory.run('s_3', 'u_nour', '/uploads/seed/story_2.jpg', 'تلوين الفيلم القصير الجديد');
  insertStory.run('s_4', 'u_karim', '/uploads/seed/story_3.jpg', 'لقطات من المكتب');

  const minutesAgoIso = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();

  const insertPost = db.prepare(`
    INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, poll_json, location, score, likes_count, comments_count, shares_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertPost.run(
    'p_1', 'u_nour', 'عام',
    'الغروب من فوق النيل النهاردة كان لوحة سينمائية هادية جدًا. لقطتين بدون أي فلاتر، إيه رأيكم في توازن الإضاءة؟',
    '/uploads/seed/post_cairo.jpg', JSON.stringify(['/uploads/seed/post_cairo.jpg', '/uploads/seed/post_nile.jpg']),
    null, 'الزمالك، القاهرة', 1420, 1420, 3, 214, minutesAgoIso(14)
  );

  insertPost.run(
    'p_2', 'u_mariam', 'عام',
    'خلصنا معايرة الصوت في الاستوديو.. البث المباشر شغال دلوقتي بجودة نقية وبدون أي تأخير.',
    '/uploads/seed/post_studio.jpg', JSON.stringify(['/uploads/seed/post_studio.jpg']),
    null, 'الشيخ زايد', 984, 984, 2, 128, minutesAgoIso(42)
  );

  const poll1 = JSON.stringify({
    question: 'ما أكثر ميزة تستخدمها يوميًا؟',
    options: [
      { id: 'opt_1', text: 'المحادثات السريعة والرسائل الصوتية', votes: 614 },
      { id: 'opt_2', text: 'الفيديوهات القصيرة والبث المباشر', votes: 519 },
      { id: 'opt_3', text: 'المساعد الذكي والترجمة الفورية', votes: 428 },
    ],
  });

  insertPost.run(
    'p_3', 'u_youssef', 'عام',
    'التجربة الأنظف دائمًا هي اللي بتسيب الصورة والمحتوى يتكلموا بدون زحمة عناصر حولهم.',
    null, '[]', poll1, 'القاهرة', 815, 815, 2, 95, minutesAgoIso(60)
  );

  insertPost.run(
    'p_4', 'u_karim', 'عام',
    'الجيل الجديد من معالجات الهواتف والذكاء الاصطناعي المحلي بيغير شكل التطبيقات بالكامل في 2026.',
    '/uploads/seed/post_tech1.jpg', JSON.stringify(['/uploads/seed/post_tech1.jpg', '/uploads/seed/post_tech2.jpg']),
    null, 'نيويورك • القاهرة', 642, 642, 1, 88, minutesAgoIso(120)
  );

  const insertPostComment = db.prepare(`
    INSERT INTO post_comments (id, post_id, user_id, parent_id, content, audio_url, audio_duration_sec, transcript, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPostComment.run('pc_1', 'p_1', 'u_mariam', null, 'الكادر الثاني على النيل تحفة بجد، توزيع الظلال ممتاز.', null, 0, null, minutesAgoIso(11));
  insertPostComment.run('pc_2', 'p_1', 'u_nour', 'pc_1', '', '/uploads/seed/voice_note_1.wav', 6, 'شكرًا يا مريم! صورتها بعد الغروب بثماني دقائق بعدسة 35mm.', minutesAgoIso(8));
  insertPostComment.run('pc_3', 'p_1', 'u_karim', null, 'الألوان الطبيعية دايمًا بتكسب.', null, 0, null, minutesAgoIso(5));
  insertPostComment.run('pc_4', 'p_2', 'u_omar', null, 'العزل الصوتي الجديد فرق جدًا في وضوح الترددات.', null, 0, null, minutesAgoIso(25));
  insertPostComment.run('pc_5', 'p_2', 'u_youssef', null, 'منتظرين البث!', null, 0, null, minutesAgoIso(15));
  insertPostComment.run('pc_6', 'p_3', 'u_karim', null, 'البساطة والسرعة أهم من أي شيء.', null, 0, null, minutesAgoIso(30));
  insertPostComment.run('pc_7', 'p_3', 'u_mariam', null, 'متفقة تمامًا.', null, 0, null, minutesAgoIso(18));
  insertPostComment.run('pc_8', 'p_4', 'u_youssef', null, 'نقلة حقيقية في الأداء على الأجهزة.', null, 0, null, minutesAgoIso(60));

  const insertVideo = db.prepare(`
    INSERT INTO short_videos (
      id, user_id, title, description, tags, audio_title, video_url, poster_url,
      duration_sec, likes_count, comments_count, saves_count, shares_count, views_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertVideo.run(
    'v_1', 'u_mariam',
    'لما الإضاءة والموسيقى يندمجوا في لحظة واحدة داخل الاستوديو — كواليس تصوير أحدث تجربة بصرية وإخراجية مع الفريق بالكامل باستخدام عدسات سينمائية وإضاءة ليلية طبيعية في قلب القاهرة ✨',
    'أقوى لقطة صورناها الأسبوع ده من الاستوديو', '#تصوير #سينما #القاهرة #إخراج #إضاءة', 'Cairo Midnight — Mariam Studio', '/uploads/seed/reel1.mp4', '/uploads/seed/post_studio.jpg', 15, 248900, 4, 31400, 12800, 1950000
  );
  insertVideo.run('v_2', 'u_nour', 'صوت المية والهوا بس بدون أي صخب', 'فصلان آخر الأسبوع', '#سفر #هدوء #طبيعة', 'Ocean Breeze — Nour Original', '/uploads/seed/reel2.mp4', '/uploads/seed/post_nile.jpg', 15, 164200, 2, 24100, 7430, 1120000);
  insertVideo.run('v_3', 'u_karim', 'طريق مفتوح وموسيقى آخر الليل', 'التجربة الكاملة على الطريق الساحلي', '#ليل #طريق #موسيقى', 'Nightrunner — Synth', '/uploads/seed/reel3.mp4', '/uploads/seed/post_tech1.jpg', 15, 92400, 1, 11900, 4120, 840000);
  insertVideo.run('v_4', 'u_youssef', 'التفاصيل البسيطة بتصنع كل الفارق', 'لقطات من يوم شغل مكثف', '#تصميم #تقنية #مصر', 'Focus Flow — Youssef', '/uploads/seed/reel4.mp4', '/uploads/seed/post_cairo.jpg', 15, 312000, 3, 52800, 19400, 2840000);

  const insertVidComment = db.prepare(`
    INSERT INTO video_comments (id, video_id, user_id, parent_id, content, audio_url, audio_duration_sec, transcript, likes_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertVidComment.run('vc_1', 'v_1', 'u_youssef', null, 'الكادر وتدريج الإضاءة في حتة تانية خالص', null, 0, null, 842, minutesAgoIso(12));
  insertVidComment.run('vc_2', 'v_1', 'u_mariam', 'vc_1', '', '/uploads/seed/voice_note_1.wav', 6, 'شكرًا جدًا يا يوسف! صورناها بعد الغروب بدقايق بإضاءة طبيعية بالكامل.', 219, minutesAgoIso(9));
  insertVidComment.run('vc_3', 'v_1', 'u_nour', 'vc_1', 'عدسة الـ 35mm فرقت جدًا في العمق هنا.', null, 0, null, 94, minutesAgoIso(5));
  insertVidComment.run('vc_4', 'v_1', 'u_karim', null, '', '/uploads/seed/voice_note_1.wav', 6, 'الموسيقى راكبة على حركة الكاميرا بالملي، مستوى عالمي.', 315, minutesAgoIso(18));

  const insertConv = db.prepare(`
    INSERT INTO conversations (
      id, type, folder, title, description, avatar_color, avatar_url,
      online_text, pinned_message, is_pinned, unread_count, is_encrypted, member_count, ai_enabled, creator_id, dm_key, peer_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertConv.run('c_mariam', 'dm', 'personal', 'مريم الشريف', 'Visual Director & Live Host', '#27272A', '/uploads/seed/avatar_mariam.jpg', 'متصل الآن', 'بروفة الصوت الساعة 8:30 قبل البث المباشر', 1, 2, 1, 2, 0, 'u_youssef', 'u_mariam::u_youssef', 'u_mariam');
  insertConv.run('c_karim', 'dm', 'personal', 'كريم فؤاد', 'NYC / Cairo', '#27272A', '/uploads/seed/avatar_karim.jpg', 'متصل الآن', null, 1, 1, 1, 2, 0, 'u_youssef', 'u_karim::u_youssef', 'u_karim');
  insertConv.run('c_nour', 'dm', 'personal', 'نور حسن', 'Cinematographer', '#27272A', '/uploads/seed/avatar_nour.jpg', 'آخر ظهور منذ دقيقتين', null, 0, 0, 1, 2, 0, 'u_youssef', 'u_nour::u_youssef', 'u_nour');
  insertConv.run('c_founders', 'community', 'channels', 'Cairo Builders & Tech', 'مجتمع المطورين وصناع المحتوى', '#27272A', '/uploads/seed/post_cairo.jpg', '18,940 عضو • 1,120 متصل', 'لقاء الأسبوع القادم في الزمالك يوم الخميس الساعة 7 مساءً', 0, 3, 0, 18940, 1, 'u_youssef', null, null);
  insertConv.run('c_lm_core', 'group', 'groups', 'استوديو الإنتاج والتصوير', 'تنسيق التصوير والموسيقى', '#27272A', '/uploads/seed/post_studio.jpg', '14 عضو • 6 متصلين', null, 0, 0, 1, 14, 0, 'u_youssef', null, null);

  const insertFollow = db.prepare('INSERT OR REPLACE INTO user_follows (follower_id, following_id) VALUES (?, ?)');
  insertFollow.run('u_youssef', 'u_mariam');
  insertFollow.run('u_mariam', 'u_youssef');
  insertFollow.run('u_karim', 'u_youssef');

  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, user_id, actor_id, type, text, ref_tab, ref_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertNotif.run('n_seed_1', 'u_youssef', 'u_mariam', 'message', 'أرسلت لك رسالة صوتية جديدة في الدردشة', 'chat', 'c_mariam', 0, minutesAgoIso(5));
  insertNotif.run('n_seed_2', 'u_youssef', 'u_karim', 'react', 'تفاعل مع منشورك الأخير في المجتمع', 'social', 'p_1', 0, minutesAgoIso(14));

  const insertPostRx = db.prepare('INSERT OR REPLACE INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)');
  insertPostRx.run('p_1', 'u_mariam', 'love');
  insertPostRx.run('p_1', 'u_karim', 'fire');
  insertPostRx.run('p_1', 'u_nour', 'wow');
  insertPostRx.run('p_2', 'u_youssef', 'love');
  insertPostRx.run('p_2', 'u_karim', 'like');
  insertPostRx.run('p_3', 'u_mariam', 'fire');
  insertPostRx.run('p_3', 'u_nour', 'zap');
  insertPostRx.run('p_4', 'u_karim', 'like');

  const insertMsg = db.prepare(`
    INSERT INTO messages (
      id, conversation_id, sender_id, content, msg_type, media_url, transcript,
      is_spoiler, reply_to_id, reply_sender, reply_text, reactions_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertMsg.run('m_1', 'c_mariam', 'u_mariam', 'Just finished color grading the sunset frame — sending it to you now.', 'image', '/uploads/seed/post_cairo.jpg', null, 0, null, null, null, JSON.stringify({ heart: ['u_youssef'], fire: ['u_youssef', 'u_mariam'] }), minutesAgoIso(32));
  insertMsg.run('m_2', 'c_mariam', 'u_youssef', 'الإضاءة وتفاصيل السما ممتازة، اعتمدي الزاوية دي للبرومو.', 'text', null, null, 0, 'm_1', 'مريم الشريف', 'Just finished color grading the sunset frame', JSON.stringify({ thumbs: ['u_mariam'] }), minutesAgoIso(30));
  insertMsg.run('m_3', 'c_mariam', 'u_mariam', 'رسالة صوتية', 'audio', '/uploads/seed/voice_note_1.wav', 'كل حاجة جاهزة تمامًا، المايك والكاميرا اتظبطوا وهنطلع في الميعاد بالثانية.', 0, null, null, null, JSON.stringify({ zap: ['u_youssef'] }), minutesAgoIso(28));
  insertMsg.run('m_4', 'c_mariam', 'u_mariam', 'رسالة فيديو دائرية', 'video_note', '/uploads/seed/reel2.mp4', null, 0, null, null, null, JSON.stringify({ fire: ['u_youssef'] }), minutesAgoIso(26));

  insertMsg.run('m_5', 'c_karim', 'u_karim', 'Hey! Just finished testing the new release in New York — performance feels super fast and clean. Are we ready for tonight?', 'text', null, null, 0, null, null, null, JSON.stringify({ zap: ['u_youssef'], hundred: ['u_karim'] }), minutesAgoIso(55));
  insertMsg.run('m_6', 'c_nour', 'u_nour', 'بعتلك النسخة النهائية من المونتاج، قول لي رأيك في الإيقاع.', 'text', null, null, 0, null, null, null, '{}', minutesAgoIso(85));
  insertMsg.run('m_7', 'c_founders', 'u_youssef', 'مساء النور جميعًا — شاركونا أحدث المشاريع المفتوحة اللي شغالين عليها الأسبوع ده.', 'text', null, null, 0, null, null, null, JSON.stringify({ fire: ['u_mariam', 'u_karim'], heart: ['u_nour'] }), minutesAgoIso(140));

  const insertLive = db.prepare(`
    INSERT INTO live_rooms (id, host_id, title, category, video_url, scene_preset, viewers_count, highlights_enabled, cooldown_sec, platform_cut_pct, total_gifts_egp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertLive.run('live_1', 'u_mariam', 'سهرة القاهرة المباشرة • صوتيات وسينما', 'مباشر', '/uploads/seed/reel1.mp4', 'cairo-studio', 4820, 1, 10, 25, 18400);
  insertLive.run('live_2', 'u_karim', 'جولة ليلية وموسيقى حية', 'موسيقى', '/uploads/seed/reel3.mp4', 'night-drive', 2390, 1, 10, 25, 9750);
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  let adRemoval = { videos: false, largeGroups: false, ai: false, investment: false };
  try { adRemoval = JSON.parse(String(row.ad_removal_json || '{}')); } catch { /* ignore */ }
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    displayNameEn: String(row.display_name_en),
    bio: String(row.bio || ''),
    avatarColor: String(row.avatar_color),
    avatarInitials: String(row.avatar_initials),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    coverUrl: row.cover_url ? String(row.cover_url) : null,
    location: String(row.location || ''),
    locationVisibility: row.location_visibility === 'private' ? 'private' : 'public',
    website: String(row.website || ''),
    pinnedPostId: row.pinned_post_id ? String(row.pinned_post_id) : null,
    isPrivate: Boolean(row.is_private),
    hideOnline: Boolean(row.hide_online),
    isAiAccount: Boolean(row.is_ai_account),
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    aiConsentAccepted: row.ai_consent_accepted === undefined || row.ai_consent_accepted === null ? true : Boolean(row.ai_consent_accepted),
    mediaReuseConsent: row.media_reuse_consent === undefined || row.media_reuse_consent === null ? true : Boolean(row.media_reuse_consent),
    verified: Boolean(row.verified),
    vipTier: 0,
    prioritySupport: false,
    rankId: 'soldier',
    supremeTitle: null,
    aiTier: 'free',
    aiUsedToday: Number(row.ai_used_today || 0),
    adRemoval,
    customAppName: 'LM',
    customAppIcon: 'default',
    theme: 'obsidian',
    country: String(row.country || 'EG') as UserProfile['country'],
    travelExceptionActive: false,
    travelExceptionNote: null,
    monthsAbroad: 0,
    targetCountry: null,
    demoBalanceEgp: Number(row.demo_balance_egp || 0),
    creatorEarningsEgp: Number(row.creator_earnings_egp || 0),
    followersCount: Number(row.followers_count || 0),
    followingCount: Number(row.following_count || 0),
    lastUsernameChangedAt: row.last_username_changed_at ? String(row.last_username_changed_at) : null,
    lastNameChangedAt: row.last_name_changed_at ? String(row.last_name_changed_at) : null,
    createdAt: String(row.created_at),
  };
}

const PROVIDERS_FILE = path.join(DATA_DIR, 'providers.json');
const MASTER_KEY_FILE = path.join(DATA_DIR, '.lm_master_key');

const SECRET_PROVIDER_FIELDS: Array<keyof ProviderConfig> = [
  'geminiApiKey',
  'openaiApiKey',
  'anthropicApiKey',
  'deepseekApiKey',
  'xaiApiKey',
  'mistralApiKey',
  'groqApiKey',
  'openrouterApiKey',
  'perplexityApiKey',
  'togetherApiKey',
  'cohereApiKey',
  'huggingfaceApiKey',
  'livekitApiKey',
  'livekitApiSecret',
];

function getMasterKeyBuffer(): Buffer {
  const envSecret = process.env.LM_MASTER_KEY;
  if (envSecret && envSecret.trim()) {
    return crypto.createHash('sha256').update(envSecret.trim()).digest();
  }
  if (fs.existsSync(MASTER_KEY_FILE)) {
    try {
      const hex = fs.readFileSync(MASTER_KEY_FILE, 'utf-8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    } catch {
      // regenerate cleanly below
    }
  }
  const fresh = crypto.randomBytes(32);
  try {
    fs.writeFileSync(MASTER_KEY_FILE, fresh.toString('hex'), { encoding: 'utf-8', mode: 0o600 });
  } catch {
    fs.writeFileSync(MASTER_KEY_FILE, fresh.toString('hex'), 'utf-8');
  }
  return fresh;
}

function encryptSecretValue(plain: string): string {
  if (!plain) return '';
  if (plain.startsWith('enc:v1:')) return plain;
  const key = getMasterKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecretValue(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith('enc:v1:')) return stored;
  const parts = stored.split(':');
  if (parts.length !== 5) return '';
  try {
    const key = getMasterKeyBuffer();
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const data = Buffer.from(parts[4], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]);
    return out.toString('utf8');
  } catch {
    return '';
  }
}

export function loadProviderConfig(): ProviderConfig {
  const defaults: ProviderConfig = {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
    deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
    xaiApiKey: process.env.XAI_API_KEY || '',
    mistralApiKey: process.env.MISTRAL_API_KEY || '',
    groqApiKey: process.env.GROQ_API_KEY || '',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    perplexityApiKey: process.env.PERPLEXITY_API_KEY || '',
    togetherApiKey: process.env.TOGETHER_API_KEY || '',
    cohereApiKey: process.env.COHERE_API_KEY || '',
    huggingfaceApiKey: process.env.HF_TOKEN || '',
    ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
    livekitUrl: process.env.LIVEKIT_URL || '',
    livekitApiKey: process.env.LIVEKIT_API_KEY || '',
    livekitApiSecret: process.env.LIVEKIT_API_SECRET || '',
    meilisearchUrl: process.env.MEILISEARCH_URL || '',
    blnkUrl: process.env.BLNK_URL || '',
    matrixUrl: process.env.MATRIX_HOMESERVER_URL || '',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-3.8-flash',
  };
  if (fs.existsSync(PROVIDERS_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf-8')) as Record<string, string>;
      const merged: ProviderConfig = { ...defaults };
      let hasLegacyPlaintextSecret = false;
      for (const [k, v] of Object.entries(saved)) {
        if (typeof v !== 'string') continue;
        const field = k as keyof ProviderConfig;
        if (SECRET_PROVIDER_FIELDS.includes(field)) {
          if (v && !v.startsWith('enc:v1:')) hasLegacyPlaintextSecret = true;
          const plain = decryptSecretValue(v);
          if (plain) (merged as unknown as Record<string, string>)[field] = plain;
        } else if (v) {
          (merged as unknown as Record<string, string>)[field] = v;
        }
      }
      if (hasLegacyPlaintextSecret) {
        const encryptedDump: Record<string, string> = { ...saved };
        for (const sf of SECRET_PROVIDER_FIELDS) {
          const val = String(encryptedDump[sf] || '');
          if (val) encryptedDump[sf] = encryptSecretValue(val);
        }
        try {
          fs.writeFileSync(PROVIDERS_FILE, JSON.stringify(encryptedDump, null, 2), 'utf-8');
        } catch {
          // ignore write error
        }
      }
      return merged;
    } catch {
      return defaults;
    }
  }
  return defaults;
}

export function saveProviderConfig(patch: Partial<ProviderConfig>): ProviderConfig {
  const current = loadProviderConfig();
  const next = { ...current, ...patch };
  const serialized: Record<string, string> = { ...(next as unknown as Record<string, string>) };
  for (const sf of SECRET_PROVIDER_FIELDS) {
    const val = String(serialized[sf] || '');
    serialized[sf] = val ? encryptSecretValue(val) : '';
  }
  fs.writeFileSync(PROVIDERS_FILE, JSON.stringify(serialized, null, 2), 'utf-8');
  return next;
}
