// 表示の切り替え（設定画面から。端末ごとに保存）。最初の描画から効くように、head で先に読み込む。
// dark = ダークモード、single = 広い画面でも1段で表示
window.remView = {
  get(key) { try { return localStorage.getItem(`rem.${key}`) === "1"; } catch { return false; } },
  set(key, on) {
    try { localStorage.setItem(`rem.${key}`, on ? "1" : "0"); } catch { /* 保存できなくても今の画面には効かせる */ }
    this.apply(key, on);
  },
  apply(key, on) {
    document.documentElement.classList.toggle(key, on);
    if (key === "dark") document.querySelector('meta[name="theme-color"]').content = on ? "#24221e" : "#f3efe4";
    window.dispatchEvent(new Event("resize"));      // メモ欄の高さを合わせ直す
  },
};
for (const key of ["dark", "single", "pace"]) window.remView.apply(key, window.remView.get(key));
