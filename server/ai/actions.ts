import { v4 as uuid } from 'uuid';
import { db } from '../db.ts';
import { rememberAgentFact } from '../agentMemory.ts';
import { spawnAutonomousAgent, TEMPERAMENT_GUIDES, type AgentTemperament } from '../autonomousAgents.ts';
import { emitConversationEvent } from '../services/chatHelpers.ts';
import { createNotification } from '../services/common.ts';
import { broadcast } from '../services/realtime.ts';
import { getAiPermissions, type PendingAiAction } from './permissions.ts';

export interface PublishedPostBubbleSummary {
  id: string;
  content: string;
  mediaUrl?: string | null;
  mediaSourceLabel?: string | null;
  topic: string;
  authorName: string;
  createdAt: string;
}

function normalizeActionMediaUrl(raw?: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/uploads/') || /^https:\/\//i.test(trimmed)) {
    return trimmed.slice(0, 600);
  }
  return null;
}

/**
 * Executes a validated platform action on behalf of the authenticated actorUserId.
 */
export function executeScopedAction(
  actorUserId: string,
  action: PendingAiAction
): { ok: boolean; message: string; refId?: string; publishedPost?: PublishedPostBubbleSummary } {
  if (!actorUserId || actorUserId === 'lm_ai') {
    return { ok: false, message: 'مطلوب حساب مستخدم صالح لتنفيذ الأمر.' };
  }
  const perms = getAiPermissions(actorUserId);
  const actor = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(actorUserId) as { id: string; display_name: string } | undefined;
  if (!actor) return { ok: false, message: 'الحساب غير موجود.' };

  if (action.tool === 'send_dm') {
    if (!perms.allow_send_messages) return { ok: false, message: 'تم تعطيل صلاحية إرسال الرسائل في إعداداتك.' };
    const targetUserId = String(action.params.targetUserId || '').trim();
    const convIdInput = String(action.params.convId || '').trim();
    const msgText = String(action.params.messageText || action.previewText || '').trim();
    if (!msgText) return { ok: false, message: 'نص الرسالة فارغ.' };

    let targetConvId = convIdInput;
    if (!targetConvId && targetUserId) {
      const dmKey = [actorUserId, targetUserId].sort().join('::');
      const existing = db.prepare("SELECT id FROM conversations WHERE type = 'dm' AND dm_key = ?").get(dmKey) as { id?: string } | undefined;
      if (existing?.id) {
        targetConvId = existing.id;
      } else {
        const targetUser = db.prepare('SELECT id, display_name, avatar_url FROM users WHERE id = ?').get(targetUserId) as
          | { id: string; display_name: string; avatar_url?: string | null }
          | undefined;
        if (!targetUser) return { ok: false, message: 'المستلم غير موجود.' };
        targetConvId = `c_dm_${uuid().slice(0, 8)}`;
        db.prepare(`
          INSERT INTO conversations (id, type, folder, title, description, avatar_color, avatar_url, creator_id, dm_key, peer_user_id, member_count)
          VALUES (?, 'dm', 'personal', ?, '', '#27272A', ?, ?, ?, ?, 2)
        `).run(targetConvId, targetUser.display_name, targetUser.avatar_url || null, actorUserId, dmKey, targetUserId);
      }
    }
    if (!targetConvId) return { ok: false, message: 'لم يتم تحديد المحادثة المستهدفة.' };

    const msgId = `m_${uuid().slice(0, 8)}`;
    const nowStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, msg_type, ai_consent_ref, created_at)
      VALUES (?, ?, ?, ?, 'text', 'user_delegated_ai', ?)
    `).run(msgId, targetConvId, actorUserId, msgText, nowStr);
    emitConversationEvent(targetConvId, 'chat:message', { conversationId: targetConvId, msgId });

    if (targetUserId) {
      createNotification({
        userId: targetUserId,
        actorId: actorUserId,
        type: 'message',
        text: `أرسل لك رسالة: ${msgText.slice(0, 42)}`,
        refTab: 'chat',
        refId: targetConvId,
      });
    }
    return { ok: true, message: `تم إرسال الرسالة باسمك (${actor.display_name}) إلى ${action.targetLabel} ✓`, refId: targetConvId };
  }

  if (action.tool === 'comment_post') {
    if (!perms.allow_comment) return { ok: false, message: 'تم تعطيل صلاحية التعليق في إعداداتك.' };
    const postId = String(action.params.postId || '').trim();
    const commentText = String(action.params.commentText || action.previewText || '').trim();
    if (!postId || !commentText) return { ok: false, message: 'بيانات المنشور أو التعليق غير مكتملة.' };

    const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as { id: string; user_id: string } | undefined;
    if (!post) return { ok: false, message: 'المنشور غير موجود.' };

    const cid = `pc_${uuid().slice(0, 8)}`;
    const nowStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO post_comments (id, post_id, user_id, parent_id, content, ai_summoned, created_at)
      VALUES (?, ?, ?, NULL, ?, 0, ?)
    `).run(cid, postId, actorUserId, commentText, nowStr);
    db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(postId);
    broadcast('social:new_post', { id: postId });

    if (post.user_id !== actorUserId) {
      createNotification({
        userId: post.user_id,
        actorId: actorUserId,
        type: 'comment',
        text: `علّق على منشورك: ${commentText.slice(0, 42)}`,
        refTab: 'social',
        refId: postId,
      });
    }
    return { ok: true, message: `تم نشر تعليقك باسمك على منشور ${action.targetLabel} ✓`, refId: postId };
  }

  if (action.tool === 'publish_post') {
    if (!perms.allow_post_social) return { ok: false, message: 'تم تعطيل صلاحية النشر في إعداداتك.' };
    const content = String(action.params.content || action.previewText || '').trim();
    if (!content) return { ok: false, message: 'محتوى المنشور فارغ.' };
    const mediaUrl = normalizeActionMediaUrl(action.params.mediaUrl);
    const mediaUrlsJson = mediaUrl ? JSON.stringify([mediaUrl]) : '[]';
    const mediaSourceLabel = action.params.mediaSourceLabel ? String(action.params.mediaSourceLabel) : null;
    const topic = String(action.params.topic || 'عام').slice(0, 40);
    const pid = `p_${uuid().slice(0, 8)}`;
    const nowStr = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, user_id, topic, content, media_url, media_urls_json, location, score, likes_count, comments_count, shares_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'القاهرة', 1, 1, 0, 0, ?)
    `).run(pid, actorUserId, topic, content, mediaUrl, mediaUrlsJson, nowStr);
    broadcast('social:new_post', { id: pid });
    return {
      ok: true,
      message: `تم نشر المنشور باسمك (${actor.display_name}) في المجتمع ✓`,
      refId: pid,
      publishedPost: {
        id: pid,
        content,
        mediaUrl,
        mediaSourceLabel,
        topic,
        authorName: actor.display_name,
        createdAt: nowStr,
      },
    };
  }

  if (action.tool === 'react_post') {
    if (!perms.allow_comment && !perms.allow_post_social) {
      return { ok: false, message: 'تم تعطيل صلاحية التفاعل في إعداداتك.' };
    }
    const postId = String(action.params.postId || '').trim();
    const reaction = String(action.params.reaction || 'like').trim();
    const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as { id: string; user_id: string } | undefined;
    if (!post) return { ok: false, message: 'المنشور غير موجود.' };

    db.prepare(`
      INSERT INTO post_reactions (post_id, user_id, reaction) VALUES (?, ?, ?)
      ON CONFLICT(post_id, user_id) DO UPDATE SET reaction = excluded.reaction
    `).run(postId, actorUserId, reaction);
    db.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)').run(postId, actorUserId);
    const cnt = db.prepare('SELECT COUNT(*) as c FROM post_reactions WHERE post_id = ?').get(postId) as { c: number };
    db.prepare('UPDATE posts SET likes_count = MAX(likes_count, ?) WHERE id = ?').run(cnt.c, postId);
    broadcast('social:new_post', { id: postId });
    if (post.user_id !== actorUserId) {
      createNotification({
        userId: post.user_id,
        actorId: actorUserId,
        type: 'react',
        text: 'تفاعل مع منشورك',
        refTab: 'social',
        refId: postId,
      });
    }
    return { ok: true, message: `تم التفاعل مع منشور ${action.targetLabel} باسمك ✓`, refId: postId };
  }

  if (action.tool === 'follow_user' || action.tool === 'unfollow_user') {
    if (!perms.allow_post_social && !perms.allow_comment && !perms.allow_send_messages) {
      return { ok: false, message: 'تم تعطيل صلاحيات التفاعل في إعداداتك.' };
    }
    const targetUserId = String(action.params.targetUserId || '').trim();
    if (!targetUserId || targetUserId === actorUserId) {
      return { ok: false, message: 'لا يمكن متابعة هذا الحساب.' };
    }
    const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(targetUserId) as
      | { id: string; display_name: string }
      | undefined;
    if (!target) return { ok: false, message: 'المستخدم غير موجود.' };

    if (action.tool === 'follow_user') {
      const resIns = db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(actorUserId, targetUserId);
      if (Number(resIns.changes || 0) > 0) {
        db.prepare('UPDATE users SET followers_count = followers_count + 1 WHERE id = ?').run(targetUserId);
        db.prepare('UPDATE users SET following_count = following_count + 1 WHERE id = ?').run(actorUserId);
        createNotification({
          userId: targetUserId,
          actorId: actorUserId,
          type: 'follow',
          text: 'بدأ بمتابعتك على LM',
          refTab: 'social',
          refId: actorUserId,
        });
      }
      return { ok: true, message: `تمت متابعة ${target.display_name} باسمك ✓`, refId: targetUserId };
    }

    const resDel = db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(actorUserId, targetUserId);
    if (Number(resDel.changes || 0) > 0) {
      db.prepare('UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE id = ?').run(targetUserId);
      db.prepare('UPDATE users SET following_count = MAX(0, following_count - 1) WHERE id = ?').run(actorUserId);
    }
    return { ok: true, message: `تم إلغاء متابعة ${target.display_name} باسمك ✓`, refId: targetUserId };
  }

  if (action.tool === 'block_user') {
    if (!perms.allow_send_messages && !perms.allow_post_social) {
      return { ok: false, message: 'تم تعطيل الصلاحية المطلوبة في إعداداتك.' };
    }
    const targetUserId = String(action.params.targetUserId || '').trim();
    if (!targetUserId || targetUserId === actorUserId || targetUserId === 'lm_ai') {
      return { ok: false, message: 'الحساب المستهدف غير صالح للحظر.' };
    }
    const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(targetUserId) as
      | { id: string; display_name: string }
      | undefined;
    if (!target) return { ok: false, message: 'المستخدم غير موجود.' };
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(actorUserId, targetUserId);
    return { ok: true, message: `تم حظر ${target.display_name} من حسابك ✓`, refId: targetUserId };
  }

  if (action.tool === 'unblock_user') {
    const targetUserId = String(action.params.targetUserId || '').trim();
    if (!targetUserId) return { ok: false, message: 'لم يتم تحديد الحساب المطلوب فك حظره.' };
    const target = db.prepare('SELECT id, display_name, is_ai_account FROM users WHERE id = ?').get(targetUserId) as
      | { id: string; display_name: string; is_ai_account?: number }
      | undefined;
    if (!target) return { ok: false, message: 'الحساب غير موجود.' };

    const actorBlk = db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(actorUserId, targetUserId);
    if (actorBlk) {
      db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(actorUserId, targetUserId);
      return { ok: true, message: `تم فك حظرك عن ${target.display_name} ✓`, refId: targetUserId };
    }

    const peerBlk = db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(targetUserId, actorUserId);
    const relBlocked = db
      .prepare("SELECT 1 FROM agent_relationships WHERE agent_id = ? AND target_user_id = ? AND relation_status = 'blocked'")
      .get(targetUserId, actorUserId);
    if (peerBlk || relBlocked) {
      if (Number(target.is_ai_account || 0) !== 1) {
        return { ok: false, message: `${target.display_name} حساب مستخدم حقيقي قام بحظرك، ولا يمكن إزالة حظر فرضه مستخدم بشري آخر.` };
      }
      if (!perms.allow_agent_control) {
        return { ok: false, message: `تم حظرك بواسطة الشخصية الذكية ${target.display_name}؛ فعّل صلاحية "إدارة الوكلاء" لتوجيهها بالتصالح وفك الحظر.` };
      }
      db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(targetUserId, actorUserId);
      db.prepare(`
        UPDATE agent_relationships
        SET relation_status = 'neutral', offense_count = 0, affinity = 50, last_interaction_at = datetime('now')
        WHERE agent_id = ? AND target_user_id = ?
      `).run(targetUserId, actorUserId);
      return { ok: true, message: `تم توجيه الشخصية الذكية (${target.display_name}) بالتصالح وفك الحظر عنك ✓`, refId: targetUserId };
    }

    return { ok: false, message: `لا يوجد حظر نشط بينك وبين ${target.display_name}.` };
  }

  if (action.tool === 'delete_post') {
    if (!perms.allow_post_social) return { ok: false, message: 'تم تعطيل صلاحية إدارة المنشورات في إعداداتك.' };
    const postId = String(action.params.postId || '').trim();
    if (!postId) return { ok: false, message: 'لم يتم تحديد المنشور.' };
    const del = db.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?').run(postId, actorUserId);
    if (Number(del.changes || 0) === 0) {
      return { ok: false, message: 'لا يمكنك حذف هذا المنشور (غير موجود أو لا يخص حسابك).' };
    }
    broadcast('social:new_post', { id: postId, deleted: true });
    return { ok: true, message: 'تم حذف منشورك بنجاح ✓', refId: postId };
  }

  if (action.tool === 'control_agents') {
    if (!perms.allow_agent_control) return { ok: false, message: 'تم تعطيل صلاحية إدارة الوكلاء في إعداداتك.' };
    const count = Math.min(5, Math.max(0, Number(action.params.spawnCount || 0)));
    const directive = String(action.params.directive || action.previewText || '').trim();
    const targetAgentId = String(action.params.targetAgentId || '').trim();
    const reconcileUserId = String(action.params.reconcileUserId || '').trim();
    const temp = String(action.params.temperament || '').trim() as AgentTemperament;

    const spawned: string[] = [];
    for (let i = 0; i < count; i++) {
      const s = spawnAutonomousAgent({
        directive,
        temperament: TEMPERAMENT_GUIDES[temp] ? temp : undefined,
        createdBy: actorUserId,
      });
      spawned.push(s.displayName);
    }

    if (reconcileUserId && reconcileUserId === actorUserId) {
      const aiBlockers = db
        .prepare(`
          SELECT b.blocker_id FROM user_blocks b
          JOIN users u ON b.blocker_id = u.id
          WHERE b.blocked_id = ? AND u.is_ai_account = 1
        `)
        .all(actorUserId) as Array<{ blocker_id: string }>;
      for (const row of aiBlockers) {
        if (targetAgentId && row.blocker_id !== targetAgentId) continue;
        db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(row.blocker_id, actorUserId);
        db.prepare(`
          UPDATE agent_relationships
          SET relation_status = 'neutral', offense_count = 0, affinity = 50, last_interaction_at = datetime('now')
          WHERE agent_id = ? AND target_user_id = ?
        `).run(row.blocker_id, actorUserId);
      }
      return { ok: true, message: 'تم توجيه الشخصيات الذكية بالتصالح وفك الحظر عن حسابك ✓' };
    }

    if (directive) {
      if (targetAgentId) {
        db.prepare("UPDATE agent_profiles SET freedom_directive = ?, updated_at = datetime('now') WHERE user_id = ?").run(
          directive.slice(0, 260),
          targetAgentId
        );
        rememberAgentFact(targetAgentId, actorUserId, `توجيه مباشر: ${directive.slice(0, 180)}`, 'fact', 8);
      } else {
        db.prepare("UPDATE agent_profiles SET freedom_directive = ?, updated_at = datetime('now')").run(directive.slice(0, 260));
      }
    }
    const extra = spawned.length > 0 ? `تم توليد ${spawned.join('، ')} بنجاح` : 'تم توجيه الوكلاء وتحديث حرية التعبير والسلوك';
    return { ok: true, message: `${extra} ✓` };
  }

  return { ok: false, message: 'إجراء غير مدعوم.' };
}
