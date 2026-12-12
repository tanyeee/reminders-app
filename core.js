// 操作ログの畳み込み。bin/rem の load_ops / fold / numbered / render と同じ結果になること。
// 片方を変えたら両方を直し、tests/test_pwa.py で一致を確かめる。
export const DEFAULT_SECTIONS = [
  "早めにやること", "待ち中", "論文", "実験", "作業＆LLMでやりたいこと",
  "3Dプリンターで作りたいもの", "事務処理", "購入", "その他",
];
const DONE_VISIBLE_DAYS = 14;
const VALID_OPS = new Set(["add", "edit", "check", "uncheck", "move", "delete", "restore", "memo"]);
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{1,6}Z$/;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function parseTs(s) {
  if (typeof s !== "string" || !TS_RE.test(s)) return NaN;
  return Date.parse(s.slice(0, 19) + "." + (s.slice(20, -1) + "000").slice(0, 3) + "Z");
}

export function parseOps(text) {
  const ops = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const op = JSON.parse(line);
      if (VALID_OPS.has(op.op) && op.id && op.device && op.target && !Number.isNaN(parseTs(op.ts))) ops.push(op);
    } catch { /* 壊れた行は読み飛ばす */ }
  }
  return ops;
}

function posFor(items, section, where, exclude) {
  let lo = Infinity, hi = -Infinity;
  for (const it of items.values()) {
    if (it.section !== section || it.deleted || it.id === exclude) continue;
    lo = Math.min(lo, it.pos);
    hi = Math.max(hi, it.pos);
  }
  if (lo === Infinity) return 0;
  return where === "top" ? lo - 1 : hi + 1;
}

function apply(items, sections, op) {
  const it = items.get(op.target), p = op.payload || {};
  if (op.op === "edit") {
    it.text = p.text ?? it.text;
  } else if (op.op === "check" && it.kind === "todo") {
    it.done = true;
    it.done_ts = op.ts;
  } else if (op.op === "uncheck") {
    it.done = false;
    it.done_ts = null;
  } else if (op.op === "move") {
    const sec = p.section || it.section;
    if (!sections.includes(sec)) sections.push(sec);
    it.pos = posFor(items, sec, p.where ?? "bottom", it.id);
    it.section = sec;
  } else if (op.op === "delete" || op.op === "restore") {
    it.deleted = op.op === "delete";
  }
}

export function fold(input) {
  const ops = [...input].sort((a, b) => cmp(a.ts, b.ts) || cmp(a.device, b.device) || cmp(a.id, b.id));
  const items = new Map(), pending = new Map(), sections = [...DEFAULT_SECTIONS], seen = new Set();
  const memos = { "memo-top": "", "memo-bottom": "" };
  for (const op of ops) {
    if (seen.has(op.id)) continue;
    seen.add(op.id);
    const t = op.target;
    if (op.op === "memo") {          // 全文を置き換える。新しいほうを採る
      if (Object.hasOwn(memos, t) && typeof op.payload?.text === "string") memos[t] = op.payload.text;
    } else if (op.op === "add") {
      if (items.has(t)) continue;
      const p = op.payload || {}, sec = p.section || DEFAULT_SECTIONS[0];
      if (!sections.includes(sec)) sections.push(sec);
      items.set(t, {
        id: t, text: p.text ?? "", section: sec, kind: p.kind === "note" ? "note" : "todo",
        done: false, done_ts: null, deleted: false, created: op.ts,
        pos: posFor(items, sec, p.where ?? "bottom"),
      });
      for (const q of pending.get(t) || []) apply(items, sections, q);
      pending.delete(t);
    } else if (items.has(t)) {
      apply(items, sections, op);
    } else {
      if (!pending.has(t)) pending.set(t, []);
      pending.get(t).push(op);
    }
  }
  return { items, sections, memos, latest: ops.length ? ops[ops.length - 1].ts : null };
}

// セクションごとの表示項目。完了から14日を過ぎたものは出さない。
export function visible(state) {
  const cutoff = state.latest ? parseTs(state.latest) - DONE_VISIBLE_DAYS * 86400000 : null;
  const out = [];
  for (const name of state.sections) {
    const items = [...state.items.values()]
      .filter((it) => it.section === name && !it.deleted
        && !(it.done && cutoff !== null && parseTs(it.done_ts) < cutoff))
      .sort((a, b) => (a.done - b.done) || (a.pos - b.pos) || cmp(a.created, b.created) || cmp(a.id, b.id));
    if (items.length || DEFAULT_SECTIONS.includes(name)) out.push({ name, items });
  }
  return out;
}

// bin/rem の clean_text と同じく空白をまとめる。Python の splitlines が行区切りとみなす文字も除く。
export const cleanText = (s) => s.replace(/[\s\x1c-\x1f\x85]+/g, " ").trim();

// bin/rem の clean_memo と同じ。改行は残す。
export const cleanMemo = (s) => s.replace(/\r\n|[\r\v\f\x1c-\x1e\x85\u2028\u2029]/g, "\n").trimEnd();

export function randomHex(chars) {
  const b = crypto.getRandomValues(new Uint8Array(chars / 2));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
