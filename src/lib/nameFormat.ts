/**
 * Shared display-name & comment length utilities across feeds, comments, chats, and profiles.
 * Guarantees a strict 3-word ceiling on names and prevents oversized text from breaking layouts.
 */

export function countNameWords(raw: string | null | undefined): number {
  return String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function clampNameToMaxWords(raw: string, maxWords = 3): string {
  const words = String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ');
}

export function formatShortDisplayName(
  raw: string | null | undefined,
  maxWords = 3,
  maxChars = 24
): string {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'عضو';
  const words = clean.split(' ').filter(Boolean);
  const capped = words.slice(0, maxWords).join(' ');
  if (capped.length <= maxChars && words.length <= maxWords) {
    return capped;
  }
  const truncated = capped.slice(0, Math.max(8, maxChars - 1)).trimEnd();
  return `${truncated}…`;
}

export function shortenCommentPreview(raw: string | null | undefined, maxChars = 76): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars - 1);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.55 ? slice.slice(0, lastSpace) : slice).trimEnd()}…`;
}
