// The words that differ between two versions of a passage (FEAT-096), for the old and the new text side by side.
// A span is `{ text, changed }`: `changed` is what the other version does not have.

/** Above this many word pairs, what differs is marked as a whole, so that a long text never blocks the screen. */
const MOST_PAIRS = 2_000_000;

const wordsOf = (text) => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

function spans(words, kept) {
  const out = [];
  words.forEach((text, i) => {
    // A space between two changed words belongs to the change, so that a changed phrase is one mark.
    const space = /^\s+$/.test(text) && i > 0 && i < words.length - 1 && !kept[i - 1] && !kept[i + 1];
    const changed = !kept[i] || space;
    const last = out.at(-1);
    if (last?.changed === changed) last.text += text;
    else out.push({ text, changed });
  });
  return out;
}

export function compareWords(before, after) {
  const a = wordsOf(before);
  const b = wordsOf(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const n = a.length - start - end;
  const m = b.length - start - end;
  const keptA = a.map((_, i) => i < start || i >= a.length - end);
  const keptB = b.map((_, i) => i < start || i >= b.length - end);
  if (n * m <= MOST_PAIRS) {
    // The longest run of words that both have, in order.
    const width = m + 1;
    const best = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        best[i * width + j] = a[start + i] === b[start + j] ? best[(i + 1) * width + j + 1] + 1 : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[start + i] === b[start + j]) keptA[start + i++] = keptB[start + j++] = true;
      else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++;
      else j++;
    }
  }
  return { before: spans(a, keptA), after: spans(b, keptB) };
}
