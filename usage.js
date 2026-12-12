// 端末ごとに取得できるサービスが違うため、取得時刻はサービス別に比較する。
export function usagePanel() {
  const box = document.querySelector("#usage");
  const stamp = box.querySelector("#top small"), rows = box.querySelector(".windows");
  const more = box.querySelector("#moreUsage"), extra = box.querySelector(".extra");
  const weekly = box.querySelector("#weekly"), meters = box.querySelector("#meters");
  function expand(open) {
    meters.hidden = !open;
    weekly.setAttribute("aria-expanded", String(open));
    if (!open) {
      extra.hidden = true;
      more.textContent = "詳細";
      more.setAttribute("aria-expanded", "false");
    }
  }
  weekly.onclick = () => expand(meters.hidden);
  more.onclick = () => {
    expand(true);
    extra.hidden = !extra.hidden;
    more.textContent = extra.hidden ? "詳細" : "閉じる";
    more.setAttribute("aria-expanded", String(!extra.hidden));
  };
  extra.setAttribute("aria-label", "5時間の使用率");
  let data = [];
  function update(next = data) {
    data = next;
    const now = Date.now();
    rows.replaceChildren();
    extra.replaceChildren();
    const ages = [];
    for (const [key, name] of [["claude", "Claude"], ["codex", "Codex"]]) {
      const latest = data.map(d => d?.[key]).filter(s => Array.isArray(s?.windows) && Number.isFinite(Date.parse(s.fetchedAt)))
        .sort((a,b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt))[0];
      const age = latest ? Math.max(0, Math.floor((now - Date.parse(latest.fetchedAt))/60000)) : null;
      if (age !== null) ages.push(age);
      for (const label of ["週間", "5時間"]) {
        const w = latest?.windows.find(w => w?.label === label);
        const line = document.createElement("div");
        line.className = "meter " + key;
        line.innerHTML = "<strong></strong><div><progress max='100'></progress></div><b></b><time></time>";
        const [title, track, percent, time] = line.children;
        title.textContent = name;
        const reset = Date.parse(w?.resetsAt);
        const ok = Number.isFinite(w?.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100;
        const expired = reset <= now;
        const bar = track.firstChild;
        bar.setAttribute("aria-label", name + label + "使用率");
        bar.value = ok && !expired ? w.usedPercent : 0;
        percent.textContent = ok && !expired ? Math.round(w.usedPercent) + "%" : "—";
        time.textContent = expired ? "更新待ち" : Number.isFinite(reset)
          ? new Date(reset).toLocaleString("ja-JP",{weekday:"short",hour:"2-digit",minute:"2-digit"}) : "未取得";
        time.title = "リセット予定";
        time.setAttribute("aria-label", "リセット予定 " + time.textContent);
        if (age >= 30 || expired) line.classList.add("old");
        if (label === "週間") {
          rows.append(line);
          const elapsed = 1 - (reset - now)/604800000;
          if (ok && elapsed >= 0 && elapsed < 1) {
            const marker = document.createElement("i");
            marker.style.left = (elapsed * 100) + "%";
            marker.title = "経過 " + Math.round(elapsed * 100) + "%";
            track.append(marker);
            const hint = document.createElement("small");
            hint.className = "paceHint";
            const diff = bar.value - elapsed * 100;
            hint.textContent = marker.title + " ・ " + (diff > 5 ? "消費が早め" : diff < -5 ? "余裕あり" : "ほぼ予定通り");
            rows.append(hint);
          }
        } else {
          extra.append(line);
          const stamp = document.createElement("small");
          stamp.textContent = name + (latest ? "　最終取得 " + new Date(latest.fetchedAt).toLocaleString("ja-JP") : "　未取得");
          extra.append(stamp);
        }
      }
    }
    const age = Math.max(...ages);
    stamp.textContent = !ages.length ? "未取得" : (ages.length < 2 ? "一部未取得 ・ " : "") +
      (age < 1 ? "たった今" : age < 60 ? age + "分前" : Math.floor(age/60) + "時間前");
    stamp.classList.toggle("old", age >= 30);
  }
  update();
  setInterval(() => update(), 60000);
  return update;
}
