import { linkField } from "./list.js";
// 一覧の上と下の自由記入欄。iPhone 版と Mac 版で共用する。
// 入力が止まって数秒後か、欄を離れたときに全文を1つの操作として保存する。
import { cleanMemo } from "./core.js";

const IDLE = 2000;

// get(): 今の保存内容。save(text): 保存して成否を返す。
export function memoField(box, get, save) {
  const links = linkField(box);
  let base = "", dirty = false, composing = false, saving = false, timer = null;

  const fit = () => { if (box.hidden) return; box.style.height = "auto"; box.style.height = `${box.scrollHeight + 2}px`; };
  const later = () => { clearTimeout(timer); timer = setTimeout(flush, IDLE); };

  // 他の端末の変更を映す。書きかけや、末尾の改行を打った直後の欄は書き換えない
  function update() {
    if (dirty || composing || document.activeElement === box) return;
    base = get();
    if (cleanMemo(box.value) !== base) box.value = base;
    links();
    fit();
  }

  async function flush() {
    clearTimeout(timer);
    if (!dirty) return;
    if (composing || saving) { later(); return; }
    let text = cleanMemo(box.value);
    const now = get();
    if (now !== base && now !== text && text !== base) {
      // 書いている間に他の端末でも変わった。どちらも残す
      if (now) text = cleanMemo(`${text}\n\n（別の端末での内容）\n${now}`);
      box.value = text;
      fit();
    }
    if (text === base || text === now) { dirty = false; update(); return; }
    const sent = box.value;
    saving = true;
    const ok = await save(text);
    saving = false;
    if (ok) base = text;
    if (ok && box.value === sent) { dirty = false; update(); } else later();
  }

  box.addEventListener("input", () => { dirty = true; fit(); later(); });
  box.addEventListener("compositionstart", () => { composing = true; });
  box.addEventListener("compositionend", () => { composing = false; });
  box.addEventListener("blur", () => { composing = false; flush(); });
  addEventListener("resize", fit);
  return { update, flush, busy: () => dirty || composing || saving };
}
