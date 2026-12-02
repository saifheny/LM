import { v4 as uuid } from 'uuid';
import { db } from './db.ts';

export interface AgentMemoryRecord {
  id: string;
  agentId: string;
  subjectUserId: string;
  kind: string;
  memoryText: string;
  importance: number;
  createdAt: string;
}

export function rememberAgentFact(
  agentId: string,
  subjectUserId: string,
  memoryText: string,
  kind: 'fact' | 'promise' | 'preference' | 'interaction' = 'fact',
  importance = 5
): string | null {
  const cleanAgent = String(agentId || '').trim();
  const cleanSubject = String(subjectUserId || '').trim();
  const cleanText = String(memoryText || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!cleanAgent || cleanText.length < 4) return null;

  // Avoid duplicate or near-identical memories for the same pair
  const existing = db
    .prepare(
      'SELECT id, memory_text FROM agent_memories WHERE agent_id = ? AND subject_user_id = ? ORDER BY rowid DESC LIMIT 12'
    )
    .all(cleanAgent, cleanSubject) as Array<{ id: string; memory_text: string }>;

  const lower = cleanText.toLowerCase();
  if (
    existing.some(e => {
      const prev = String(e.memory_text || '').toLowerCase();
      return prev === lower || prev.includes(lower) || lower.includes(prev);
    })
  ) {
    return null;
  }

  const id = `mem_${uuid().slice(0, 10)}`;
  const clampedImportance = Math.max(1, Math.min(10, Math.round(importance)));
  db.prepare(`
    INSERT INTO agent_memories (id, agent_id, subject_user_id, kind, memory_text, importance, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, cleanAgent, cleanSubject, kind, cleanText, clampedImportance, new Date().toISOString());

  // Prune old low-importance items beyond 25 per agent+subject pair
  const overflow = db
    .prepare(`
      SELECT id FROM agent_memories
      WHERE agent_id = ? AND subject_user_id = ?
      ORDER BY importance DESC, rowid DESC
      LIMIT -1 OFFSET 25
    `)
    .all(cleanAgent, cleanSubject) as Array<{ id: string }>;
  if (overflow.length > 0) {
    const ph = overflow.map(() => '?').join(',');
    db.prepare(`DELETE FROM agent_memories WHERE id IN (${ph})`).run(...overflow.map(r => r.id));
  }

  return id;
}

export function recallAgentMemories(
  agentId: string,
  subjectUserId = '',
  limit = 6
): AgentMemoryRecord[] {
  const cleanAgent = String(agentId || '').trim();
  if (!cleanAgent) return [];
  const safeLimit = Math.max(1, Math.min(20, limit));

  const rows = db
    .prepare(`
      SELECT id, agent_id, subject_user_id, kind, memory_text, importance, created_at
      FROM agent_memories
      WHERE agent_id = ? AND (subject_user_id = ? OR subject_user_id = '')
      ORDER BY CASE WHEN subject_user_id = ? THEN 0 ELSE 1 END, importance DESC, rowid DESC
      LIMIT ?
    `)
    .all(cleanAgent, subjectUserId, subjectUserId, safeLimit) as Array<Record<string, unknown>>;

  return rows.map(r => ({
    id: String(r.id),
    agentId: String(r.agent_id),
    subjectUserId: String(r.subject_user_id || ''),
    kind: String(r.kind || 'fact'),
    memoryText: String(r.memory_text || ''),
    importance: Number(r.importance || 5),
    createdAt: String(r.created_at || ''),
  }));
}

export function formatAgentMemoriesPrompt(agentId: string, subjectUserId = ''): string {
  const items = recallAgentMemories(agentId, subjectUserId, 5);
  if (items.length === 0) return '';
  return `ذاكرتك طويلة المدى مع هذا الشخص:\n${items.map(m => `- (${m.kind}) ${m.memoryText}`).join('\n')}`;
}

export function extractAndStoreConversationMemory(params: {
  agentId: string;
  subjectUserId: string;
  senderName: string;
  userMessage?: string;
  agentReply?: string;
}): void {
  const msg = String(params.userMessage || '').replace(/\s+/g, ' ').trim();
  if (msg.length >= 8) {
    if (/(اسمي|أنا بشتغل|بدرس|ساكن في|من مصر|بحب|بفضل|موهبتي|عندي امتحان|هسافر|شغلي|مشروعي|عيد ميلادي|i work|i study|my name is|i love|i live in)/i.test(msg)) {
      rememberAgentFact(
        params.agentId,
        params.subjectUserId,
        `${params.senderName}: ${msg.slice(0, 150)}`,
        'preference',
        7
      );
    } else if (/(وعدتني|اتفقنا|هنتقابل|بكرة|تفتكر|خلينا نعمل|لا تنسى|don't forget)/i.test(msg)) {
      rememberAgentFact(
        params.agentId,
        params.subjectUserId,
        `اتفاق مع ${params.senderName}: ${msg.slice(0, 150)}`,
        'promise',
        8
      );
    }
  }

  const reply = String(params.agentReply || '').replace(/\s+/g, ' ').trim();
  if (reply.length >= 10 && /(هكلمك|هبعتلك|نتقابل|اتفقنا|خلاص ه|بكرة إن شاء الله)/i.test(reply)) {
    rememberAgentFact(
      params.agentId,
      params.subjectUserId,
      `وعدت ${params.senderName}: ${reply.slice(0, 140)}`,
      'promise',
      7
    );
  }
}
