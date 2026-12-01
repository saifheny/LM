import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lm_agents_test_'));
const tempDataDir = path.join(tempBase, 'data');
const tempUploadsDir = path.join(tempBase, 'uploads');
fs.mkdirSync(tempDataDir, { recursive: true });
fs.mkdirSync(tempUploadsDir, { recursive: true });
process.env.LM_DATA_DIR = tempDataDir;
process.env.LM_UPLOADS_DIR = tempUploadsDir;

const { db, initDatabase } = await import('../server/db.ts');
const {
  detectAbuseSeverity,
  ensureAgentProfile,
  isAgentBlockingUser,
  recordAgentInteractionOutcome,
  spawnAutonomousAgent,
} = await import('../server/autonomousAgents.ts');
const {
  buildFullUserPlatformSnapshot,
  executeScopedAction,
  runPlatformToolPrepass,
  toolGetUserBlocksAndRelations,
  toolSearchMyChats,
  updateAiPermissions,
} = await import('../server/aiTools.ts');
const { isInternalPlatformQuery, shouldFetchLiveWeb } = await import('../server/webSearch.ts');

describe('Autonomous Agents, Blocking, and Scoped AI Tools', () => {
  beforeAll(() => {
    initDatabase();
    db.prepare(`
      INSERT INTO users (id, username, password, display_name, display_name_en, avatar_color, avatar_initials, is_ai_account)
      VALUES ('u_test_a', 'testa', 'x', 'أحمد تست', 'Test A', '#1E293B', 'أت', 0),
             ('u_test_b', 'testb', 'x', 'مرنا تست', 'Test B', '#1E293B', 'مت', 0),
             ('u_test_c', 'testc', 'x', 'سارة تست', 'Test C', '#1E293B', 'ست', 0)
    `).run();

    // Private DM between B and C (A must never see this!)
    db.prepare(`
      INSERT INTO conversations (id, type, folder, title, dm_key, creator_id, peer_user_id)
      VALUES ('c_dm_bc', 'dm', 'personal', 'مرنا وسارة', 'u_test_b::u_test_c', 'u_test_b', 'u_test_c')
    `).run();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, msg_type)
      VALUES ('m_secret_bc', 'c_dm_bc', 'u_test_b', 'كلام خاص جدا بين مرنا وسارة', 'text')
    `).run();

    // Private DM between A and B (A should find this)
    db.prepare(`
      INSERT INTO conversations (id, type, folder, title, dm_key, creator_id, peer_user_id)
      VALUES ('c_dm_ab', 'dm', 'personal', 'مرنا تست', 'u_test_a::u_test_b', 'u_test_a', 'u_test_b')
    `).run();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, msg_type)
      VALUES ('m_visible_ab', 'c_dm_ab', 'u_test_b', 'أهلا أحمد عامل إيه النهارده', 'text')
    `).run();
  });

  afterAll(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(tempBase, { recursive: true, force: true });
    } catch {
      // ignore Windows temp cleanup lock
    }
  });

  it('detects abuse severity accurately in Arabic and English', () => {
    expect(detectAbuseSeverity('صباح الخير يا ساهر عامل إيه؟')).toBe('none');
    expect(detectAbuseSeverity('انت بوت غبي')).toBe('mild');
    expect(detectAbuseSeverity('يلعن شكلك يا كسم')).toBe('severe');
  });

  it('writes real user_blocks when an autonomous agent decides to block an abusive user', () => {
    const spawned = spawnAutonomousAgent({ temperament: 'blunt_cocky', directive: 'مستقل وجريء' });
    const prof = ensureAgentProfile(spawned.id);
    expect(prof.temperament).toBe('blunt_cocky');
    expect(isAgentBlockingUser(spawned.id, 'u_test_a')).toBe(false);

    const out = recordAgentInteractionOutcome({
      agentId: spawned.id,
      targetUserId: 'u_test_a',
      abuse: 'severe',
      temperament: prof.temperament,
    });
    expect(out.shouldBlockNow).toBe(true);
    expect(isAgentBlockingUser(spawned.id, 'u_test_a')).toBe(true);

    const blk = db
      .prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?')
      .get(spawned.id, 'u_test_a');
    expect(blk).toBeTruthy();
  });

  it('strictly scopes chat search to the requesting user without leaking other users DMs', () => {
    const res = toolSearchMyChats('u_test_a', 'مرنا');
    expect(res.summaryText).toContain('أهلا أحمد عامل إيه النهارده');
    expect(res.summaryText).not.toContain('كلام خاص جدا بين مرنا وسارة');
  });

  it('gates delegated actions behind user permissions and confirmation vs auto-execute', () => {
    updateAiPermissions('u_test_a', {
      autoExecuteActions: false,
      allowSendMessages: false,
      allowAgentControl: true,
    });

    const denied = executeScopedAction('u_test_a', {
      id: 'act_denied',
      tool: 'send_dm',
      title: 'إرسال رسالة',
      description: 'DM',
      targetLabel: 'مرنا تست',
      previewText: 'السلام عليكم',
      params: { targetUserId: 'u_test_b', messageText: 'السلام عليكم' },
    });
    expect(denied.ok).toBe(false);

    updateAiPermissions('u_test_a', { allowSendMessages: true });
    const prepass = runPlatformToolPrepass('u_test_a', 'ابعت لمرنا تست وقولها عاملة إيه النهارده');
    expect(prepass.preparedActions.length).toBeGreaterThan(0);
    expect(prepass.preparedActions[0].previewText).toBe('عاملة إيه النهارده');
    expect(prepass.autoExecutedSummaries).toHaveLength(0);

    const allowed = executeScopedAction('u_test_a', prepass.preparedActions[0]);
    expect(allowed.ok).toBe(true);

    updateAiPermissions('u_test_a', { autoExecuteActions: true });
    const autoPre = runPlatformToolPrepass('u_test_a', 'أنشئ 1 شخصية ذكية تهتم بالموسيقى');
    expect(autoPre.autoExecutedSummaries.length).toBeGreaterThan(0);
  });

  it('exposes real user_blocks & account snapshot, skips external web search, and respects human block boundaries', () => {
    const q = 'ممكن تقولي مين اللي عملي حظر في الدردشة عندي في الخاص؟';
    expect(isInternalPlatformQuery(q)).toBe(true);
    expect(shouldFetchLiveWeb(q, 'ai_tab')).toBe(false);

    // Human user u_test_c blocks u_test_a
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run('u_test_c', 'u_test_a');
    // AI character spawned & blocks u_test_a
    const aiAgent = spawnAutonomousAgent({ temperament: 'sarcastic' });
    recordAgentInteractionOutcome({
      agentId: aiAgent.id,
      targetUserId: 'u_test_a',
      abuse: 'severe',
      temperament: 'sarcastic',
    });

    const blocks = toolGetUserBlocksAndRelations('u_test_a');
    expect(blocks.blockedByList.length).toBeGreaterThanOrEqual(2);
    expect(blocks.summaryText).toContain('سارة تست');
    expect(blocks.summaryText).toContain(aiAgent.displayName);

    const snapshot = buildFullUserPlatformSnapshot('u_test_a');
    expect(snapshot).toContain('أحمد تست');
    expect(snapshot).toContain(aiAgent.displayName);

    // Cannot bypass human blocker u_test_c, CAN mediate AI character block when allowAgentControl=1
    updateAiPermissions('u_test_a', { allowAgentControl: true });
    const humanUnblock = executeScopedAction('u_test_a', {
      id: 'act_h',
      tool: 'unblock_user',
      title: 'فك الحظر',
      description: 'unblock human',
      targetLabel: 'سارة تست',
      previewText: 'فك',
      params: { targetUserId: 'u_test_c' },
    });
    expect(humanUnblock.ok).toBe(false);

    const aiUnblock = executeScopedAction('u_test_a', {
      id: 'act_ai',
      tool: 'unblock_user',
      title: 'فك الحظر',
      description: 'unblock ai',
      targetLabel: aiAgent.displayName,
      previewText: 'فك',
      params: { targetUserId: aiAgent.id },
    });
    expect(aiUnblock.ok).toBe(true);
    expect(isAgentBlockingUser(aiAgent.id, 'u_test_a')).toBe(false);
  });
});
