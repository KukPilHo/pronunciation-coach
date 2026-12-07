const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'prof', 'vs', 'etc', 'no', 'mt', 'gen', 'col', 'lt', 'capt', 'sgt',
]);

/** Split pasted prose into sentences, keeping closing quotes with their sentence. */
export function splitSentences(body: string): string[] {
  const out: string[] = [];
  for (const para of body.replace(/\r/g, '').split(/\n+/)) {
    const text = para.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    let start = 0;
    const re = /[.!?]+["'”’)\]]*\s+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const end = m.index + m[0].length;
      const before = text.slice(start, m.index);
      const lastWord = (before.match(/([A-Za-z]+)$/)?.[1] ?? '').toLowerCase();
      const next = text.slice(end, end + 1);
      const isAbbrev = m[0].trim().startsWith('.') && (ABBREVIATIONS.has(lastWord) || lastWord.length === 1);
      const nextStartsSentence = /["'“‘(\[A-Z0-9]/.test(next);
      if (isAbbrev || !nextStartsSentence) continue;
      out.push(text.slice(start, end).trim());
      start = end;
    }
    const rest = text.slice(start).trim();
    if (rest) out.push(rest);
  }
  // A lone closing fragment like '"' gets glued back to the previous sentence.
  return out.reduce<string[]>((acc, s) => {
    if (acc.length && !/[A-Za-z0-9]/.test(s)) acc[acc.length - 1] += ' ' + s;
    else acc.push(s);
    return acc;
  }, []);
}

export function wordCount(text: string): number {
  return (text.match(/[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g) ?? []).length;
}

/** Due date: YYYY-MM-DD (DB date) or a timestamp. */
export function formatDate(value: string | number | null): string {
  if (!value) return '기한 없음';
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
}

export function formatDateTime(ts: string | number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** True when a YYYY-MM-DD due date (end of that day, Korea time) has passed. */
export function isPastDue(due_on: string | null): boolean {
  if (!due_on) return false;
  return new Date(`${due_on}T23:59:59+09:00`).getTime() < Date.now();
}
