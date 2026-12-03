// Split view: the editor and the preview scroll together, both ways, lined up by content. Each preview block knows
// the editor line it starts on (data-line, from renderMarkdown(…, { lines: true })); between two such points both
// sides move proportionally, and the bottom of one side meets the bottom of the other.
// Whichever side you last touched (wheel, click, key, trackpad) leads; the other follows.

export function createScrollSync({ view, box, enabled }) {
  const editor = view.scrollDOM;
  let lead = editor;
  for (const [el, kinds] of [[editor, ['wheel', 'pointerdown', 'keydown', 'touchstart']], [box, ['wheel', 'pointerdown', 'touchstart']]]) {
    for (const k of kinds) el.addEventListener(k, () => { lead = el; }, { passive: true, capture: true });
  }

  // Matching scroll positions [editor y, preview y], increasing on both sides.
  function points() {
    const eMax = editor.scrollHeight - editor.clientHeight;
    const pMax = box.scrollHeight - box.clientHeight;
    const out = [[0, 0]];
    const doc = view.state.doc;
    const eTop = view.documentTop - editor.getBoundingClientRect().top + editor.scrollTop; // space above line 1
    const pTop = box.getBoundingClientRect().top - box.scrollTop;
    for (const el of box.querySelectorAll('[data-line]')) {
      const n = Number(el.dataset.line) + 1;
      if (!(n >= 1 && n <= doc.lines)) continue;
      const ey = view.lineBlockAt(doc.line(n).from).top + eTop - 8; // a little air above the block
      const py = el.getBoundingClientRect().top - pTop - 8;
      const [le, lp] = out[out.length - 1];
      if (ey > le && py > lp && ey < eMax && py < pMax) out.push([ey, py]);
    }
    if (eMax > out[out.length - 1][0] && pMax > out[out.length - 1][1]) out.push([eMax, pMax]);
    return out;
  }

  function map(v, pts, from, to) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (v <= b[from] || i === pts.length - 1) {
        const t = b[from] === a[from] ? 0 : Math.min(Math.max((v - a[from]) / (b[from] - a[from]), 0), 1);
        return a[to] + t * (b[to] - a[to]);
      }
    }
    return 0;
  }

  function follow(from) {
    if (!enabled() || box.offsetParent === null) return;
    const pts = points();
    if (from === editor) { box.scrollTop = map(editor.scrollTop, pts, 0, 1); return; }
    editor.scrollTop = map(box.scrollTop, pts, 1, 0);
    // The editor only estimates the height of lines it hasn't drawn yet; once it has measured them, correct.
    cancelAnimationFrame(again);
    again = requestAnimationFrame(() => requestAnimationFrame(() => { if (lead === box && enabled()) editor.scrollTop = map(box.scrollTop, points(), 1, 0); }));
  }
  let again = 0;

  editor.addEventListener('scroll', () => { if (lead === editor) follow(editor); }, { passive: true });
  box.addEventListener('scroll', () => { if (lead === box) follow(box); }, { passive: true });

  return {
    // After the preview was redrawn (typing, switching notes or views): put it back in step.
    refresh() { follow(lead === box ? box : editor); },
    // A different note opened: the editor leads again.
    reset() { lead = editor; },
  };
}
