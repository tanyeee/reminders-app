import { DEFAULT_SECTIONS, cleanText, fold, parseOps, randomHex, visible } from "./core.js";
import { memoField } from "./memo.js";
import { DEVICE, explain, sync } from "./github.js";

const $ = (id) => document.getElementById(id);
const SEND_DELAY = 3000;      // 続けて操作した分を1回の commit にまとめる（Actions の実行回数を抑える）
const POLL = 60000;

// ---------------------------------------------------------------- 端末内の保存
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`rem.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(`rem.${key}`, JSON.stringify(value)); },
  clear() { for (const k of ["config", "files", "outbox", "lastSync", "section"]) localStorage.removeItem(`rem.${k}`); },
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
function el(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
}

function renderStatus() {
  const n = outbox().length, s = $("status");
  const at = lastSync && new Date(lastSync);
  const time = at && (at.toDateString() === new Date().toDateString() ? "" : `${at.getMonth() + 1}/${at.getDate()} `)
    + `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  s.textContent = running ? "同期中…" : n ? `未送信 ${n}件` : time ? `${time} 同期済み` : "未同期";
  s.classList.toggle("warn", !running && (n > 0 || !!error));
  $("error").textContent = error;
  $("error").hidden = !error;
}

function row(it) {
  const text = el("button", { className: "text", type: "button", textContent: it.text });
  text.onclick = () => openEditor(it.id);
  if (it.kind === "note") return el("li", { className: "note" }, text);
  const box = el("button", { className: "check", type: "button" });
  box.setAttribute("role", "checkbox");
  box.setAttribute("aria-checked", String(it.done));
  box.setAttribute("aria-label", it.text);
  box.onclick = () => record([it.done ? "uncheck" : "check", it.id]);
  return el("li", { className: it.done ? "done" : "" }, box, text);
}

function render() {
  const list = visible(state);
  $("list").replaceChildren(...list.map(({ name, items }) => {
    const plus = el("button", { className: "plus", type: "button", textContent: "＋" });
    plus.setAttribute("aria-label", `${name} に追加`);
    plus.onclick = () => { $("addSection").value = name; store.set("section", name); $("addText").focus(); };
    const sec = el("section", { className: items.length ? "" : "empty" },
      el("header", {}, el("h2", { textContent: name }), plus));
    if (items.length) sec.append(el("ul", {}, ...items.map(row)));
    return sec;
  }));
  fillSections($("addSection"), $("addSection").value || store.get("section", DEFAULT_SECTIONS[0]));
  memos.forEach((m) => m.update());
  renderStatus();
}

function fillSections(select, value) {
  select.replaceChildren(...state.sections.map((s) => el("option", { value: s, textContent: s })));
  select.value = state.sections.includes(value) ? value : DEFAULT_SECTIONS[0];
}

// ---------------------------------------------------------------- 追加・編集
$("addSection").onchange = (e) => store.set("section", e.target.value);
$("addForm").onsubmit = (e) => {
  e.preventDefault();
  const text = cleanText($("addText").value);
  if (!text) return;
  if (record(["add", randomHex(12), { section: $("addSection").value, text, where: "bottom" }])) $("addText").value = "";
};

let editing = null;
function openEditor(id) {
  const it = state.items.get(id);
  editing = id;
  $("editText").value = it.text;
  fillSections($("editSection"), it.section);
  $("editor").showModal();
}
$("editForm").onsubmit = (e) => {
  e.preventDefault();
  const it = state.items.get(editing), text = cleanText($("editText").value), section = $("editSection").value;
  if (!text) return;
  const ops = [];
  if (text !== it.text) ops.push(["edit", it.id, { text }]);
  if (section !== it.section) ops.push(["move", it.id, { section, where: "bottom" }]);
  if (!ops.length || record(...ops)) $("editor").close();
};
$("editTop").onclick = () => {
  if (record(["move", editing, { section: state.items.get(editing).section, where: "top" }])) $("editor").close();
};
$("editDelete").onclick = () => {
  if (confirm(`「${state.items.get(editing).text}」を削除しますか？`) && record(["delete", editing])) $("editor").close();
};
$("editCancel").onclick = () => $("editor").close();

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
refold();
render();
if (config) runSync(); else openSettings();
navigator.serviceWorker?.register("./sw.js");
