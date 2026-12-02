import { db } from '../db.ts';

export interface AiPermissionRow {
  user_id: string;
  auto_execute_actions: number;
  allow_chat_search: number;
  allow_send_messages: number;
  allow_post_social: number;
  allow_comment: number;
  allow_agent_control: number;
}

export type ScopedToolName =
  | 'send_dm'
  | 'comment_post'
  | 'publish_post'
  | 'react_post'
  | 'follow_user'
  | 'unfollow_user'
  | 'block_user'
  | 'unblock_user'
  | 'delete_post'
  | 'control_agents';

export interface PendingAiAction {
  id: string;
  tool: ScopedToolName;
  title: string;
  description: string;
  targetLabel: string;
  previewText: string;
  params: Record<string, unknown>;
  executed?: boolean;
  resultMessage?: string;
}

export function getAiPermissions(userId: string): AiPermissionRow {
  const row = db.prepare('SELECT * FROM ai_permissions WHERE user_id = ?').get(userId) as unknown as AiPermissionRow | undefined;
  if (row) return row;
  db.prepare('INSERT OR IGNORE INTO ai_permissions (user_id) VALUES (?)').run(userId);
  return db.prepare('SELECT * FROM ai_permissions WHERE user_id = ?').get(userId) as unknown as AiPermissionRow;
}

export function updateAiPermissions(
  userId: string,
  patch: Partial<{
    autoExecuteActions: boolean;
    allowChatSearch: boolean;
    allowSendMessages: boolean;
    allowPostSocial: boolean;
    allowComment: boolean;
    allowAgentControl: boolean;
  }>
): AiPermissionRow {
  getAiPermissions(userId);
  const fields: Array<[string, number]> = [];
  if (patch.autoExecuteActions !== undefined) fields.push(['auto_execute_actions', patch.autoExecuteActions ? 1 : 0]);
  if (patch.allowChatSearch !== undefined) fields.push(['allow_chat_search', patch.allowChatSearch ? 1 : 0]);
  if (patch.allowSendMessages !== undefined) fields.push(['allow_send_messages', patch.allowSendMessages ? 1 : 0]);
  if (patch.allowPostSocial !== undefined) fields.push(['allow_post_social', patch.allowPostSocial ? 1 : 0]);
  if (patch.allowComment !== undefined) fields.push(['allow_comment', patch.allowComment ? 1 : 0]);
  if (patch.allowAgentControl !== undefined) fields.push(['allow_agent_control', patch.allowAgentControl ? 1 : 0]);

  if (fields.length > 0) {
    const sets = fields.map(([col]) => `${col} = ?`).join(', ');
    db.prepare(`UPDATE ai_permissions SET ${sets}, updated_at = datetime('now') WHERE user_id = ?`).run(
      ...fields.map(([, val]) => val),
      userId
    );
  }
  return getAiPermissions(userId);
}
