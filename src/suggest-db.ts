/**
 * Near-miss dbname suggestions (typos, hyphen vs underscore).
 * Keep scoring in sync with PHP `yaohai_mcp_suggest_dbnames()`.
 */

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const cur = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = cur[j];
  }
  return prev[n];
}

export function suggestDbnames(
  needle: string,
  candidates: readonly string[],
  limit = 5
): string[] {
  const raw = needle.trim().toLowerCase();
  if (!raw) return [];
  const normalized = raw.replace(/[-\s]/g, "_");
  const allowContains = raw.length >= 3;
    const maxDist = 2;
  const scored: { id: string; score: number; len: number }[] = [];

  for (const id of candidates) {
    const idLower = id.toLowerCase();
    if (idLower === raw) continue;
    let score: number | null = null;
    if (idLower === normalized) {
      score = -1;
    } else if (
      allowContains &&
      (idLower.includes(raw) ||
        raw.includes(idLower) ||
        idLower.includes(normalized) ||
        normalized.includes(idLower))
    ) {
      score = 0;
    } else {
      let dist = levenshtein(raw, idLower);
      if (normalized !== raw) {
        dist = Math.min(dist, levenshtein(normalized, idLower));
      }
      if (dist <= maxDist) score = dist;
    }
    if (score !== null) scored.push({ id, score, len: id.length });
  }

  scored.sort((a, b) => a.score - b.score || a.len - b.len || a.id.localeCompare(b.id));
  return scored.slice(0, Math.max(1, limit)).map((row) => row.id);
}
