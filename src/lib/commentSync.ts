const AI_REACTION_EMOJI_MAP: Record<string, string> = {
  haha: '😂',
  love: '❤️',
  fire: '🔥',
  wow: '😮',
  sad: '😢',
  celebrate: '🎉',
  like: '👍',
};

export function aiReactionToEmoji(key?: string | null): string | null {
  if (!key) return null;
  return AI_REACTION_EMOJI_MAP[key.toLowerCase()] || null;
}

/**
 * Reconciles an optimistic comment + server-returned comment / AI reply immediately in state
 * without waiting for a separate GET round-trip or losing comments.
 */
export function reconcileSubmittedComments<T extends { id: string }>(
  existing: T[],
  tempId: string,
  userComment?: T | null,
  aiComment?: T | null,
  fallbackReaction?: string | null
): T[] {
  const incomingIds = new Set<string>();
  if (userComment?.id) incomingIds.add(userComment.id);
  if (aiComment?.id) incomingIds.add(aiComment.id);

  let replacedTemp = false;
  const out: T[] = [];

  for (const item of existing) {
    if (item.id === tempId) {
      replacedTemp = true;
      if (userComment) {
        out.push(userComment);
      } else {
        out.push(
          fallbackReaction
            ? ({ ...item, aiReaction: fallbackReaction } as T)
            : item
        );
      }
      if (aiComment) out.push(aiComment);
      continue;
    }
    if (incomingIds.has(item.id)) continue;
    out.push(item);
  }

  if (!replacedTemp) {
    if (userComment) out.push(userComment);
    if (aiComment) out.push(aiComment);
  }

  return out;
}
