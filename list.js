import { cleanText, randomHex, visible } from "./core.js";

function node(tag, cls, text = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function button(cls, text, title, action) {
  const el = node("button", cls, text);
  el.type = "button";
  el.title = title;
  el.setAttribute("aria-label", title);
  el.onclick = action;
  return el;
}

// URLを含む欄だけ、非編集中にリンク付きの本文を重ねる。文字列をHTMLとして解釈しない。
export function linkField(input) {
  const preview = node("div", input.className + " preview");
  preview.tabIndex = 0;
  preview.setAttribute("role", "button");
  preview.setAttribute("aria-label", input.getAttribute("aria-label") + "を編集");
  input.after(preview);
  const edit = () => {
    preview.hidden = true;
    input.hidden = false;
    input.focus();
    fit(input);
  };
  preview.onclick = e => { if (!e.target.closest("a")) edit(); };
  preview.onkeydown = e => {
    if (e.target === preview && e.key === "Enter") { e.preventDefault(); edit(); }
  };
  const update = () => {
    if (document.activeElement === input) return;
    preview.replaceChildren();
    let end = 0;
    for (const match of input.value.matchAll(/https?:\/\/[^\s<>"`「」『』【】（）、。！？]+/giu)) {
      let raw = match[0].replace(/[.,;:!?]+$/, "");
      while (raw.endsWith(")") && raw.split(")").length > raw.split("(").length) raw = raw.slice(0, -1);
      let url;
      try { url = new URL(raw); } catch { continue; }
      if (!["http:", "https:"].includes(url.protocol)) continue;
      const a = node("a", "", raw);
      a.href = url.href;
      if (location.protocol !== "remapp:") a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.draggable = false;
      preview.append(input.value.slice(end, match.index), a);
      end = match.index + raw.length;
    }
    preview.append(input.value.slice(end));
    preview.hidden = !end;
    input.hidden = !!end;
    if (end) preview.append(button("pencil", "✎", "本文を編集", e => { e.stopPropagation(); edit(); }));
  };
  input.addEventListener("blur", update);
  update();
  return update;
}
function fit(input) {
  if (input.hidden || !input.clientWidth) return;
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
}
function reconcile(parent, children) {
  // 同期や連続入力で、フォーカスや日本語変換中の要素を作り直さない。
  const wanted = new Set(children);
  for (const el of [...parent.children]) if (!wanted.has(el)) el.remove();
  children.forEach((el, i) => {
    if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] || null);
  });
}

export function notebook(get, save) {
  const list = document.querySelector("#list"), groups = new Map(), rows = new Map();
  let current, dragging, toastTimer, moving;
  const history = [];
  const toast = node("div", "toast", "削除しました");
  toast.setAttribute("role", "status");
  toast.hidden = true;
  const undo = button("", "元に戻す", "削除を取り消す", async () => {
    const id = history.pop();
    if (!id) return;
    if (get().items.get(id)?.deleted && !await save(["restore", id])) history.push(id);
    toast.hidden = !history.length;
  });
  toast.append(undo);
  const menu = node("dialog", "move");
  menu.setAttribute("aria-label", "項目の操作");
  const destinations = node("div", "destinations");
  destinations.id = "destinations";
  const destination = node("span", "");
  const picker = button("destination", "", "移動先", () => {
    setExpanded(destinations.hidden);
    if (!destinations.hidden) destinations.querySelector('[aria-pressed="true"]')?.focus();
  });
  picker.setAttribute("aria-controls", destinations.id);
  picker.append(node("span", "", "移動先"), destination);
  function setExpanded(open) {
    destinations.hidden = !open;
    picker.setAttribute("aria-expanded", String(open));
  }
  function choose(section) {
    destination.textContent = section;
    picker.setAttribute("aria-label", "移動先 " + section);
    for (const option of destinations.children)
      option.setAttribute("aria-pressed", String(option.textContent === section));
    setExpanded(false);
  }
  function move(where) {
    menu.close();
    save(["move", moving, { section: destination.textContent, where }]);
  }
  menu.append(picker, destinations,
    button("", "先頭へ", "先頭へ移動", () => move("top")),
    button("", "末尾へ", "末尾へ移動", () => move("bottom")),
    button("danger", "削除", "削除", () => { menu.close(); remove(moving); }),
    button("", "閉じる", "閉じる", () => menu.close()));
  menu.oncancel = e => {
    if (!destinations.hidden) { e.preventDefault(); setExpanded(false); picker.focus(); }
  };
  menu.onclick = e => {
    if (e.target !== menu) return;
    const r = menu.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close();
  };
  document.body.append(menu, toast);

  async function remove(id) {
    if (get().items.has(id) && !get().items.get(id).deleted && await save(["delete", id])) {
      history.push(id);
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.hidden = true, 8000);
    }
  }
  function start(name = current) {
    const section = groups.get(name) || groups.values().next().value;
    if (!section) return;
    section.classList.add("adding");
    section.querySelector(".draft").focus();
  }
  function group(name) {
    const sec = node("section", ""), header = node("header", "");
    const heading = node("h2", "");
    heading.append(button("sectionTitle", name, name + " に追加", () => start(name)));
    header.append(heading);
    const ul = node("ul", "active"), done = node("details", "completed");
    done.append(node("summary", ""), node("ul", ""));
    const entry = node("div", "entry"), input = node("textarea", "draft");
    input.rows = 1;
    input.placeholder = " "; // 空欄の高さだけをCSSで調整
    entry.title = name + " に追加";
    input.enterKeyHint = "next";
    input.setAttribute("aria-label", name + " に追加");
    entry.append(node("span", "", "＋"), input);
    entry.onclick = () => start(name);
    sec.append(header, ul, entry, done);
    input.onfocus = () => { current = name; sec.classList.add("adding"); fit(input); };
    input.oninput = () => fit(input);
    async function commit() {
      const raw = input.value;
      const lines = raw.split(/\r\n?|\n/).map(cleanText).filter(Boolean);
      input.value = "";
      fit(input);
      if (!lines.length) return;
      if (!await save(...lines.map(text => ["add", randomHex(12), { section: name, text, where: "bottom" }]))) {
        input.value = raw + (input.value ? "\n" + input.value : "");
        sec.classList.add("adding");
        fit(input);
      }
    }
    input.onblur = () => { sec.classList.remove("adding"); commit(); };
    input.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") { input.value = ""; input.blur(); }
      if (e.key === "Enter") {
        e.preventDefault();
        if (input.value.trim()) commit(); else input.blur();
      }
    };
    input.onpaste = e => {
      const text = e.clipboardData?.getData("text/plain");
      if (!text || !/[\r\n]/.test(text)) return;
      e.preventDefault();
      input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
      commit();
    };
    sec.ondragover = e => {
      if (dragging && get().items.get(dragging)?.section !== name) {
        e.preventDefault(); sec.classList.add("drop");
      }
    };
    sec.ondragleave = e => { if (!sec.contains(e.relatedTarget)) sec.classList.remove("drop"); };
    sec.ondrop = e => {
      if (!dragging) return;
      e.preventDefault();
      if (get().items.get(dragging)?.section !== name)
        save(["move", dragging, { section: name, where: "bottom" }]);
      dragging = null;
      sec.classList.remove("drop");
    };
    return sec;
  }
  function row(id) {
    const item = () => get().items.get(id);
    const li = node("li", "");
    li.dataset.id = id;
    li.onfocusin = () => { current = item().section; };
    const box = button("check", "", item().text, () => save([item().done ? "uncheck" : "check", id]));
    box.setAttribute("role", "checkbox");
    const text = node("textarea", "text");
    text.rows = 1;
    text.enterKeyHint = "next";
    text.setAttribute("aria-label", "本文");
    let base, pending = false, failed = false;
    text.onfocus = () => { current = item().section; base = item().text; };
    text.oninput = () => fit(text);
    text.onblur = async () => {
      const v = cleanText(text.value);
      if (!v || v === base) {
        li.classList.remove("unsaved");
        text.value = item().text;
        failed = false;
        fit(text);
        return;
      }
      pending = true;
      text.value = v;
      failed = !await save(["edit", id, { text: v }]);
      pending = false;
      li.classList.toggle("unsaved", failed);
    };
    text.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") { text.value = base; text.blur(); }
      if (e.key === "Enter") { e.preventDefault(); start(item().section); }
    };
    const actions = () => {
      moving = id;
      destinations.replaceChildren(...get().sections.map(s => button("", s, s, () => {
        choose(s);
        picker.focus();
      })));
      choose(item().section);
      menu.showModal();
    };
    li.oncontextmenu = e => {
      if (e.target.closest("a") || (e.target === text && text.selectionStart !== text.selectionEnd)) return;
      e.preventDefault(); actions();
    };
    const del = button("trash", "", "削除", () => remove(id));
    del.innerHTML = '<svg width="16" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 5h16M7 5V2h6v3M4 5l1 13h10l1-13M8 9v5m4-5v5"/></svg>';
    li.append(box, text, button("more", "⋯", "その他の操作", actions), del);
    const links = linkField(text);
    li.draggable = matchMedia("(hover:hover)").matches;
    li.ondragstart = e => {
      if (document.activeElement === text) { e.preventDefault(); return; }
      dragging = id;
      e.dataTransfer.setData("text/plain", item().text);
      e.dataTransfer.effectAllowed = "move";
    };
    li.ondragend = () => {
      dragging = null;
      list.querySelectorAll(".drop").forEach(s => s.classList.remove("drop"));
    };
    let touch;
    li.ontouchstart = e => {
      touch = e.touches.length === 1 && document.activeElement !== text ? e.touches[0] : null;
    };
    li.ontouchmove = e => {
      if (!touch) return;
      const dx = e.touches[0].clientX - touch.clientX;
      if (e.touches.length !== 1 || Math.abs(touch.clientY - e.touches[0].clientY) > 26) touch = null;
      li.classList.toggle("swiping", !!touch && dx < -65);
    };
    li.ontouchcancel = () => { touch = null; li.classList.remove("swiping"); };
    li.ontouchend = e => {
      if (touch && li.classList.contains("swiping") && e.changedTouches[0].clientX < touch.clientX - 65) {
        e.preventDefault(); remove(id);
      }
      li.ontouchcancel();
    };
    li.update = it => {
      li.classList.toggle("done", it.done);
      li.classList.toggle("note", it.kind === "note");
      box.hidden = it.kind === "note";
      box.setAttribute("aria-checked", String(it.done));
      box.setAttribute("aria-label", it.text);
      if (!pending && !failed && text !== document.activeElement && text.value !== it.text) {
        text.value = it.text;
        links();
      }
    };
    return li;
  }
  function fitAll() { list.querySelectorAll("textarea").forEach(fit); }
  function render() {
    const used = new Set();
    const sections = visible(get()).map(({ name, items }) => {
      if (!groups.has(name)) groups.set(name, group(name));
      const sec = groups.get(name), done = sec.lastChild;
      sec.classList.toggle("empty", !items.length);
      const active = [], finished = [];
      for (const it of items) {
        used.add(it.id);
        if (!rows.has(it.id)) rows.set(it.id, row(it.id));
        const li = rows.get(it.id);
        li.update(it);
        (it.done ? finished : active).push(li);
      }
      reconcile(sec.children[1], active);
      reconcile(done.lastChild, finished);
      done.hidden = !finished.length;
      done.firstChild.textContent = "完了済み " + finished.length + "件";
      done.ontoggle = fitAll;
      return sec;
    });
    for (const id of rows.keys()) if (!used.has(id)) rows.delete(id);
    reconcile(list, sections);
    fitAll();
  }
  addEventListener("resize", fitAll);
  document.addEventListener("keydown", e => {
    if (!e.metaKey || e.isComposing || document.querySelector("dialog[open]")) return;
    if (e.key === "n") { e.preventDefault(); start(); }
    const li = e.target.closest("li");
    if (li && ["Delete", "Backspace"].includes(e.key)) {
      e.preventDefault(); remove(li.dataset.id);
    }
    if (!e.shiftKey && e.key === "z" && history.length && !e.target.matches("input,textarea")) {
      e.preventDefault(); undo.click();
    }
  });
  function flush() {
    if (list.contains(document.activeElement) && document.activeElement.matches("textarea")) document.activeElement.blur();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  window.addEventListener("pagehide", flush);
  window.addEventListener("blur", flush);
  return { render, start, reset() { history.length = 0; toast.hidden = true; groups.clear(); rows.clear(); } };
}
