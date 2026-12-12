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
const settings = $("settings");
function openSettings() {
  $("pace").checked = window.remView.get("pace");
  $("dark").checked = window.remView.get("dark");
  $("double").checked = !window.remView.get("single");
  $("settingsCancel").hidden = !config;
  settings.showModal();
  settings.scrollTop = 0;
  if (!config) openConnection();
}

// 通常の設定には認証欄を置かず、接続変更中だけ生成する。
function openConnection() {
  const pane = $("connectionPane");
  pane.replaceChildren($("connectionTemplate").content.cloneNode(true));
  $("settingsHome").hidden = true;
  pane.hidden = false;
  settings.setAttribute("aria-labelledby", "connectionTitle");
  settings.scrollTop = 0;
  $("connectionTitle").focus({ preventScroll: true });
  $("back").onclick = closeConnection;
  $("settingsForm").onsubmit = saveConnection;
  $("forget").onclick = forgetDevice;
  $("save").textContent = config ? "確認して保存" : "接続";
  const owner = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "";
  $("repo").value = config?.repo || (owner ? `${owner}/reminders` : "");
  $("token").value = "";
  $("token").required = !config;
  $("token").placeholder = config ? "変更するときだけ入力" : "github_pat_…";
  $("forget").hidden = !config;
  $("installHint").hidden = navigator.standalone !== false;
}

function closeConnection() {
  if ($("save")?.disabled) return;
  $("connectionPane").hidden = true;
  $("connectionPane").replaceChildren();
  $("settingsHome").hidden = false;
  settings.setAttribute("aria-labelledby", "prefsTitle");
  settings.scrollTop = 0;
  if (settings.open) $("connection").focus({ preventScroll: true });
}
$("connection").onclick = openConnection;
settings.oncancel = e => {
  if (!$("connectionPane").hidden) {
    e.preventDefault();
    closeConnection();
  } else if (!config) e.preventDefault();
};
settings.onclose = closeConnection;
$("settingsCancel").onclick = () => settings.close();
async function saveConnection(e) {
  e.preventDefault();
  const next = { repo: $("repo").value.trim(), token: $("token").value.trim() || config?.token };
  $("back").disabled = $("forget").disabled = $("save").disabled = true;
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
    $("back").disabled = $("forget").disabled = $("save").disabled = false;
  }
}
function forgetDevice() {
  const n = outbox().length;
  if (!confirm(`この端末からトークンとデータを消しますか？${n ? `\n未送信の${n}件は失われます。` : "\nGitHub 上のデータは残ります。"}`)) return;
  store.clear();
  location.reload();
}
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

// データ同期とは別に、表示中のHTMLと実際に制御しているWorkerの版を照合する。
const sw = navigator.serviceWorker;
const build = document.querySelector('meta[name="rem-build"]').content;
const checkButton = $("checkUpdate"), updateStatus = $("updateStatus");
$("build").textContent = "画面版 " + build.replace("rem-shell-", "");
let readyToReload = false, checking = false, reloadTimer;
function applyUpdate() {
  clearTimeout(reloadTimer);
  if (!readyToReload || document.hidden) return;
  if (document.querySelector("dialog[open], textarea:focus, input:focus, .unsaved, .toast:not([hidden])")
      || [...document.querySelectorAll(".draft")].some(el => el.value)
      || memos.some(m => m.busy()) || (running && outbox().length)) {
    updateStatus.textContent = "新版を取得しました。設定を閉じて入力を終えると反映します。";
    reloadTimer = setTimeout(applyUpdate, 1000);
    return;
  }
  readyToReload = false;
  location.reload();
}
function askVersion() {
  sw.controller?.postMessage("rem-build");
}
async function checkUpdate() {
  if (checking || document.hidden) return;
  checking = checkButton.disabled = true;
  updateStatus.textContent = "画面の更新を確認中…";
  try {
    const reg = await sw.register("./sw.js", { updateViaCache: "none" });
    if (!reg.installing) await reg.update();
    const worker = reg.installing || reg.waiting;
    if (worker) {
      updateStatus.textContent = "画面を取得中…";
      worker.addEventListener("statechange", () => {
        if (worker.state === "redundant") updateStatus.textContent = "取得に失敗しました。後でもう一度お試しください。";
        if (worker.state === "activated") askVersion();
      });
    } else {
      updateStatus.textContent = "更新の確認が完了しました。";
      askVersion();
    }
  } catch {
    updateStatus.textContent = "更新を確認できません。接続を確認してお試しください。";
  } finally {
    checking = checkButton.disabled = false;
  }
}
if (sw) {
  sw.addEventListener("message", event => {
    if (event.source !== sw.controller || !event.data?.remBuild) return;
    readyToReload = event.data.remBuild !== build;
    if (readyToReload) applyUpdate();
    else updateStatus.textContent = "最新の画面です。";
  });
  sw.addEventListener("controllerchange", askVersion);
  checkButton.onclick = checkUpdate;
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { applyUpdate(); checkUpdate(); }
  });
  addEventListener("pageshow", e => { if (e.persisted) checkUpdate(); });
  addEventListener("online", checkUpdate);
  askVersion();
  checkUpdate();
} else {
  checkButton.disabled = true;
  updateStatus.textContent = "この環境では自動更新を利用できません。";
}
