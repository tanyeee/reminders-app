import { notebook } from "./list.js";
import { usagePanel } from "./usage.js";
import { fold, parseOps, randomHex } from "./core.js";
import { memoField } from "./memo.js";
import { DEVICE, explain, sync, pullUsage } from "./github.js";

const $ = (id) => document.getElementById(id);
const SEND_DELAY = 3000;      // 続けて操作した分を1回の commit にまとめる（Actions の実行回数を抑える）
const POLL = 60000;

// ---------------------------------------------------------------- 端末内の保存
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`rem.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(`rem.${key}`, JSON.stringify(value)); },
  clear() { for (const k of ["config", "files", "outbox", "lastSync", "section", "usage"]) localStorage.removeItem(`rem.${k}`); },
};
let config = store.get("config", null);
let files = store.get("files", {});
let lastSync = store.get("lastSync", null);
let error = "";
let state;

const outbox = () => store.get("outbox", []);

function refold() {
  state = fold([...Object.values(files).flatMap((f) => parseOps(f.text)), ...outbox()]);
}

// ---------------------------------------------------------------- 操作
let lastTs = 0;
function record(...list) {
  const recs = list.map(([op, target, payload = {}]) => {
    lastTs = Math.max(Date.now(), lastTs + 1);
    return { device: DEVICE, id: randomHex(32), op, payload, target, ts: new Date(lastTs).toISOString() };
  });
  try {
    store.set("outbox", [...outbox(), ...recs]);
  } catch {
    alert("この端末に保存できませんでした。空き容量を確認してください。");
    return false;
  }
  refold();
  render();
  schedule(SEND_DELAY);
  return true;
}

// ---------------------------------------------------------------- 同期
let usageRequest = 0;
let timer = null, running = false, again = false;
function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(runSync, ms);
}

async function runSync() {
  clearTimeout(timer);
  if (!config) return;
  if (running) { again = true; return; }
  running = true;
  const used = config;
  renderStatus();
  try {
    const request = ++usageRequest;
    pullUsage(used).then(data => {
      if (config !== used || request !== usageRequest) return;
      usage(data);
      store.set("usage", data);
    }).catch(() => {}); // 圏外なら取得日時とともに前回値を表示
    const sending = outbox();
    const got = await sync(used, files, sending);
    if (config !== used) return;               // 同期中に設定が変わった
    files = got;
    try { store.set("files", files); } catch { /* 控えが残せなくても次回取り直せる */ }
    const sent = new Set(sending.map((o) => o.id));
    store.set("outbox", outbox().filter((o) => !sent.has(o.id)));
    lastSync = Date.now();
    store.set("lastSync", lastSync);
    error = "";
    refold();
    render();
  } catch (e) {
    if (config === used) error = explain(e);
  } finally {
    running = false;
    renderStatus();
    if (again) { again = false; schedule(0); }
    else if (!document.hidden) schedule(POLL);
  }
}

// ---------------------------------------------------------------- 表示
const book = notebook(() => state, record);
const usage = usagePanel();

function renderStatus() {
  const n = outbox().length, s = $("status");
  const at = lastSync && new Date(lastSync);
  const time = at && (at.toDateString() === new Date().toDateString() ? "" : `${at.getMonth() + 1}/${at.getDate()} `)
    + `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  s.textContent = running ? "同期中…" : n ? `未送信 ${n}件` : time ? `${time} 同期済み` : "未同期";
  s.classList.toggle("warn", !running && (n > 0 || !!error));
  s.title = s.textContent + " ・ 今すぐ同期";
  s.setAttribute("aria-label", s.title);
  if (!s.classList.contains("warn") && s.textContent.endsWith("同期済み")) s.textContent = "✓";
  $("error").textContent = error;
  $("error").hidden = !error;
}

function render() {
  book.render();
  memos.forEach(m => m.update());
  renderStatus();
}

// ---------------------------------------------------------------- 上と下のメモ
const memos = [["memoTop", "memo-top"], ["memoBottom", "memo-bottom"]].map(([id, target]) =>
  memoField($(id), () => state.memos[target], (text) => record(["memo", target, { text }])));

// ---------------------------------------------------------------- 設定
function openSettings() {
  const owner = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "";
  $("repo").value = config?.repo || (owner ? `${owner}/reminders` : "");
  $("token").value = "";
  $("token").required = !config;
  $("token").placeholder = config ? "変更するときだけ入力" : "github_pat_…";
  $("settingsCancel").hidden = $("forget").hidden = !config;
  $("installHint").hidden = navigator.standalone !== false;
  $("settingsError").textContent = "";
  $("pace").checked = window.remView.get("pace");
  $("dark").checked = window.remView.get("dark");
  $("double").checked = !window.remView.get("single");
  $("settings").showModal();
}
$("settings").oncancel = (e) => { if (!config) e.preventDefault(); };
$("settingsCancel").onclick = () => $("settings").close();
$("settingsForm").onsubmit = async (e) => {
  e.preventDefault();
  const next = { repo: $("repo").value.trim(), token: $("token").value.trim() || config?.token };
  $("save").disabled = true;
  $("settingsError").textContent = "確認中…";
  try {
    // 別のリポジトリの控えと未送信分を混ぜない
    const changed = config && config.repo !== next.repo;
    if (changed && outbox().length) throw new Error("未送信");
    const got = await sync(next, changed ? {} : files, []);
    files = got;
    if (changed) { book.reset(); usage([]); store.set("usage", []); }
    config = next;
    store.set("config", config);
    try { store.set("files", files); } catch { /* 次回取り直せる */ }
    error = "";
    refold();
    render();
    $("settings").close();
    navigator.storage?.persist?.();
    runSync();
  } catch (err) {
    $("settingsError").textContent = err.message === "未送信"
      ? "未送信の操作があるため、リポジトリを変更できません。" : explain(err);
  } finally {
    $("save").disabled = false;
  }
};
$("forget").onclick = () => {
  const n = outbox().length;
  if (!confirm(`この端末からトークンとデータを消しますか？${n ? `\n未送信の${n}件は失われます。` : "\nGitHub 上のデータは残ります。"}`)) return;
  store.clear();
  location.reload();
};
$("pace").onchange = e => window.remView.set("pace", e.target.checked);
$("dark").onchange = (e) => window.remView.set("dark", e.target.checked);
$("double").onchange = (e) => window.remView.set("single", !e.target.checked);
$("gear").onclick = openSettings;
$("status").onclick = runSync;

// ---------------------------------------------------------------- 起動
document.addEventListener("visibilitychange", () => {
  // 隠れるときは待たずに送り、戻ったときは最新を取りにいく
  if (document.hidden) memos.forEach((m) => m.flush());
  if (!document.hidden || outbox().length) runSync(); else clearTimeout(timer);
});
addEventListener("pagehide", () => memos.forEach((m) => m.flush()));
addEventListener("online", runSync);
usage(store.get("usage", []));
refold();
render();
if (config) runSync(); else openSettings();
navigator.serviceWorker?.register("./sw.js");
