// Tabs inside a window, like a browser: each tab holds one note (or nothing yet, a "New Tab").
// Clicking a note opens it in the current tab; a note that is already open in another tab is switched to instead.
// The tab strip only shows once there are two or more tabs, so a single tab looks exactly like before.
export function createTabs({ $, el, popup, titleOf, resolve, getCurrent, open, blank, getView, setView, persist, onEmpty, openWindow }) {
  let tabs = [{ path: null, id: null }]; // { path, id, view }
  let active = 0;
  let busy = false; // switching tabs: openNote must not redirect to another tab
  const strip = $('#tabs');

  const indexOf = (path) => (path ? tabs.findIndex((t) => t.path === path) : -1);
  let saved = '';
  const changed = () => {
    render();
    const paths = tabs.map((t) => (t.gone ? null : t.path));
    const now = JSON.stringify([paths, active]);
    if (now !== saved) { saved = now; persist?.(paths, active); }
  };

  function init(paths, index) {
    tabs = (paths.length ? paths : [null]).map((p) => ({ path: p, id: p ? resolve(p)?.id ?? null : null }));
    active = Math.min(Math.max(0, index || 0), tabs.length - 1);
    saved = JSON.stringify([paths, active]);
    render();
    return tabs[active].path;
  }

  // Open a tab's note (or nothing), then record what the tab really shows (the note may have gone meanwhile).
  async function run(fn) {
    busy = true;
    try { await fn(); } finally { busy = false; }
    const c = getCurrent();
    Object.assign(tabs[active], { path: c, id: c ? resolve(c)?.id ?? null : null, gone: false });
  }

  async function switchTo(i) {
    if (i === active || !tabs[i]) return;
    tabs[active].view = getView();
    active = i;
    const t = tabs[i];
    await run(async () => { if (t.path && !t.gone) await open(t.path); else await blank(); });
    if (t.path && t.view) setView(t.view);
    changed();
  }

  // A new tab right after the current one; with a path, that note opens in it.
  async function newTab(path) {
    const j = indexOf(path);
    if (j >= 0) return switchTo(j);
    tabs[active].view = getView();
    tabs.splice(active + 1, 0, { path: null, id: null });
    active += 1;
    await run(async () => { await blank(); if (path) await open(path); });
    changed();
  }

  async function close(i = active) {
    if (!tabs[i]) return;
    if (tabs.length === 1) return onEmpty(); // the last tab: close the window, like a browser
    const wasActive = i === active;
    tabs.splice(i, 1);
    if (i < active || (wasActive && active >= tabs.length)) active -= 1;
    if (wasActive) {
      const t = tabs[active];
      await run(async () => { if (t.path && !t.gone) await open(t.path); else await blank(); });
      if (t.path && t.view) setView(t.view);
    }
    changed();
  }

  async function closeOthers(i) {
    if (i !== active) await switchTo(i);
    tabs = [tabs[active]];
    active = 0;
    changed();
  }

  const step = (dir) => tabs.length > 1 && switchTo((active + dir + tabs.length) % tabs.length);

  // Called on every render: the current tab follows the open note, the others follow renames and moves
  // (also from another window or Claude); a tab whose note was deleted or trashed goes away.
  function sync() {
    if (busy) return render();
    const current = getCurrent();
    const a = active;
    let before = 0; // tabs removed before the current one
    tabs = tabs.filter((t, i) => {
      if (i === a) {
        if (current) { t.path = current; t.id = resolve(current)?.id ?? t.id; t.gone = false; return true; }
        const n = t.path && resolve(t.path, t.id);
        if (n && !n.trashed) t.path = n.path;
        else if (t.path) t.gone = true; // its note was trashed or deleted: shown as empty, closed once you leave it
        return true;
      }
      if (!t.path) return true;
      const n = resolve(t.path, t.id);
      if (n && !n.trashed) { t.path = n.path; return true; }
      if (i < a) before += 1;
      return false;
    });
    active = a - before;
    changed();
  }

  function render() {
    const many = tabs.length > 1;
    document.body.classList.toggle('has-tabs', many);
    if (!strip) return;
    strip.textContent = '';
    if (!many) return;
    tabs.forEach((t, i) => {
      const title = t.path && !t.gone ? titleOf(t.path) : 'New Tab';
      const tab = el('div', 'tab' + (i === active ? ' active' : ''));
      tab.title = title;
      tab.draggable = true;
      const x = el('button', 'tab-x', '×');
      x.title = 'Close tab (⌘W)';
      tab.append(el('span', 'tab-title', title), x);
      x.addEventListener('click', (e) => { e.stopPropagation(); close(i); });
      tab.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); close(i); } });
      tab.addEventListener('click', () => switchTo(i));
      tab.addEventListener('contextmenu', async (e) => {
        e.preventDefault();
        const id = await popup([
          { id: 'close', label: 'Close Tab' },
          { id: 'others', label: 'Close Other Tabs' },
          ...(t.path && !t.gone ? [{ type: 'separator' }, { id: 'window', label: 'Open in New Window' }] : []),
        ]);
        if (id === 'close') close(i);
        if (id === 'others') closeOthers(i);
        if (id === 'window') openWindow(t.path);
      });
      // Drag a tab to reorder; drop a note from the list or sidebar to open it in a new tab.
      tab.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/vibe-tab', String(i)); e.dataTransfer.effectAllowed = 'move'; });
      tab.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/vibe-tab')) { e.preventDefault(); tab.classList.add('drop'); } });
      tab.addEventListener('dragleave', () => tab.classList.remove('drop'));
      tab.addEventListener('drop', (e) => {
        tab.classList.remove('drop');
        const from = e.dataTransfer.getData('text/vibe-tab');
        if (from === '') return;
        e.preventDefault();
        e.stopPropagation();
        move(Number(from), i);
      });
      strip.append(tab);
    });
    const add = el('button', 'tab-add', '+');
    add.title = 'New tab (⌘T)';
    add.addEventListener('click', () => newTab());
    strip.append(add);
    strip.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function move(from, to) {
    if (from === to || !tabs[from]) return;
    const cur = tabs[active];
    const [t] = tabs.splice(from, 1);
    tabs.splice(to, 0, t);
    active = tabs.indexOf(cur);
    changed();
  }

  if (strip) {
    strip.addEventListener('dblclick', (e) => { if (e.target === strip) newTab(); });
    strip.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/vibe-note')) e.preventDefault(); });
    strip.addEventListener('drop', (e) => {
      const p = e.dataTransfer.getData('text/vibe-note');
      if (!p) return;
      e.preventDefault();
      newTab(p);
    });
  }

  return {
    init, switchTo, newTab, close, step, sync, indexOf, render,
    get switching() { return busy; },
    get count() { return tabs.length; },
    get active() { return active; },
  };
}
