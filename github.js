// GitHub との同期。書くのは自分の ops/iphone.jsonl だけ。
import { parseOps } from "./core.js";

export const DEVICE = "iphone";
const API = "https://api.github.com";
const OWN = `${DEVICE}.jsonl`;

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function call(cfg, path, { method = "GET", body, accept = "application/vnd.github+json" } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(`${API}/repos/${cfg.repo}/${path}`, {
      method, cache: "no-store", signal: ctl.signal,
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: accept },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new ApiError(res.status, `GitHub ${res.status}`);
    return accept.includes("raw") ? await res.text() : await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// files: { "mbp.jsonl": {sha, text} }。sha が変わったものだけ取り直す。
export async function pull(cfg, files) {
  const list = await call(cfg, "contents/ops?ref=main");
  const entries = list.filter((e) => e.type === "file" && e.name.endsWith(".jsonl"));
  const pairs = await Promise.all(entries.map(async (e) => {
    const old = files[e.name];
    if (old && old.sha === e.sha) return [e.name, old];
    return [e.name, { sha: e.sha, text: await call(cfg, `git/blobs/${e.sha}`, { accept: "application/vnd.github.raw+json" }) }];
  }));
  return Object.fromEntries(pairs);
}

// 未送信の操作を自分のログへ追記する。すでに載っている操作は二重に書かない。
async function push(cfg, files, outbox) {
  const own = files[OWN], text = own ? own.text : "";
  const have = new Set(parseOps(text).map((o) => o.id));
  const fresh = outbox.filter((o) => !have.has(o.id));
  if (!fresh.length) return files;
  const next = text + (text && !text.endsWith("\n") ? "\n" : "") + fresh.map((o) => JSON.stringify(o) + "\n").join("");
  const body = { message: `ops(${DEVICE}): ${fresh[fresh.length - 1].ts}`, content: toBase64(next), branch: "main" };
  if (own) body.sha = own.sha;
  const res = await call(cfg, `contents/ops/${OWN}`, { method: "PUT", body });
  return { ...files, [OWN]: { sha: res.content.sha, text: next } };
}

export async function sync(cfg, files, outbox) {
  for (let i = 0; ; i++) {
    const got = await pull(cfg, files);
    try {
      return outbox.length ? await push(cfg, got, outbox) : got;
    } catch (e) {
      // 409: 他の端末の push と重なった。422: ファイルが先に作られた。読み直してやり直す
      if (!(e instanceof ApiError) || ![409, 422].includes(e.status) || i >= 4) throw e;
      files = got;
      await new Promise((r) => setTimeout(r, 400 * (i + 1) + Math.random() * 300));
    }
  }
}

export function explain(e) {
  if (e instanceof ApiError) {
    if (e.status === 401) return "トークンが無効か、期限が切れています。設定から入れ直してください。";
    if (e.status === 403 || e.status === 429) return "GitHub に拒否されました。トークンの権限（Contents: Read and write）を確認してください。";
    if (e.status === 404) return "リポジトリが見えません。リポジトリ名と、トークンの対象リポジトリを確認してください。";
    return `GitHub がエラーを返しました（${e.status}）。あとで自動的にやり直します。`;
  }
  return "GitHub につながりません。つながったときに自動で送ります。";
}

// 使用量の失敗はリマインダーの送受信に影響させない。
export async function pullUsage(cfg) {
  const list = await call(cfg, "contents/usage?ref=main");
  const results = await Promise.allSettled(list.filter(e => e.type === "file" && /^[a-z0-9-]+\.json$/.test(e.name))
    .map(async e => JSON.parse(await call(cfg, `git/blobs/${e.sha}`, { accept: "application/vnd.github.raw+json" }))));
  if (results.length && results.every(r => r.status === "rejected")) throw results[0].reason;
  return results.filter(r => r.status === "fulfilled").map(r => r.value);
}
