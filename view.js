// ダークモードの切り替え（設定画面から）。最初の描画から効くように、head で先に読み込む。
window.remDark = {
  get() { try { return localStorage.getItem("rem.dark") === "1"; } catch { return false; } },
  set(on) {
    try { localStorage.setItem("rem.dark", on ? "1" : "0"); } catch { /* 保存できなくても今の画面には効かせる */ }
    this.apply(on);
  },
  apply(on) {
    document.documentElement.classList.toggle("dark", on);
    document.querySelector('meta[name="theme-color"]').content = on ? "#24221e" : "#f3efe4";
  },
};
window.remDark.apply(window.remDark.get());
