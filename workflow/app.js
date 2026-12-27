'use strict';
/* Workflow: a local-first visual board. Everything is stored in this browser (IndexedDB). */
const NOTE = 'Workflow';            // what a text card is called everywhere in the app
const APP = 'Workflow';
const $ = s => document.querySelector(s);
const vp = $('#vp'), world = $('#world'), linesEl = $('#lines'), insp = $('#insp'), tray = $('#tray');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const TONES = ['', '#ffffff', '#ffe08a', '#ffc2a8', '#f7b6cf', '#cfc4f5', '#b3daf5', '#a9e2cf', '#d3e8a0', '#e0e0e0'];
const INKS = ['#141414', '#7d7d7d', '#d9483b', '#f4b81c', '#2f77c9', '#8a55c4', '#e06aa0', '#1f9a68'];

/* ---------- tiny DOM helper ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e[k] = v;
    else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v;
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
const P = {
  note: 'M4 4h16v12l-5 4H4zM8 9h8M8 13h5', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  todo: 'M4 6l2 2 3-4M4 16l2 2 3-4M13 6h7M13 17h7', line: 'M4 19C6 9 12 16 19 5M13 5h6v6', board: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  column: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h6', comment: 'M4 5h16v11H11l-5 4v-4H4z', table: 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14', image: 'M4 4h16v16H4zM4 16l5-5 5 5 2-2 4 4M15 9h.01',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', draw: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', doc: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  audio: 'M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z', map: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 10h.01',
  swatch: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', more: 'M5 12h.01M12 12h.01M19 12h.01', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', tpl: 'M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z'
};
function svg(tag, a, ...kids) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); e.append(...kids); return e; }
const ic = n => { const s = svg('svg', { class: 'ic', viewBox: '0 0 24 24', 'aria-hidden': 'true' }); s.append(svg('path', { d: P[n] })); return s; };
function toast(t) { $('#toast')?.remove(); const e = h('div', { id: 'toast', role: 'status' }, t); document.body.append(e); setTimeout(() => e.remove(), 3500); }

/* ---------- storage ---------- */
let db; const urls = new Map();
const rq = r => new Promise((y, n) => { r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
const store = (n, m = 'readonly') => db.transaction(n, m).objectStore(n);
async function openDB() {
  const r = indexedDB.open('workflow-boards', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('files'); };
  db = await rq(r);
}
async function putFile(blob) { const id = uid(); await rq(store('files', 'readwrite').put(blob, id)); urls.set(id, URL.createObjectURL(blob)); return id; }
const getFile = id => rq(store('files').get(id));
const fileURL = id => urls.get(id) || '';
async function loadURL(id) { if (id && !urls.has(id)) { const b = await getFile(id); if (b) urls.set(id, URL.createObjectURL(b)); } }

let S, cur, sel = new Set(), undo = [], redo = [], snap = '', mode = '', saveT;
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('workflow') : null;
const core = () => JSON.stringify({ boards: S.boards, items: S.items, labels: S.labels, templates: S.templates });
function save() { clearTimeout(saveT); saveT = setTimeout(flush, 250); }
async function flush() {
  clearTimeout(saveT);
  try { await rq(store('kv', 'readwrite').put(clone(S), 'state')); chan?.postMessage('changed'); }
  catch (e) { toast('Could not save: ' + (e?.message || 'storage is full')); }
}
function commit() {
  const now = core();
  if (now !== snap) { undo.push(snap); if (undo.length > 80) undo.shift(); redo = []; snap = now; }
  save(); render();
}
function step(from, to) {
  document.activeElement?.blur?.();
  if (!from.length) return;
  to.push(snap); snap = from.pop(); Object.assign(S, JSON.parse(snap));
  if (!S.boards[cur]) cur = 'home';
  sel.clear(); save(); loadFiles().then(render);
}
async function loadFiles() {
  const ids = new Set();
  for (const i of Object.values(S.items)) for (const f of [i.file, i.orig]) if (f) ids.add(f);
  for (const t of S.templates) for (const i of t.pack.items) if (i.file) ids.add(i.file);
  await Promise.all([...ids].map(loadURL)); return ids;
}

/* ---------- model ---------- */
const all = () => Object.values(S.items);
const by = id => S.items[id];
const boardItem = b => all().find(i => i.type === 'board' && !i.alias && i.ref === b);
const kidsOf = c => all().filter(i => i.col === c && !i.deleted).sort((a, b) => a.ord - b.ord);
const onBoard = b => all().filter(i => i.board === b && !i.deleted && !i.unsorted);
function path(b) { const out = []; const seen = new Set(); while (b && !seen.has(b)) { seen.add(b); out.unshift(b); b = b === 'home' ? null : boardItem(b)?.board; } return out; }
function alive(i) {
  for (let g = 0; i && g < 60; g++) {
    if (i.deleted) return false;
    if (i.col && by(i.col)?.deleted) return false;
    if (i.board === 'home') return true;
    i = boardItem(i.board);
  }
  return false;
}
const maxZ = () => Math.max(0, ...all().filter(i => i.board === cur).map(i => i.z || 0));
const W = { note: 260, doc: 260, board: 130, column: 290, todo: 280, image: 320, video: 420, audio: 340, link: 300, table: 460, map: 400, swatch: 150, comment: 270, file: 290, drawing: 200 };
function make(type, x, y, data) {
  const i = { id: uid(), type, board: cur, x: Math.round(x), y: Math.round(y), w: W[type] || 200, z: maxZ() + 1, made: Date.now(), ...data };
  if (type === 'board' && !i.ref) { const b = uid(); S.boards[b] = { id: b, name: 'New board' }; i.ref = b; }
  if (type === 'column') { i.title ??= 'New column'; }
  if (type === 'todo') { i.title ??= ''; i.tasks ??= [{ id: uid(), t: '' }]; }
  if (type === 'table') { i.cells ??= Array.from({ length: 4 }, () => ['', '', '']); }
  if (type === 'comment') { i.msgs ??= []; }
  if (type === 'swatch') { i.color ??= INKS[1]; }
  if (type === 'doc') { i.title ??= 'Untitled document'; i.html ??= ''; }
  S.items[i.id] = i; return i;
}
function place(i, board) {              // move a card (and everything travelling with it) to another board
  if (i.type === 'board' && !i.alias && path(board).includes(i.ref)) { toast('A board can’t go inside itself.'); return false; }
  const old = i.board; i.board = board;
  if (i.type === 'column') all().filter(k => k.col === i.id).forEach(k => place(k, board));
  if (old !== board) all().filter(c => c.pinTo === i.id).forEach(c => { c.board = board; });
  return true;
}
/* A pack is a self-contained copy of cards plus nested boards: used for copy, templates and backups. */
function pack(ids) {
  const items = new Map(), boards = {};
  const add = i => {
    if (!i || items.has(i.id)) return; items.set(i.id, clone(i));
    if (i.type === 'column') kidsOf(i.id).forEach(add);
    all().filter(c => c.pinTo === i.id && !c.deleted).forEach(add);
    if (i.type === 'board' && !i.alias && !boards[i.ref]) { boards[i.ref] = clone(S.boards[i.ref]); all().filter(k => k.board === i.ref && !k.deleted).forEach(add); }
  };
  ids.map(by).forEach(add);
  all().filter(l => l.type === 'line' && !l.deleted && l.a.id && l.b.id && items.has(l.a.id) && items.has(l.b.id)).forEach(add);
  return { items: [...items.values()], boards, roots: [...items.keys()].filter(k => ids.includes(k) || items.get(k).type === 'line' && !Object.keys(boards).includes(items.get(k).board)) };
}
function unpack(p, board, dx, dy) {
  p = clone(p); const m = {}, bm = {};
  p.items.forEach(i => m[i.id] = uid()); Object.keys(p.boards).forEach(b => bm[b] = uid());
  for (const b in p.boards) S.boards[bm[b]] = { ...p.boards[b], id: bm[b], template: undefined };
  const roots = [];
  for (const i of p.items) {
    const root = !bm[i.board]; i.id = m[i.id]; i.board = bm[i.board] || board; delete i.deleted;
    if (i.ref) { if (bm[i.ref]) i.ref = bm[i.ref]; else if (!i.alias || !S.boards[i.ref]) continue; }
    if (i.col) { if (m[i.col]) i.col = m[i.col]; else delete i.col; }
    if (i.pinTo) { if (m[i.pinTo]) i.pinTo = m[i.pinTo]; else delete i.pinTo; }
    if (i.type === 'line') for (const k of ['a', 'b']) { if (i[k].id && m[i[k].id]) i[k].id = m[i[k].id]; else if (root && !i[k].id) { i[k].x += dx; i[k].y += dy; } }
    if (root && !i.col) { i.x += dx; i.y += dy; i.z = maxZ() + 1; delete i.unsorted; if (!i.pinTo) roots.push(i.id); }
    S.items[i.id] = i;
  }
  return roots;
}
function remove(ids) {
  let n = 0;
  for (const id of ids) { const i = by(id); if (i && !i.locked) { i.deleted = Date.now(); n++; } }
  sel.clear(); commit(); if (n) toast(`Moved ${n === 1 ? 'card' : n + ' cards'} to trash`);
}
function purge(i) {
  if (!i || !S.items[i.id]) return; delete S.items[i.id];
  if (i.type === 'column') all().filter(k => k.col === i.id).forEach(purge);
  all().filter(c => c.pinTo === i.id).forEach(purge);
  if (i.type === 'board' && !i.alias) { all().filter(k => k.board === i.ref || k.alias && k.ref === i.ref).forEach(purge); delete S.boards[i.ref]; }
}

/* ---------- safe rich text ---------- */
const OK = new Set('B STRONG I EM U S STRIKE DEL P DIV BR UL OL LI H1 H2 H3 BLOCKQUOTE PRE CODE A SPAN MARK FONT'.split(' '));
function clean(html) {
  const d = new DOMParser().parseFromString(html || '', 'text/html');
  (function walk(n) {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|SVG|MATH|TEMPLATE)$/i.test(c.tagName)) { c.remove(); continue; }
      walk(c);
      if (!OK.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
      const href = c.getAttribute('href'), al = c.style.textAlign, bg = c.style.backgroundColor, dec = c.style.textDecorationLine;
      [...c.attributes].forEach(a => c.removeAttribute(a.name));
      if (c.tagName === 'A' && safeURL(href)) { c.setAttribute('href', safeURL(href)); c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer'); }
      if (al) c.style.textAlign = al; if (bg && bg !== 'transparent') c.style.backgroundColor = bg; if (dec) c.style.textDecorationLine = dec;
    }
  })(d.body);
  return d.body.innerHTML;
}
function safeURL(u) { if (!u) return ''; u = u.trim(); if (!/^[a-z][a-z0-9+.-]*:/i.test(u) && /^[^\s/]+\.[^\s]{2,}/.test(u)) u = 'https://' + u; try { const x = new URL(u); return /^(https?|mailto):$/.test(x.protocol) ? x.href : ''; } catch { return ''; } }
const color = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = html => { const d = new DOMParser().parseFromString((html || '').replace(/<(\/(p|div|li|h\d|blockquote|pre)|br)[^>]*>/gi, '$&\n'), 'text/html'); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim(); };
function md(html) {
  const go = (n, c = {}) => [...n.childNodes].map(x => {
    if (x.nodeType === 3) return x.textContent; const t = x.tagName, k = go(x);
    if (/^(B|STRONG)$/.test(t)) return `**${k}**`; if (/^(I|EM)$/.test(t)) return `*${k}*`; if (/^(S|STRIKE|DEL)$/.test(t)) return `~~${k}~~`;
    if (/^H\d$/.test(t)) return `\n${'#'.repeat(+t[1])} ${k}\n`; if (t === 'BR') return '\n'; if (t === 'A') return `[${k}](${x.getAttribute('href') || ''})`;
    if (t === 'LI') return (x.parentNode.tagName === 'OL' ? `${[...x.parentNode.children].indexOf(x) + 1}. ` : '- ') + k + '\n';
    if (t === 'BLOCKQUOTE') return '\n> ' + k.trim().replace(/\n/g, '\n> ') + '\n'; if (t === 'PRE') return '\n```\n' + k + '\n```\n';
    if (/^(P|DIV|UL|OL)$/.test(t)) return '\n' + k + '\n'; return k;
  }).join('');
  return go(new DOMParser().parseFromString(html || '', 'text/html').body).replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- editable fields ---------- */
function ed(value, set, ph, opt = {}) {
  const e = h('div', { class: 'tx ' + (opt.cls || ''), 'data-ed': '1', 'data-ph': ph });
  if (opt.rich) e.innerHTML = clean(value); else e.textContent = value || '';
  e._ed = { set, ...opt };
  return e;
}
function activate(e, x, y) {
  if (document.body.classList.contains('present')) return;
  const o = e._ed; if (!o || e.isContentEditable) return;
  e.contentEditable = o.rich ? 'true' : 'plaintext-only';
  if (!e.isContentEditable) e.contentEditable = 'true';
  if (o.raw != null) e.textContent = o.raw();
  e.focus({ preventScroll: true });
  const s = getSelection(); let r;
  if (x != null && document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
  if (!r || !e.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(e); if (!o.all) r.collapse(false); }
  s.removeAllRanges(); s.addRange(r);
  const put = () => { if (!e.textContent && !e.querySelector('li')) e.innerHTML = ''; o.set(o.rich ? clean(e.innerHTML) : e.innerText.replace(/\n$/, '')); save(); };
  e.oninput = put;
  e.onpaste = v => {
    const fs = [...v.clipboardData.files]; if (fs.length && !v.clipboardData.getData('text/plain')) { v.preventDefault(); v.stopPropagation(); const n = by(e.closest('.card')?.dataset.id), empty = n?.type === 'note' && !n.sync && !e.textContent.trim(); e.blur(); setTimeout(() => { if (empty) delete S.items[n.id]; addFiles(fs, n && !n.col ? { x: n.x, y: empty ? n.y : n.y + 80 } : null); }, 10); return; }
    v.preventDefault(); v.stopPropagation(); const one = v.clipboardData.getData('text/plain').trim(), old = by(e.closest('.card')?.dataset.id);
    if (old?.type === 'note' && !old.sync && !e.textContent.trim() && /^https?:\/\/\S+$/i.test(one)) { const at = { x: old.x, y: old.y }, { col, ord } = old; e.onblur = null; e.blur(); delete S.items[old.id]; addText(one, at).then(() => { const k = by([...sel][0]); if (col && k) { k.col = col; k.ord = ord; commit(); } }); return; }
    const html = v.clipboardData.getData('text/html'); if (o.rich && html) document.execCommand('insertHTML', false, clean(html)); else document.execCommand('insertText', false, v.clipboardData.getData('text/plain')); };
  e.onkeydown = v => { v.stopPropagation(); keyEdit(v, e, o); };
  e.onblur = () => { put(); e.contentEditable = 'false'; e.removeAttribute('contenteditable'); e.onblur = null; o.done?.(); setTimeout(() => { commit(); inspect(); }); };
  inspect();
}
function keyEdit(v, e, o) {
  const m = v.metaKey || v.ctrlKey;
  if (v.key === 'Escape') { v.preventDefault(); e.blur(); return; }
  if (o.key?.(v) === true) { v.preventDefault(); return; }
  if (v.key === 'Enter' && !o.rich && !v.shiftKey) { v.preventDefault(); e.blur(); return; }
  if (!o.rich) return;
  const f = m && v.shiftKey ? { Digit1: 'h1', Digit2: 'h2', KeyU: 'ul', KeyO: 'ol', KeyX: 'strike' }[v.code] : m ? { KeyK: 'link', KeyJ: 'hi', Quote: 'quote', Period: 'code' }[v.code] : 0;
  if (f) { v.preventDefault(); fmt(f); return; }
  if (v.key === 'Tab') { v.preventDefault(); document.execCommand(v.shiftKey ? 'outdent' : 'indent'); return; }
  if (v.key === ' ') {                          // markdown at the start of a line
    const s = getSelection(), n = s.anchorNode; if (n?.nodeType !== 3) return;
    const t = n.textContent.slice(0, s.anchorOffset), k = { '#': 'h1', '##': 'h2', '-': 'ul', '*': 'ul', '1.': 'ol', '>': 'quote' }[t];
    if (k && (!n.previousSibling || n.previousSibling.nodeName === 'BR')) { v.preventDefault(); const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, t.length); s.removeAllRanges(); s.addRange(r); document.execCommand('delete');
      const tag = { h1: 'h1', h2: 'h2', quote: 'blockquote' }[k], rest = s.anchorNode.textContent.trim();
      if (tag && !rest) {
        const b = document.createElement(tag); b.append(document.createElement('br'));
        let at = s.anchorNode; while (at !== e && at.parentNode !== e) at = at.parentNode;
        if (at === e) { const kid = e.childNodes[s.anchorOffset]; if (kid?.nodeName === 'BR') kid.replaceWith(b); else e.insertBefore(b, kid || null); } else at.replaceWith(b);
        const q = document.createRange(); q.setStart(b, 0); q.collapse(true); s.removeAllRanges(); s.addRange(q);
      } else fmt(k); }
  }
}
function fmt(k) {
  const x = (c, a) => document.execCommand(c, false, a);
  const block = t => { const now = (document.queryCommandValue('formatBlock') || '').toLowerCase(); x('formatBlock', now === t ? 'div' : t); };
  if (k === 'link') { const u = safeURL(prompt('Link address') || ''); if (u) x('createLink', u); }
  else if (k === 'hi') { x('styleWithCSS', true); const on = !/^(rgba\(0, 0, 0, 0\)|transparent|)$/.test(document.queryCommandValue('backColor')) && document.queryCommandValue('backColor') === 'rgb(255, 224, 138)'; x('backColor', on ? 'transparent' : '#ffe08a'); x('styleWithCSS', false); }
  else ({ h1: () => block('h1'), h2: () => block('h2'), quote: () => block('blockquote'), code: () => block('pre'), ul: () => x('insertUnorderedList'), ol: () => x('insertOrderedList'), strike: () => x('strikeThrough'), left: () => x('justifyLeft'), center: () => x('justifyCenter') }[k] || (() => x(k)))();
}
const FMT = [['h1', 'H1', 'Large heading'], ['h2', 'H2', 'Heading'], ['bold', 'B', 'Bold'], ['italic', 'I', 'Italic'], ['underline', 'U', 'Underline'], ['strike', 'S', 'Strikethrough'], ['hi', 'Highlight', 'Highlight'], ['ul', '• List', 'Bullet list'], ['ol', '1. List', 'Numbered list'], ['quote', 'Quote', 'Quote'], ['code', 'Code', 'Code block'], ['link', 'Link', 'Link'], ['left', 'Left', 'Align left'], ['center', 'Center', 'Align centre']];
const fmtBar = () => FMT.map(([k, t, l]) => h('button', { type: 'button', title: l, 'aria-label': l, onpointerdown: e => e.preventDefault(), onclick: () => fmt(k) }, t));

/* ---------- embeds ---------- */
function embedFor(u) {
  let x; try { x = new URL(u); } catch { return null; } const H = x.hostname.replace(/^www\./, ''), p = x.pathname; let m;
  if (H === 'youtu.be' || /(^|\.)youtube\.com$/.test(H)) { const id = H === 'youtu.be' ? p.slice(1) : x.searchParams.get('v') || (m = p.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)) && m[1]; if (id && /^[\w-]+$/.test(id)) return { src: 'https://www.youtube-nocookie.com/embed/' + id, r: /^\/shorts\//.test(p) ? 16 / 9 : 9 / 16 }; }
  if (/vimeo\.com$/.test(H) && (m = p.match(/(\d{5,})/))) return { src: 'https://player.vimeo.com/video/' + m[1], r: 9 / 16 };
  if (H === 'open.spotify.com' && (m = p.match(/(track|album|playlist|episode|show|artist)\/(\w+)/))) return { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, h: 152 };
  if (H === 'soundcloud.com') return { src: 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(u), h: 166 };
  if (H === 'music.apple.com') return { src: 'https://embed.music.apple.com' + p + x.search, h: 175 };
  if (H === 'instagram.com' && (m = p.match(/\/(p|reel|reels|tv)\/([\w-]+)/))) return { src: `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/embed/`, h: 560, w: 340, name: m[1][0] === 'r' ? 'Instagram reel' : 'Instagram post' };
  if (/pinterest\./.test(H) && (m = p.match(/pin\/(?:.*--)?(\d+)/))) return { src: 'https://assets.pinterest.com/ext/embed.html?id=' + m[1], h: 480, pin: m[1], name: 'Pinterest pin' };
  if (H === 'pin.it') return null;
  if (H === 'figma.com' && /^\/(file|design|proto|board|slides|deck)\//.test(p)) return { src: 'https://www.figma.com/embed?embed_host=workflow&url=' + encodeURIComponent(u), r: .7 };
  return null;
}
const linkName = u => embedFor(u)?.name || new URL(u).hostname.replace(/^www\./, '');
function fitCard(i) { const e = embedFor(i.url); if (e?.w) i.w = Math.max(i.w, e.w); else if (e?.r > 1) i.w = 300; }
// Instagram's embed reports its real height once loaded
addEventListener('message', e => {
  if (e.origin !== 'https://www.instagram.com') return; let d = e.data; try { if (typeof d === 'string') d = JSON.parse(d); } catch { return; }
  const n = d?.type === 'MEASURE' && +d.details?.height, f = n > 120 && n < 2000 && [...document.querySelectorAll('#world iframe')].find(f => f.contentWindow === e.source); if (f) f.parentNode.style.height = Math.ceil(n) + 'px';
});
/* Picture previews. Pinterest gives pin pictures directly; other sites go through microlink.io, which reads the page's own preview picture. */
const publicHost = u => { const n = new URL(u).hostname; return n.includes('.') && !/^[\d.]+$|^\[|\.(local|internal|test|localhost)$/.test(n); };
async function pinInfo(id) {
  const r = await fetch('https://widgets.pinterest.com/v3/pidgets/pins/info/?pin_ids=' + id), d = (await r.json()).data?.[0], im = d?.images?.['564x'] || Object.values(d?.images || {})[0]; if (!im) return null;
  return { img: im.url, r: im.width / im.height, title: d.rich_metadata?.title || d.description?.trim() };
}
const unescape_ = t => { const a = document.createElement('textarea'); a.innerHTML = t; return a.value.replace(/\s+/g, ' ').trim(); };   // turns &amp; back into &
const busy = new Set();
async function preview(i) {
  if (i.type !== 'link' || !i.url || i.pv || busy.has(i.id)) return; let e = embedFor(i.url); if (e && !e.pin) return; busy.add(i.id); const url = i.url; let got = null, retry = false;
  try {
    if (e?.pin) got = await pinInfo(e.pin).catch(() => null);
    if (!got && S.noPv !== true && publicHost(url)) {
      const r = await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url)); if (r.status === 429) retry = true; const d = (await r.json()).data;
      const real = d?.url && embedFor(d.url); if (real?.pin) got = await pinInfo(real.pin).catch(() => null);
      if (!got && d) { const im = d.image?.url ? d.image : null; got = { img: im?.url, r: im?.width && im.height ? im.width / im.height : 1.6, title: d.title }; }
    } else if (!got && S.noPv) retry = true;
  } catch { retry = !navigator.onLine; }
  busy.delete(i.id); const k = S.items[i.id]; if (!k || k.url !== url || retry) return;
  const same = core() === snap; k.pv = got?.img ? 'pic' : 'none'; if (got?.img && safeURL(got.img)) { k.img = safeURL(got.img); k.r = clamp(got.r || 1.6, .3, 4); }
  if (got?.title && !/^\d+$/.test(got.title) && (!k.title || k.title === linkName(url))) k.title = unescape_(got.title).slice(0, 90); if (same) snap = core(); save(); render();
}
function previews() { onBoard(cur).filter(i => i.type === 'link' && !i.pv).slice(0, 12).forEach(preview); }
function mapSrc(q) {
  q = q.trim(); let m;
  if (/^https?:/i.test(q)) { if ((m = q.match(/\/place\/([^/@]+)/)) || (m = q.match(/[?&]q(?:uery)?=([^&]+)/)) || (m = q.match(/@(-?[\d.]+,-?[\d.]+)/))) q = decodeURIComponent(m[1].replace(/\+/g, ' ')); else return ''; }
  return 'https://maps.google.com/maps?output=embed&q=' + encodeURIComponent(q);
}
const frame = src => h('iframe', { src, title: 'Embedded content', loading: 'lazy', allow: 'fullscreen; encrypted-media; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin', sandbox: 'allow-scripts allow-same-origin allow-popups allow-presentation allow-forms' });

/* ---------- table formulas ---------- */
const colName = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
function calc(cells, r, c, seen = []) {
  const raw = cells[r]?.[c]; if (raw == null) throw '#REF'; if (raw[0] !== '=') return raw !== '' && !isNaN(raw) ? +raw : raw;
  const key = r + ',' + c; if (seen.includes(key)) throw '#LOOP'; seen = [...seen, key];
  const T = raw.slice(1).match(/"[^"]*"|[A-Za-z]+\d+|[A-Za-z]+|\d*\.?\d+|<=|>=|<>|[-+*/^(),:<>=&%]/g) || []; let p = 0;
  const ref = t => { const m = t.match(/^([A-Z]+)(\d+)$/i); let n = 0; for (const x of m[1].toUpperCase()) n = n * 26 + x.charCodeAt() - 64; return [m[2] - 1, n - 1]; };
  const isRef = t => /^[A-Za-z]+\d+$/.test(t || ''); const num = v => { if (Array.isArray(v)) v = v[0]; const n = v === '' ? 0 : +v; if (isNaN(n)) throw '#VALUE'; return n; };
  const F = {
    SUM: a => nums(a).reduce((x, y) => x + y, 0), AVERAGE: a => { const n = nums(a); if (!n.length) throw '#DIV/0'; return F.SUM([n]) / n.length; }, COUNT: a => nums(a).length, COUNTA: a => a.flat().filter(v => v !== '').length,
    MIN: a => Math.min(...nums(a)), MAX: a => Math.max(...nums(a)), ROUND: a => { const k = 10 ** (a[1] || 0); return Math.round(num(a[0]) * k) / k; }, ABS: a => Math.abs(num(a[0])), SQRT: a => Math.sqrt(num(a[0])), PRODUCT: a => nums(a).reduce((x, y) => x * y, 1),
    MEDIAN: a => { const n = nums(a).sort((x, y) => x - y), k = n.length >> 1; return n.length % 2 ? n[k] : (n[k - 1] + n[k]) / 2; }, IF: a => a[0] ? a[1] : a[2] ?? '', CONCAT: a => a.flat().join(''), LEN: a => String(a[0]).length, UPPER: a => String(a[0]).toUpperCase(), LOWER: a => String(a[0]).toLowerCase(),
    TODAY: () => new Date().toLocaleDateString('en-CA'), DAYS: a => Math.round((new Date(a[0]) - new Date(a[1])) / 864e5)
  };
  const nums = a => a.flat().filter(v => typeof v === 'number');
  const cmp = () => { let a = cat(); while (/^(=|<>|<|>|<=|>=)$/.test(T[p])) { const o = T[p++], b = cat(); a = o === '=' ? a == b : o === '<>' ? a != b : o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : a >= b; } return a; };
  const cat = () => { let a = add(); while (T[p] === '&') { p++; a = '' + a + add(); } return a; };
  const add = () => { let a = mul(); while (T[p] === '+' || T[p] === '-') a = T[p++] === '+' ? num(a) + num(mul()) : num(a) - num(mul()); return a; };
  const mul = () => { let a = pow(); while (T[p] === '*' || T[p] === '/') { if (T[p++] === '*') a = num(a) * num(pow()); else { const d = num(pow()); if (!d) throw '#DIV/0'; a = num(a) / d; } } return a; };
  const pow = () => { let a = un(); if (T[p] === '^') { p++; a = num(a) ** num(pow()); } return a; };
  const un = () => { if (T[p] === '-') { p++; return -num(un()); } let a = atom(); while (T[p] === '%') { p++; a = num(a) / 100; } return a; };
  const atom = () => {
    const t = T[p++]; if (t == null) throw '#ERROR';
    if (t === '(') { const v = cmp(); if (T[p++] !== ')') throw '#ERROR'; return v; }
    if (t[0] === '"') return t.slice(1, -1); if (/^[\d.]/.test(t)) return +t;
    if (isRef(t)) { const a = ref(t); if (T[p] === ':') { p++; if (!isRef(T[p])) throw '#ERROR'; const b = ref(T[p++]), out = []; for (let i = Math.min(a[0], b[0]); i <= Math.max(a[0], b[0]); i++) for (let j = Math.min(a[1], b[1]); j <= Math.max(a[1], b[1]); j++) out.push(calc(cells, i, j, seen)); return out; } return calc(cells, a[0], a[1], seen); }
    const f = F[t.toUpperCase()]; if (!f || T[p++] !== '(') throw '#NAME'; const args = []; if (T[p] !== ')') do args.push(cmp()); while (T[p] === ',' && ++p); if (T[p++] !== ')') throw '#ERROR'; return f(args);
  };
  const v = cmp(); if (p < T.length) throw '#ERROR'; return Array.isArray(v) ? v[0] : v;
}
function show(cells, r, c) { try { const v = calc(cells, r, c); return typeof v === 'number' ? String(+v.toFixed(8)) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v; } catch (e) { return typeof e === 'string' ? e : '#ERROR'; } }

/* ---------- board tile pattern: loops around dots, unique to each board ---------- */
function motif(id) {
  let s = 7; for (const c of id) s = (s * 31 + c.charCodeAt()) >>> 0; const n = 4, u = 12, bits = []; for (let k = 0; k < 4; k++) { bits.push(s & 1); s >>>= 3; }
  let d = '', dots = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = Math.min(x, n - 1 - x), b = Math.min(y, n - 1 - y); let t = bits[a * 2 + b] ^ (x >= n / 2) ^ (y >= n / 2); const X = x * u, Y = y * u, q = u / 2;
    d += t ? `M${X + q} ${Y}A${q} ${q} 0 0 1 ${X} ${Y + q}M${X + u} ${Y + q}A${q} ${q} 0 0 0 ${X + q} ${Y + u}` : `M${X + q} ${Y}A${q} ${q} 0 0 0 ${X + u} ${Y + q}M${X} ${Y + q}A${q} ${q} 0 0 1 ${X + q} ${Y + u}`;
    if (x && y) dots.push([X, Y]);
  }
  const g = svg('svg', { viewBox: '-3 -3 54 54', 'aria-hidden': 'true' }); g.append(svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round' }), ...dots.map(([x, y]) => svg('circle', { cx: x, cy: y, r: 1.7, fill: 'currentColor' }))); return g;
}
const count = b => { const k = onBoard(b).filter(i => i.type !== 'line').length; return k === 1 ? '1 card' : k + ' cards'; };
const size = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const tile = b => h('div', { class: 'tile', style: color(b.color) && { background: b.color, color: '#fff' } }, motif(b.id));

/* ---------- card contents ---------- */
const caption = i => (i.cap || sel.has(i.id)) && h('div', { class: 'cap' }, ed(i.cap, v => i.cap = v, 'Add a caption'));
function urlForm(i, ph, go) {
  const inp = h('input', { type: 'text', placeholder: ph, 'aria-label': ph, class: 'nodrag', onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') ok(); } });
  const ok = () => { if (inp.value.trim()) go(inp.value.trim()); };
  return h('div', { class: 'pad url' }, inp, h('button', { class: 'pri nodrag', onclick: ok }, 'Add'));
}
const embedBox = (src, w, hh) => h('div', { class: 'media', style: { height: hh ? hh + 'px' : '', aspectRatio: hh ? '' : String(w) } }, frame(src), h('div', { class: 'shield' }));
const BUILD = {
  note: i => { const e = h('div', { class: 'pad' }, ed(i.html, v => { i.html = v; if (i.sync) all().forEach(k => { if (k.sync === i.sync) k.html = v; }); }, 'Start writing…', { rich: true, cls: 'rich' })); if (i.sync) e.append(h('small', { style: { color: 'var(--soft)' } }, '⟳ Synced with ' + (all().filter(k => k.sync === i.sync && alive(k)).length - 1) + ' other')); return e; },
  doc: i => h('div', { class: 'pad' }, h('div', { class: 'frow' }, h('span', { class: 'ext' }, 'DOC'), h('div', {}, h('b', {}, i.title || 'Untitled document'), h('small', {}, plain(i.html).split(/\s+/).filter(Boolean).length + ' words'))), i.preview !== false && plain(i.html) && h('div', { style: { marginTop: '8px', color: 'var(--soft)', maxHeight: '110px', overflow: 'hidden' } }, plain(i.html).slice(0, 260)), h('button', { class: 'nodrag mini', onclick: () => openDoc(i) }, 'Open document')),
  board: i => { const b = S.boards[i.ref]; if (!b) return h('div', { class: 'pad' }, 'This board was deleted.'); return [tile(b), h('div', {}, h('div', { class: 'nm' }, ed(b.name, v => b.name = v, 'Board name', { all: true })), h('small', {}, (i.alias ? '↗ ' : '') + (b.template ? 'Template · ' : '') + count(i.ref)))]; },
  column: i => [h('div', { class: 'colh' }, ed(i.title, v => i.title = v, 'Column title', { all: true }), h('small', { style: { color: 'var(--soft)' } }, String(kidsOf(i.id).length)), h('button', { class: 'nodrag mini', 'aria-label': i.fold ? 'Expand column' : 'Collapse column', onclick: () => { i.fold = !i.fold; commit(); } }, i.fold ? '＋' : '－')), h('div', { class: 'colb', hidden: !!i.fold })],
  todo: i => {
    const box = h('div', { class: 'pad todo' }, h('b', {}, ed(i.title, v => i.title = v, 'List title')));
    i.tasks.forEach((t, n) => {
      const late = t.due && !t.ok && new Date(t.due) < new Date();
      const f = ed(t.t, v => t.t = v, 'New task', { key: e => {
        if (e.key === 'Enter') { const k = { id: uid(), t: '' }; i.tasks.splice(n + 1, 0, k); refocus(i, k.id); return true; }
        if (e.key === 'Backspace' && !f.textContent && i.tasks.length > 1) { i.tasks.splice(n, 1); refocus(i, i.tasks[Math.max(0, n - 1)].id); return true; }
      } }); f.dataset.task = t.id;
      box.append(h('div', { class: 't' + (t.ok ? ' done' : '') }, h('input', { type: 'checkbox', class: 'nodrag', checked: !!t.ok, 'aria-label': t.t || 'Task', onchange: e => { t.ok = e.target.checked; commit(); } }),
        h('div', { style: { flex: 1 } }, f, (t.due || t.who) && h('div', { class: 'meta' + (late ? ' late' : '') }, [t.who && '@' + t.who, t.due && 'Due ' + new Date(t.due).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · '))),
        h('button', { class: 'nodrag mini', 'aria-label': 'Task options', onclick: () => taskDialog(i, t) }, '⋯')));
    });
    box.append(h('button', { class: 'nodrag mini', onclick: () => { const k = { id: uid(), t: '' }; i.tasks.push(k); refocus(i, k.id); } }, '+ Add task')); return box;
  },
  image: i => { const src = i.file ? fileURL(i.file) : safeURL(i.url); return [h('div', { class: 'media', style: { aspectRatio: String(i.r || 1.33) } }, h('img', { src, alt: i.cap || i.name || 'Image', draggable: 'false' })), caption(i)]; },
  video: i => i.file ? [h('div', { class: 'media', style: { aspectRatio: String(i.r || 1.78) } }, h('video', { src: fileURL(i.file), controls: true, loop: !!i.loop, muted: !!i.auto, autoplay: !!i.auto, playsinline: '', preload: 'metadata', onloadedmetadata: e => { const r = e.target.videoWidth / e.target.videoHeight; if (r && Math.abs(r - (i.r || 0)) > .01) { i.r = r; e.target.parentNode.style.aspectRatio = r; save(); } } }), h('div', { class: 'shield' })), caption(i)]
    : i.url ? [embedBox(embedFor(i.url)?.src, embedFor(i.url)?.r ? 1 / embedFor(i.url).r : 0, embedFor(i.url)?.h), h('div', { class: 'cap' }, ed(i.cap, v => i.cap = v, 'Video'))]
      : urlForm(i, 'YouTube, Vimeo or Instagram link', u => { const l = safeURL(u); if (!embedFor(l)) return toast('Paste a YouTube or Vimeo link, or use Upload for a file.'); i.url = l; fitCard(i); commit(); }),
  audio: i => i.file ? h('div', { class: 'pad' }, h('b', { style: { display: 'block', marginBottom: '8px', overflowWrap: 'anywhere' } }, i.name), h('audio', { class: 'nodrag', src: fileURL(i.file), controls: true, loop: !!i.loop, preload: 'metadata' }))
    : i.url ? [embedBox(embedFor(i.url)?.src, 0, embedFor(i.url)?.h || 166), h('div', { class: 'cap' }, ed(i.cap, v => i.cap = v, 'Audio'))]
      : urlForm(i, 'Spotify, SoundCloud or Apple Music link', u => { const l = safeURL(u); if (!embedFor(l)) return toast('That link can’t be played here. Use Upload for a file.'); i.url = l; commit(); }),
  link: i => { if (!i.url) return urlForm(i, 'Paste a link', u => { u = safeURL(u); if (!u) return toast('That doesn’t look like a link.'); i.url = u; i.title ||= linkName(u); fitCard(i); commit(); preview(i); });
    const pic = i.embed !== false && safeURL(i.img); let e = i.embed !== false && !pic && embedFor(i.url); const u = safeURL(i.url); if (e?.pin) e = null;
    return [pic && h('div', { class: 'media', style: { aspectRatio: String(i.r || 1.6) } }, h('img', { src: pic, alt: i.title || 'Link preview', draggable: 'false', referrerpolicy: 'no-referrer', onerror: v => v.target.parentNode.remove() })), e && embedBox(e.src, e.r ? 1 / e.r : 0, e.h), h('div', { class: 'pad' }, h('div', { class: 'frow' }, !e && !pic && h('span', { class: 'ext' }, new URL(u).hostname.replace(/^www\./, '')[0].toUpperCase()), h('div', { style: { flex: 1, minWidth: 0 } }, h('b', {}, ed(i.title, v => i.title = v, 'Title')), h('a', { class: 'nodrag', href: u, target: '_blank', rel: 'noopener noreferrer', style: { fontSize: '13px', overflowWrap: 'anywhere' } }, u.length > 70 ? u.slice(0, 70) + '…' : u))), (i.cap || sel.has(i.id)) && ed(i.cap, v => i.cap = v, 'Add a description'))]; },
  map: i => i.q ? [embedBox(mapSrc(i.q), 4 / 3), h('div', { class: 'cap' }, ed(i.cap, v => i.cap = v, 'Place name'))] : urlForm(i, 'Place name or Google Maps link', q => { if (!mapSrc(q)) return toast('Use the full Google Maps link, or type the place name.'); i.q = q; if (!/^http/.test(q)) i.cap = q; commit(); }),
  table: i => {
    const cols = i.cells[0].length, t = h('table', { class: 'g' }), tds = [];
    const paint = () => tds.forEach(([d, r, c]) => { if (!d.firstChild.isContentEditable) cellFill(d.firstChild, r, c); });
    const cellFill = (e, r, c) => { const v = show(i.cells, r, c); if (v === '[ ]' || v === '[x]') { e.replaceChildren(h('input', { type: 'checkbox', class: 'nodrag', checked: v === '[x]', 'aria-label': 'Cell ' + colName(c) + (r + 1), onchange: x => { i.cells[r][c] = x.target.checked ? '[x]' : '[ ]'; commit(); } })); } else e.textContent = v; };
    t.append(h('tr', {}, h('th'), ...i.cells[0].map((_, c) => h('th', {}, colName(c)))));
    i.cells.forEach((row, r) => t.append(h('tr', {}, h('th', {}, String(r + 1)), ...row.map((_, c) => {
      const e = ed('', v => { i.cells[r][c] = v; }, null, { raw: () => i.cells[r][c], done: paint, key: k => {
        const go = (a, b) => { const n = tds.find(z => z[1] === a && z[2] === b); if (n) { e.blur(); activate(n[0].firstChild); return true; } };
        if (k.key === 'Tab') return go(c + (k.shiftKey ? -1 : 1) < 0 ? r - 1 : c + 1 >= cols && !k.shiftKey ? r + 1 : r, (c + (k.shiftKey ? -1 : 1) + cols) % cols) || true;
        if (k.key === 'Enter' && !k.shiftKey) return go(r + 1, c); if (k.altKey && k.key === 'ArrowDown') { i.cells.splice(r + 1, 0, Array(cols).fill('')); e.blur(); return true; } if (k.altKey && k.key === 'ArrowRight') { i.cells.forEach(w => w.splice(c + 1, 0, '')); e.blur(); return true; }
      } }); e.dataset.cell = '1'; const d = h('td', { style: { fontWeight: i.head && !r ? 700 : '', background: i.head && !r ? 'var(--tint)' : '' } }, e); tds.push([d, r, c]); return d;
    }))));
    paint(); return [h('div', { class: 'cap', style: { fontWeight: 700 } }, ed(i.title, v => i.title = v, 'Table title')), t];
  },
  swatch: i => { const c = color(i.color) || INKS[1], n = parseInt(c.slice(1, 7), 16); return [h('div', { class: 'sw', style: { background: c } }, h('input', { type: 'color', class: 'nodrag', value: c, 'aria-label': 'Colour', onchange: e => { i.color = e.target.value; commit(); } })), h('div', { class: 'cap' }, h('b', {}, ed(i.title, v => i.title = v, 'Colour name')), h('small', {}, c.toUpperCase() + ' · RGB ' + [n >> 16, n >> 8 & 255, n & 255].join(' ')))]; },
  comment: i => {
    if (i.pinTo) return h('span', { title: i.msgs.map(m => m.who + ': ' + m.t).join('\n') }, String(i.msgs.length || '…'));
    return h('div', { class: 'pad' }, commentThread(i, commit));
  },
  file: i => h('div', { class: 'pad frow' }, h('span', { class: 'ext' }, (i.name.split('.').pop() || 'file').slice(0, 5).toUpperCase()), h('div', { style: { minWidth: 0 } }, h('b', {}, i.name), h('small', {}, size(i.size || 0) + ' '), h('a', { class: 'nodrag', href: fileURL(i.file), download: i.name }, 'Download'), i.mime === 'application/pdf' && [' ', h('a', { class: 'nodrag', href: fileURL(i.file), target: '_blank' }, 'Open')])),
  drawing: i => { const g = svg('svg', { viewBox: `0 0 ${i.vw} ${i.vh}` }); i.strokes.forEach(s => g.append(svg('path', { d: strokeD(s.p), fill: 'none', stroke: color(s.c) || INKS[0], 'stroke-width': s.s, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))); return g; }
};
const strokeD = p => p.length < 2 ? `M${p[0]}l.01 0` : 'M' + p[0] + p.slice(1).map((q, k) => `Q${p[k]} ${(p[k][0] + q[0]) / 2} ${(p[k][1] + q[1]) / 2}`).join('') + 'L' + p.at(-1);
function commentThread(i, done) {
  const box = h('div', {}); let reacts = ['👍', '❤️', '🎉', '👀'];
  i.msgs.forEach((m, n) => box.append(h('div', { class: 'msg' }, h('b', {}, m.who), ' ', h('small', {}, new Date(m.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })), h('div', { style: { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' } }, m.t),
    ...reacts.filter(r => m.re?.[r]).map(r => h('button', { class: 'mini nodrag', onclick: () => { delete m.re[r]; done(); } }, r)), h('button', { class: 'mini nodrag', title: 'React', 'aria-label': 'React', onclick: e => menu(e.clientX, e.clientY, reacts.map(r => [r, () => { (m.re ||= {})[r] = 1; done(); }])) }, '☺+'), h('button', { class: 'mini nodrag', onclick: () => { i.msgs.splice(n, 1); done(); } }, 'Delete'))));
  const inp = h('input', { type: 'text', class: 'nodrag', placeholder: i.msgs.length ? 'Reply…' : 'Write a comment…', 'aria-label': 'Comment', onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') send(); } });
  const send = () => { const t = inp.value.trim(); if (!t) return; i.msgs.push({ who: S.me || 'Me', at: Date.now(), t }); inp.blur(); done(); };
  box.append(h('div', { class: 'url', style: { marginTop: '6px' } }, inp, h('button', { class: 'nodrag', onclick: send }, 'Send'))); return box;
}
function refocus(i, task) { document.activeElement?.blur?.(); setTimeout(() => { commit(); const e = world.querySelector(`[data-task="${task}"]`); if (e) activate(e); }, 5); }

/* ---------- render ---------- */
const els = new Map(); let rendered;
const ro = new ResizeObserver(() => requestAnimationFrame(drawLines));
function sig(i) {
  const { x, y, w, h: hh, z, ord, board, ...r } = i; let s = JSON.stringify(r) + sel.has(i.id) * ['image', 'link', 'video'].includes(i.type);
  if (i.labels) s += JSON.stringify(i.labels.map(l => S.labels[l]));
  if (i.type === 'board') s += JSON.stringify(S.boards[i.ref]) + count(i.ref); if (i.type === 'column') s += kidsOf(i.id).length; if (i.sync) s += all().filter(k => k.sync === i.sync && alive(k)).length;
  if (i.file) s += fileURL(i.file); return s;
}
function ensure(i) {
  let e = els.get(i.id); if (!e) { e = h('div', { 'data-id': i.id }); els.set(i.id, e); ro.observe(e); }
  const s = sig(i);
  if (e._s !== s && !(e.contains(document.activeElement) && document.activeElement !== e)) {
    e._s = s; const col = i.type === 'column' && e.querySelector('.colb'), keep = col ? [...col.children] : [];
    const tone = color(i.tone);
    e.className = 'card ' + ({ board: 'boardc', column: 'colc', comment: 'cm cmc', drawing: 'drw' }[i.type] || '') + (i.pinTo ? ' pin' : '') + (tone ? ' tone' : ''); e.style.background = tone;
    e.replaceChildren(...[BUILD[i.type](i)].flat().filter(Boolean));
    if (i.labels?.length) e.append(h('div', { class: 'labs' }, i.labels.filter(l => S.labels[l]).map(l => h('span', { class: 'lab', style: { background: color(S.labels[l].color) } }, S.labels[l].name))));
    if (i.locked) e.append(h('span', { class: 'lock', title: 'Locked' }, '🔒')); else if (!i.pinTo && i.type !== 'board') e.append(h('i', { class: 'ctl rz' }));
    if (!i.pinTo) e.append(h('i', { class: 'ctl lk', title: 'Drag to connect' }));
    if (col) e.querySelector('.colb').append(...keep);
  }
  e.classList.toggle('sel', sel.has(i.id)); e.classList.toggle('incol', !!i.col); pos(i, e); return e;
}
function pos(i, e = els.get(i.id)) {
  if (!e) return; if (i.pinTo) return; e.style.left = i.x + 'px'; e.style.top = i.y + 'px'; e.style.width = i.w + 'px'; e.style.zIndex = i.z || 0;
  e.style.height = i.type === 'drawing' ? i.w * i.vh / i.vw + 'px' : ''; e.style.minHeight = i.h && i.type !== 'drawing' ? i.h + 'px' : '';
}
function render() {
  if (rendered !== cur) { els.forEach(e => { ro.unobserve(e); e.remove(); }); els.clear(); rendered = cur; }
  const live = new Set(), list = onBoard(cur).filter(i => i.type !== 'line');
  const top = list.filter(i => !i.col).sort((a, b) => (a.type === 'comment') - (b.type === 'comment'));
  for (const i of top) {
    if (i.pinTo && !(by(i.pinTo) && alive(by(i.pinTo)))) continue;
    const e = ensure(i); live.add(i.id); if (e.parentNode !== world) world.append(e);
    if (i.type === 'column') { const b = e.querySelector('.colb'); kidsOf(i.id).forEach((k, n) => { const c = ensure(k); live.add(k.id); if (b.children[n] !== c) b.insertBefore(c, b.children[n] || null); }); }
  }
  els.forEach((e, id) => { if (!live.has(id)) { ro.unobserve(e); e.remove(); els.delete(id); } });
  drawLines(); chrome(); inspect(); drawTray();
}
function rect(id) {
  let e = els.get(id); if (!e) return null; if (e.offsetParent === null && !world.contains(e)) return null; const i = by(id); if (i.col && by(i.col)?.fold) return rect(i.col);
  const w = e.offsetWidth, hh = e.offsetHeight; let x = 0, y = 0; while (e && e !== world) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return { x, y, w, h: hh };
}
const mid = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
function edge(r, to) { const c = mid(r), dx = to.x - c.x, dy = to.y - c.y; if (!dx && !dy) return c; const k = Math.min((r.w / 2 + 6) / Math.abs(dx || 1e-9), (r.h / 2 + 6) / Math.abs(dy || 1e-9)); return k > 1 ? c : { x: c.x + dx * k, y: c.y + dy * k }; }
/* Lines go round the cards in between: shortest path over a grid of lanes, preferring few turns and some breathing space. */
const routes = new Map();
const cuts = (a, b, r, g) => { let t0 = 0, t1 = 1; const dx = b.x - a.x, dy = b.y - a.y; for (const [p, q] of [[-dx, a.x - r.x + g], [dx, r.x + r.w + g - a.x], [-dy, a.y - r.y + g], [dy, r.y + r.h + g - a.y]]) { if (!p) { if (q <= 0) return false; } else { const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); if (t0 >= t1) return false; } } return true; };
function obstacles(l, a, b) {
  const ends = [l.a.id, l.b.id].filter(Boolean), boxes = new Set(ends.map(id => by(id)?.col).filter(Boolean)), out = [], x0 = Math.min(a.x, b.x) - 400, x1 = Math.max(a.x, b.x) + 400, y0 = Math.min(a.y, b.y) - 400, y1 = Math.max(a.y, b.y) + 400;
  for (const id of els.keys()) {
    const i = by(id); if (!i || ends.includes(id) || boxes.has(id) || i.pinTo || i.type === 'drawing' || i.col && !boxes.has(i.col)) continue;
    const r = rect(id); if (!r || r.x > x1 || r.x + r.w < x0 || r.y > y1 || r.y + r.h < y0) continue;
    if ([!l.a.id && a, !l.b.id && b].some(p => p && p.x > r.x - 10 && p.x < r.x + r.w + 10 && p.y > r.y - 10 && p.y < r.y + r.h + 10)) continue;   // a loose end resting on a card
    out.push(r);
  }
  const d = r => Math.abs(r.x + r.w / 2 - (a.x + b.x) / 2) + Math.abs(r.y + r.h / 2 - (a.y + b.y) / 2); return out.length > 40 ? out.sort((p, q) => d(p) - d(q)).slice(0, 40) : out;
}
function route(A, B, obs, M) {
  const dot = r => !r.w && !r.h, solid = [...obs, ...[A, B].filter(r => !dot(r))], X = new Set(), Y = new Set(), wide = M + 14;
  for (const r of solid) { for (const g of [M, wide]) { X.add(r.x - g); X.add(r.x + r.w + g); Y.add(r.y - g); Y.add(r.y + r.h + g); } } for (const r of [A, B]) { X.add(r.x + r.w / 2); Y.add(r.y + r.h / 2); }
  const xs = [...X].sort((p, q) => p - q), ys = [...Y].sort((p, q) => p - q), nx = xs.length, ny = ys.length, N = nx * ny, wh = new Uint8Array(N), wv = new Uint8Array(N), inn = new Uint8Array(N);
  for (const [g, val] of [[wide, 1], [M, 2]]) for (const r of solid) {
    const lx = r.x - g + .01, hx = r.x + r.w + g - .01, ly = r.y - g + .01, hy = r.y + r.h + g - .01;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, iy = ys[j] > ly && ys[j] < hy, ix = xs[i] > lx && xs[i] < hx; if (iy && i + 1 < nx && xs[i] < hx && xs[i + 1] > lx && wh[k] < val) wh[k] = val; if (ix && j + 1 < ny && ys[j] < hy && ys[j + 1] > ly && wv[k] < val) wv[k] = val; if (val === 2 && ix && iy) inn[k] = 1; }
  }
  const ports = (r, enter) => { const out = [], add = (i, j, d, c) => { const k = j * nx + i; if (i >= 0 && j >= 0 && !inn[k]) out.push([k * 4 + (enter ? (d + 2) % 4 : d), c]); }; if (dot(r)) { const i = xs.indexOf(r.x), j = ys.indexOf(r.y); for (let d = 0; d < 4; d++) add(i, j, d, 0); return out; }
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, iw = Math.min(r.w / 3, 24), ih = Math.min(r.h / 3, 24);
    ys.forEach((y, j) => { if (y >= r.y + ih && y <= r.y + r.h - ih) { const c = Math.abs(y - cy) * .4; add(xs.indexOf(r.x + r.w + M), j, 0, c); add(xs.indexOf(r.x - M), j, 2, c); } }); xs.forEach((x, i) => { if (x >= r.x + iw && x <= r.x + r.w - iw) { const c = Math.abs(x - cx) * .4; add(i, ys.indexOf(r.y + r.h + M), 1, c); add(i, ys.indexOf(r.y - M), 3, c); } }); return out; };
  const goal = new Map(ports(B, true)), dist = new Float64Array(N * 4).fill(Infinity), prev = new Int32Array(N * 4).fill(-1), H = [], push = (c, s) => { let k = H.length; H.push([c, s]); while (k) { const q = k - 1 >> 1; if (H[q][0] <= H[k][0]) break; [H[q], H[k]] = [H[k], H[q]]; k = q; } }, pop = () => { const t = H[0], z = H.pop(); if (H.length) { H[0] = z; for (let k = 0; ;) { let c = 2 * k + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[k][0] <= H[c][0]) break; [H[k], H[c]] = [H[c], H[k]]; k = c; } } return t; };
  for (const [s, c] of ports(A)) if (c < dist[s]) { dist[s] = c; push(c, s); } let best = Infinity, last = -1;
  while (H.length) {
    const [c, s] = pop(); if (c >= best) break; if (c > dist[s]) continue; const e = goal.get(s); if (e != null && c + e < best) { best = c + e; last = s; }
    const d = s & 3, k = s >> 2, i = k % nx, j = (k - i) / nx;
    for (const t of [0, 1, 3]) { const D = (d + t) % 4, I = i + (D === 0) - (D === 2), J = j + (D === 1) - (D === 3); if (I < 0 || J < 0 || I >= nx || J >= ny) continue; const w = D === 0 ? wh[k] : D === 2 ? wh[k - 1] : D === 1 ? wv[k] : wv[k - nx]; if (w === 2) continue; const n = c + Math.abs(xs[I] - xs[i] + ys[J] - ys[j]) * (w ? 1.35 : 1) + (t ? 45 : 0), q = (J * nx + I) * 4 + D; if (n < dist[q]) { dist[q] = n; prev[q] = s; push(n, q); } }
  }
  if (last < 0) return null; const pts = []; for (let s = last; s >= 0; s = prev[s]) { const k = s >> 2; pts.unshift({ x: xs[k % nx], y: ys[Math.floor(k / nx)], d: s & 3 }); }
  const ext = (p, d, r, sign) => { if (dot(r)) return { x: r.x, y: r.y }; const g = sign * (M - 5); return { x: p.x + (d === 0 ? g : d === 2 ? -g : 0), y: p.y + (d === 1 ? g : d === 3 ? -g : 0) }; };
  const full = [ext(pts[0], pts[0].d, A, -1), ...pts, ext(pts.at(-1), pts.at(-1).d, B, 1)].filter((p, n, L) => !n || Math.hypot(p.x - L[n - 1].x, p.y - L[n - 1].y) > .5);
  return full.filter((p, n, L) => !n || n === L.length - 1 || Math.abs((L[n + 1].x - p.x) * (p.y - L[n - 1].y) - (L[n + 1].y - p.y) * (p.x - L[n - 1].x)) > .5);
}
function smooth(P) { let d = `M${P[0].x} ${P[0].y}`; for (let n = 1; n < P.length - 1; n++) { const p = P[n], u = P[n - 1], v = P[n + 1], lu = Math.hypot(p.x - u.x, p.y - u.y), lv = Math.hypot(p.x - v.x, p.y - v.y), r = Math.min(30, lu / (n === 1 ? 1.15 : 2), lv / (n === P.length - 2 ? 1.6 : 2)); d += `L${p.x + (u.x - p.x) * r / lu} ${p.y + (u.y - p.y) * r / lu}Q${p.x} ${p.y} ${p.x + (v.x - p.x) * r / lv} ${p.y + (v.y - p.y) * r / lv}`; } return d + `L${P.at(-1).x} ${P.at(-1).y}`; }
function halfway(P) { let t = 0; for (let n = 1; n < P.length; n++) t += Math.hypot(P[n].x - P[n - 1].x, P[n].y - P[n - 1].y); t /= 2; for (let n = 1; n < P.length; n++) { const s = Math.hypot(P[n].x - P[n - 1].x, P[n].y - P[n - 1].y); if (t <= s) { const k = t / (s || 1); return { x: P[n - 1].x + (P[n].x - P[n - 1].x) * k, y: P[n - 1].y + (P[n].y - P[n - 1].y) * k }; } t -= s; } return P[0]; }
function geo(l) {
  const g = straight(l); if (!g || l.bx || l.by || l.direct) return g;
  const obs = obstacles(l, g.a, g.b); if (!obs.some(r => cuts(g.a, g.b, r, 3))) return g;
  const A = l.a.id ? rect(l.a.id) : { ...l.a, w: 0, h: 0 }, B = l.b.id ? rect(l.b.id) : { ...l.b, w: 0, h: 0 }, key = [A, B, ...obs].map(r => `${r.x},${r.y},${r.w},${r.h}`).join('|');
  let P = routes.get(key); if (P === undefined) { P = route(A, B, obs, 9) || route(A, B, obs, 6); if (routes.size > 400) routes.clear(); routes.set(key, P); }
  return P ? { a: P[0], b: P.at(-1), c: P[1], ca: P[1], cb: P.at(-2), m: halfway(P), d: smooth(P), pts: P } : g;
}
function straight(l) {
  const ra = l.a.id && rect(l.a.id), rb = l.b.id && rect(l.b.id); if (l.a.id && !ra || l.b.id && !rb) return null;
  let a = ra ? mid(ra) : l.a, b = rb ? mid(rb) : l.b; const bx = l.bx || 0, by_ = l.by || 0, c = { x: (a.x + b.x) / 2 + 2 * bx, y: (a.y + b.y) / 2 + 2 * by_ };
  if (ra) a = edge(ra, bx || by_ ? c : b); if (rb) b = edge(rb, bx || by_ ? c : ra ? mid(ra) : a);
  const cc = { x: (a.x + b.x) / 2 + 2 * bx, y: (a.y + b.y) / 2 + 2 * by_ }; return { a, b, c: cc, m: { x: (a.x + b.x) / 2 + bx, y: (a.y + b.y) / 2 + by_ } };
}
function drawLines() {
  if (!S) return; linesEl.replaceChildren();
  for (const i of all()) if (i.pinTo && els.has(i.id)) { const r = rect(i.pinTo), e = els.get(i.id); if (r) { e.style.left = r.x + r.w - 14 + 'px'; e.style.top = r.y - 18 + 'px'; e.style.zIndex = 5500; } }
  const head = (p, f, w, c) => { const t = Math.atan2(p.y - f.y, p.x - f.x), s = 7 + w * 2.2; return svg('path', { d: `M${p.x} ${p.y}L${p.x - s * Math.cos(t - .45)} ${p.y - s * Math.sin(t - .45)}M${p.x} ${p.y}L${p.x - s * Math.cos(t + .45)} ${p.y - s * Math.sin(t + .45)}`, stroke: c, 'stroke-width': w, 'stroke-linecap': 'round', fill: 'none' }); };
  for (const l of onBoard(cur)) if (l.type === 'line') {
    const g = geo(l); if (!g) continue; const d = g.d || `M${g.a.x} ${g.a.y}Q${g.c.x} ${g.c.y} ${g.b.x} ${g.b.y}`, c = color(l.color) || 'currentColor', w = l.wt || 2.5, G = svg('g', { 'data-line': l.id, class: sel.has(l.id) ? 'on' : '' });
    G.append(svg('path', { d, fill: 'none', stroke: c, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-dasharray': l.dash ? `${w * 3} ${w * 3}` : null }), svg('path', { d, class: 'hit' }));
    if (l.end !== false) G.append(head(g.b, g.cb || (g.c.x === g.b.x && g.c.y === g.b.y ? g.a : g.c), w, c)); if (l.start) G.append(head(g.a, g.c, w, c));
    if (l.text) { const t = svg('text', { x: g.m.x, y: g.m.y - 9 }); t.textContent = l.text; G.append(t); }
    if (sel.has(l.id) && !l.locked) for (const k of ['a', 'm', 'b']) G.append(svg('circle', { cx: g[k].x, cy: g[k].y, r: 7, class: 'han', 'data-h': k }));
    linesEl.append(G);
  }
}

/* ---------- view ---------- */
const V = () => S.views[cur] ||= { x: 40, y: 30, z: 1 };
function applyView(glide) { const v = V(); world.classList.toggle('glide', !!glide); world.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`; const g = 24 * v.z * (v.z < .5 ? 2 : 1); vp.style.backgroundSize = g + 'px ' + g + 'px'; vp.style.backgroundPosition = `${v.x}px ${v.y}px`; const z = $('#zv'); if (z) z.textContent = Math.round(v.z * 100) + '%'; }
const toW = (cx, cy) => { const r = vp.getBoundingClientRect(), v = V(); return { x: (cx - r.left - v.x) / v.z, y: (cy - r.top - v.y) / v.z }; };
function zoomAt(z, cx, cy) { const v = V(), r = vp.getBoundingClientRect(); cx ??= r.left + r.width / 2; cy ??= r.top + r.height / 2; const p = toW(cx, cy); v.z = clamp(z, .1, 4); v.x = cx - r.left - p.x * v.z; v.y = cy - r.top - p.y * v.z; applyView(); save(); }
function bounds(ids) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const add = r => { if (r) { a = Math.min(a, r.x); b = Math.min(b, r.y); c = Math.max(c, r.x + r.w); d = Math.max(d, r.y + r.h); } }; for (const i of onBoard(cur)) if (!ids || ids.includes(i.id)) { if (i.type === 'line') { const g = geo(i); if (g) (g.pts || [g.a, g.b, g.m]).forEach(p => add({ ...p, w: 0, h: 0 })); } else add(rect(i.id)); } return a > c ? null : { x: a, y: b, w: c - a, h: d - b }; }
function fit(ids, glide) { const b = bounds(ids); if (!b) { Object.assign(V(), { x: 40, y: 30, z: 1 }); return applyView(glide); } const r = vp.getBoundingClientRect(), pad = ids ? 60 : 50, bot = document.body.classList.contains('present') ? 70 : 100, v = V(); v.z = clamp(Math.min((r.width - pad * 2) / b.w, (r.height - pad - bot) / b.h), .1, ids ? 2.5 : 1.2); v.x = (r.width - b.w * v.z) / 2 - b.x * v.z; v.y = (r.height - bot + pad / 2 - b.h * v.z) / 2 - b.y * v.z; applyView(glide); save(); }
function open(b, push = true) {
  if (!S.boards[b]) b = 'home'; document.activeElement?.blur?.(); cur = b; sel.clear(); S.recent = [b, ...S.recent.filter(x => x !== b)].slice(0, 12);
  useTab(); if (push) history.pushState({ b, tab }, '', '#' + b); else history.replaceState({ b, tab }, '', '#' + b); document.title = S.boards[b].name + ' · ' + APP; render(); if (!S.views[b]) fit(); applyView(); save(); previews();
}
window.onpopstate = e => { const b = location.hash.slice(1) || 'home'; if (e.state?.tab && S.tabs.some(t => t.id === e.state.tab)) tab = e.state.tab; open(liveBoard(b) ? b : 'home', false); };

/* ---------- tabs: each one is an open board, like documents in an image editor ---------- */
let tab = null;                         // id of the tab this window is showing
const liveBoard = b => b === 'home' || !!S.boards[b] && !!boardItem(b) && alive(boardItem(b));
function useTab() {
  S.tabs ||= []; let t = S.tabs.find(x => x.id === tab);
  if (!t) { t = S.tabs.find(x => x.b === cur); if (!t) S.tabs.push(t = { id: uid(), b: cur }); tab = t.id; }
  t.b = cur; S.tab = tab; S.tabs = S.tabs.filter(x => x.id === tab || liveBoard(x.b)); return t;
}
function openTab(b) { let t = S.tabs.find(x => x.b === b); if (!t) S.tabs.splice(S.tabs.findIndex(x => x.id === tab) + 1, 0, t = { id: uid(), b }); goTab(t.id); }
function goTab(id) { const t = S.tabs.find(x => x.id === id); if (!t || id === tab) return; if (mode === 'draw') endDraw(); document.activeElement?.blur?.(); tab = id; open(t.b); }
function closeTab(id) {
  const n = S.tabs.findIndex(x => x.id === id); if (n < 0) return; if (id === tab && mode === 'draw') endDraw();
  S.tabs.splice(n, 1); if (id !== tab) { save(); return drawTabs(); }
  const t = S.tabs[n] || S.tabs[n - 1]; if (t) { tab = t.id; open(t.b); } else { tab = null; open('home'); }
}
function newTab() {                     // a new board, kept on Home, opened in its own tab
  if (mode === 'draw') endDraw(); document.activeElement?.blur?.();
  const box = i => [i.x, i.y, i.w || 200, i.h || (i.type === 'board' ? 130 : 320)], L = onBoard('home').filter(i => !i.col && !i.pinTo && i.type !== 'line').map(box);
  let x = 40, y = 40; for (let n = 0; n < 600; n++) { x = 40 + n % 8 * 160; y = 40 + Math.floor(n / 8) * 160; if (!L.some(r => x < r[0] + r[2] + 15 && x + 145 > r[0] && y < r[1] + r[3] + 15 && y + 145 > r[1])) break; }
  const names = new Set(Object.values(S.boards).map(b => b.name)); let k = 1; while (names.has('Untitled ' + k)) k++;
  const i = make('board', x, y, { board: 'home' }); S.boards[i.ref].name = 'Untitled ' + k; commit(); openTab(i.ref);
}
function drawTabs() {
  useTab(); const strip = $('#tabl'), left = strip?.scrollLeft || 0;
  const list = h('div', { id: 'tabl' }, S.tabs.map(t => {
    const name = S.boards[t.b].name, on = t.id === tab;
    const e = h('div', { class: 'tab' + (on ? ' on' : ''), 'data-tab': t.id }, h('button', { class: 'tn', title: name + (t.b === 'home' ? '' : '. Double-click to rename'), 'aria-current': on ? 'page' : null, onclick: v => { if (v.detail >= 2 && t.b !== 'home') renameBoard(t.b); else goTab(t.id); } }, name), h('button', { class: 'tx_', 'aria-label': 'Close ' + name, title: 'Close tab', onclick: () => closeTab(t.id) }, '×'));
    e.onauxclick = v => { if (v.button === 1) { v.preventDefault(); closeTab(t.id); } };
    e.oncontextmenu = v => { v.preventDefault(); menu(v.clientX, v.clientY, [t.b !== 'home' && ['Rename', () => renameBoard(t.b)], ['Close tab', () => closeTab(t.id)], S.tabs.length > 1 && ['Close other tabs', () => { S.tabs = [t]; if (on) { save(); drawTabs(); } else goTab(t.id); }]]); };
    e.onpointerdown = v => { if (v.button || v.pointerType === 'touch' || v.target.closest('.tx_')) return; const x0 = v.clientX; let moved = false; track(m => { if (!moved && Math.abs(m.clientX - x0) < 6) return; moved = true; const over = document.elementFromPoint(m.clientX, 20)?.closest?.('.tab'), a = S.tabs.findIndex(q => q.id === t.id), b = S.tabs.findIndex(q => q.id === over?.dataset.tab); if (b < 0 || a === b) return; const r = over.getBoundingClientRect(); if (b > a ? m.clientX < r.left + r.width / 2 : m.clientX > r.left + r.width / 2) return; S.tabs.splice(b, 0, S.tabs.splice(a, 1)[0]); drawTabs(); }, () => { if (moved) save(); }); };
    return e;
  }));
  $('#tabs').replaceChildren(list, h('button', { 'aria-label': 'New tab', title: 'New board in a new tab (Alt+T)', onclick: newTab }, '+'), h('button', { class: 'dd', 'aria-label': 'Open a board in a tab', title: 'Open a board in a tab', onclick: () => boardPick('Open in a tab', openTab) }, '▾'));
  list.scrollLeft = left; const a = list.querySelector('.on'); if (a) { if (a.offsetLeft - list.offsetLeft < left) list.scrollLeft = a.offsetLeft - list.offsetLeft; else if (a.offsetLeft - list.offsetLeft + a.offsetWidth > left + list.clientWidth) list.scrollLeft = a.offsetLeft - list.offsetLeft + a.offsetWidth - list.clientWidth; }
}

/* ---------- chrome ---------- */
const btn = (icon, label, fn, cls = '') => h('button', { title: label, 'aria-label': label, class: cls, onclick: fn }, ic(icon));
function chrome() {
  drawTabs();
  const c = h('div', { id: 'crumb' }), p = path(cur), shown = p.length > 4 ? [p[0], ...p.slice(-2)] : p;
  shown.forEach((b, n) => { if (n) c.append(h('i', {}, '/')); c.append(h('button', { title: b === cur && b !== 'home' ? 'Rename' : S.boards[b].name, onclick: () => b === cur ? b !== 'home' && renameBoard(b) : open(b) }, S.boards[b].name)); });
  const un = all().filter(i => i.board === cur && i.unsorted && !i.deleted).length;
  $('#top').replaceChildren(h('button', { id: 'logo', 'aria-label': 'Home board', onclick: () => open('home') }, h('img', { src: 'icon.svg?2', alt: '', width: '30', height: '30', style: { display: 'block' } })), c,
    btn('undo', 'Undo', () => step(undo, redo), 'opt'), btn('redo', 'Redo', () => step(redo, undo), 'opt'), btn('search', 'Search', searchBox), h('button', { class: 'opt', onclick: () => { S.tray = !S.tray; save(); render(); } }, 'Unsorted ' + un), h('button', { class: 'opt', onclick: present }, 'Present'), h('button', { class: 'pri', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 6, exportMenu()); } }, 'Export'), btn('more', 'Menu', e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.right - 220, r.bottom + 6, mainMenu()); }));
}
function renameBoard(b) { const n = prompt('Board name', S.boards[b].name); if (n?.trim()) { S.boards[b].name = n.trim(); document.title = n + ' · ' + APP; commit(); } }
const DOCK = [['note', NOTE], ['todo', 'To-do'], ['board', 'Board'], ['column', 'Column'], ['line', 'Line'], ['image', 'Image'], ['draw', 'Draw'], ['comment', 'Comment'], ['table', 'Table'], ['link', 'Link'], ['doc', 'Document'], ['upload', 'Upload'], ['video', 'Video'], ['audio', 'Audio'], ['map', 'Map'], ['swatch', 'Colour']];
function buildDock() {
  $('#dock').replaceChildren(...DOCK.map(([k, t]) => { const b = h('button', { 'data-add': k }, ic(k), t); b.onpointerdown = e => dockDown(e, k, t); b.onclick = e => { if (e.detail === 0) addTool(k); }; return b; }), h('hr'), h('button', { onclick: templatesBox }, ic('tpl'), 'Templates'), h('button', { id: 'bin', onclick: trashBox }, ic('trash'), 'Trash'));
  $('#zoom').append(h('button', { 'aria-label': 'Zoom out', onclick: () => zoomAt(V().z / 1.2) }, '−'), h('button', { id: 'zv', title: 'Fit board', onclick: () => fit(null, true) }, '100%'), h('button', { 'aria-label': 'Zoom in', onclick: () => zoomAt(V().z * 1.2) }, '+'));
}
function dockDown(e, k, t) {
  if (e.button) return; const sx = e.clientX, sy = e.clientY; let g; e.currentTarget.releasePointerCapture?.(e.pointerId);
  document.body.classList.add('acting');
  const mv = v => { if (v.pointerType === 'mouse' && !v.buttons) return up(v); if (!g && Math.hypot(v.clientX - sx, v.clientY - sy) > 8) { if (k === 'draw') return; g = h('div', { id: 'ghost' }, t); document.body.append(g); } if (g) { g.style.left = v.clientX + 10 + 'px'; g.style.top = v.clientY + 10 + 'px'; colMark(v, new Set(), k); } };
  const up = v => { off(); const c = dropCol; colMark(); if (g) { g.remove(); const el = document.elementFromPoint(v.clientX, v.clientY); if (el && vp.contains(el)) addTool(k, toW(v.clientX, v.clientY), c); } else if (v.type === 'pointerup') addTool(k); };
  const off = () => { document.body.classList.remove('acting'); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', off); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', off);
}
function centre(w = 260) { const r = vp.getBoundingClientRect(), p = toW(r.left + r.width / 2, r.top + r.height * .36); let x = p.x - w / 2, y = p.y; while (onBoard(cur).some(i => !i.col && Math.abs(i.x - x) < 12 && Math.abs(i.y - y) < 12)) { x += 26; y += 26; } return { x, y }; }
function addTool(k, at, col) {
  closeMenu(); if (k === 'draw') return startDraw(); if (k === 'image' || k === 'upload') return pickFiles(k === 'image' ? 'image/*' : '', at, col);
  const p = at || centre(W[k]);
  if (k === 'line') { const l = make('line', 0, 0, { a: { x: p.x, y: p.y + 60 }, b: { x: p.x + 180, y: p.y } }); sel = new Set([l.id]); return commit(); }
  const i = make(k, p.x, p.y); if (col && !['column'].includes(k)) intoCol(i, col); if (k === 'comment' && at) { const t = pinTarget(at, i.id); if (t) i.pinTo = t; }
  sel = new Set([i.id]); commit(); if (i.pinTo) return openPin(i);
  const e = els.get(i.id); if (k === 'doc') return openDoc(i); const f = e.querySelector(k === 'todo' ? '[data-task]' : k === 'table' ? '[data-cell]' : '[data-ed]'), inp = e.querySelector('input[type=text]'); setTimeout(() => inp ? inp.focus({ preventScroll: true }) : f && activate(f), 20);
}
function intoCol(i, c) { const k = kidsOf(c.id).filter(x => x.id !== i.id); i.col = c.id; k.splice(c.n, 0, i); k.forEach((x, n) => x.ord = n); }
let dropCol = null;
function colMark(e, moving, type) {
  dropCol = null; document.querySelectorAll('.mark').forEach(m => m.remove()); document.querySelectorAll('.dropping').forEach(m => m.classList.remove('dropping')); if (!e || ['column', 'line', 'draw'].includes(type)) return;
  const c = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest?.('.colc')).find(x => x && !moving.has(x.dataset.id)); if (!c || by(c.dataset.id).fold) return;
  const b = c.querySelector('.colb'), ks = [...b.children].filter(k => k.classList.contains('card') && !moving.has(k.dataset.id)); let n = ks.findIndex(k => { const r = k.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }); if (n < 0) n = ks.length;
  b.insertBefore(h('div', { class: 'mark' }), ks[n] || null); c.classList.add('dropping'); dropCol = { id: c.dataset.id, n };
}
const pinTarget = (p, not) => onBoard(cur).filter(i => !['line', 'comment', 'column'].includes(i.type) && i.id !== not && !i.pinTo).map(i => [i, rect(i.id)]).filter(([, r]) => r && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h).sort((a, b) => (b[0].z || 0) - (a[0].z || 0))[0]?.[0].id;

/* ---------- pointer interaction ---------- */
let act = null, space = false, lastTap = {}; const touches = new Map();
function track(mv, up) { act = { mv, up }; document.body.classList.add('acting'); }   // 'acting' stops embeds from swallowing the release
addEventListener('pointermove', e => { if (touches.has(e.pointerId)) { touches.set(e.pointerId, e); if (touches.size === 2) return pinch(); } if (act && e.pointerType === 'mouse' && !e.buttons) return end(e); act?.mv(e); });
const end = e => { touches.delete(e.pointerId); if (touches.size < 2) pinch.o = null; const a = act; act = null; document.body.classList.remove('acting'); a?.up?.(e); };
addEventListener('pointerup', end); addEventListener('pointercancel', end);
function pinch() { const [a, b] = [...touches.values()], c = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }; if (pinch.o) { const v = V(); v.x += c.x - pinch.o.x; v.y += c.y - pinch.o.y; zoomAt(v.z * c.d / pinch.o.d, c.x, c.y); } pinch.o = c; }
function pan(e) { const v = V(), o = { x: e.clientX - v.x, y: e.clientY - v.y }; vp.style.cursor = 'grabbing'; track(m => { v.x = m.clientX - o.x; v.y = m.clientY - o.y; applyView(); }, () => { vp.style.cursor = ''; save(); }); }
vp.addEventListener('wheel', e => { if (document.activeElement?.closest?.('iframe')) return; e.preventDefault(); const v = V(); if (e.ctrlKey || e.metaKey) zoomAt(v.z * Math.exp(-e.deltaY * .01), e.clientX, e.clientY); else { v.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX; v.y -= e.shiftKey && !e.deltaX ? 0 : e.deltaY; applyView(); save(); } }, { passive: false });
vp.addEventListener('pointerdown', e => {
  closeMenu(); const t = e.target; if (e.pointerType === 'touch') { touches.set(e.pointerId, e); if (touches.size === 2) { act = null; return; } }
  if (t.closest('[contenteditable]')) return;
  if (!t.closest('.nodrag,video,audio,iframe')) { document.activeElement?.blur?.(); if (e.pointerType !== 'touch') e.preventDefault(); }
  if (e.button === 1 || space && e.button === 0) return pan(e); if (e.button) return;
  const card = t.closest('.card'), id = card?.dataset.id;
  if (document.body.classList.contains('present')) { if (t.closest('.nodrag,video,audio')) return; const o = { x: e.clientX, y: e.clientY }; pan(e); const up = act.up; act.up = v => { up(); if (Math.hypot(v.clientX - o.x, v.clientY - o.y) > 5) return; const i = by(id); if (i?.type === 'board') { open(i.ref); return fit(); } fit(id ? [id] : null, true); }; return; }
  if (mode === 'draw') return penDown(e);
  const g = t.closest('[data-line]');
  if (g) { const l = by(g.dataset.line); if (t.dataset.h) return dragHandle(e, l, t.dataset.h); pick(l.id, e.shiftKey); return dragCards(e, l.id); }
  if (t.classList.contains('lk')) return newLine(e, id); if (t.classList.contains('rz')) return resize(e, id);
  if (id) { if (t.closest('.nodrag,audio') || t.closest('video')) { if (!sel.has(id)) pick(id, e.shiftKey, true); return; } return dragCards(e, id, card); }
  if (e.pointerType === 'touch') { const o = { x: e.clientX, y: e.clientY }; pan(e); const up = act.up; act.up = v => { up(); if (Math.hypot(v.clientX - o.x, v.clientY - o.y) < 6) emptyTap(v); }; return; }
  marquee(e);
});
function pick(id, add, soft) { if (add) sel.has(id) ? sel.delete(id) : sel.add(id); else if (!sel.has(id)) sel = new Set([id]); if (soft) { els.forEach((e, k) => e.classList.toggle('sel', sel.has(k))); drawLines(); inspect(); } else render(); }
function emptyTap(e) { sel.clear(); render(); const n = Date.now(); if (lastTap.id === '' && n - lastTap.t < 380) { lastTap = {}; const p = toW(e.clientX, e.clientY); addTool('note', { x: p.x - 20, y: p.y - 20 }); } else lastTap = { id: '', t: n }; }
function marquee(e) {
  const o = { x: e.clientX, y: e.clientY }, base = e.shiftKey ? new Set(sel) : new Set(); let m;
  track(v => { if (!m && Math.hypot(v.clientX - o.x, v.clientY - o.y) < 5) return; m ||= document.body.appendChild(h('div', { id: 'marq' })); const x = Math.min(o.x, v.clientX), y = Math.min(o.y, v.clientY), w = Math.abs(v.clientX - o.x), hh = Math.abs(v.clientY - o.y); Object.assign(m.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
    const a = toW(x, y), b = toW(x + w, y + hh); sel = new Set(base); for (const i of onBoard(cur)) { if (i.col) continue; let r = i.type === 'line' ? null : rect(i.id); if (i.type === 'line') { const g = geo(i); if (g) r = { ...g.m, w: 1, h: 1 }; } if (r && r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y) sel.add(i.id); } els.forEach((c, k) => c.classList.toggle('sel', sel.has(k)));
  }, v => { if (m) { m.remove(); render(); } else emptyTap(v); });
}
function dragCards(e, id, card) {
  const was = sel.has(id), o = { x: e.clientX, y: e.clientY }, target = e.target; let on = false, start, moving, dup = e.altKey, hold;
  if (!was && !e.shiftKey) pick(id, false, true);
  if (e.pointerType === 'touch') hold = setTimeout(() => { if (!on) { act = null; context(id, o.x, o.y); } }, 550);
  track(v => {
    const z = V().z, dx = (v.clientX - o.x) / z, dy = (v.clientY - o.y) / z;
    if (!on) {
      if (Math.hypot(v.clientX - o.x, v.clientY - o.y) < 5) return; clearTimeout(hold); if (!sel.has(id)) sel.add(id);
      if (by(id).locked) return; on = true; if (dup) { const src = [...sel]; sel = new Set(unpack(pack(src), cur, 0, 0)); render(); if (src.length === 1 && by(src[0]).type === 'note') dup = src[0]; }
      for (const k of sel) { const i = by(k); if (i.col && !sel.has(i.col)) { const r = rect(k); delete i.col; i.x = r.x; i.y = r.y; i.z = maxZ() + 1; } } render();
      moving = [...sel].map(by).filter(i => i && !i.locked && !i.col); start = moving.map(i => i.type === 'line' ? { a: { ...i.a }, b: { ...i.b } } : { x: i.x, y: i.y });
      moving.forEach(i => { if (i.type !== 'line') { i.z = maxZ() + (i.type === 'column' ? 0 : 1); els.get(i.id)?.classList.add('dragging'); if (i.pinTo) { const r = rect(i.id); delete i.pinTo; const n = start[moving.indexOf(i)]; n.x = r.x; n.y = r.y; render(); } } });
    }
    moving.forEach((i, n) => { const s = start[n]; if (i.type === 'line') { for (const k of ['a', 'b']) if (!i[k].id) i[k] = { x: s[k].x + dx, y: s[k].y + dy }; } else { i.x = Math.round(s.x + dx); i.y = Math.round(s.y + dy); pos(i); } });
    const ms = new Set(moving.map(i => i.id)); colMark(v, ms, moving.some(i => ['column', 'line'].includes(i.type)) ? 'column' : ''); drawLines();
    const u = under(v, ms); if (u.board) els.get(u.board.id).classList.add('dropping'); tray.classList.toggle('dropping', !!u.tray); $('#bin').style.background = u.bin ? 'var(--hot)' : '';
  }, v => {
    clearTimeout(hold);
    if (on) {
      const ms = new Set(moving.map(i => i.id)), u = under(v, ms), c = dropCol; colMark(); tray.classList.remove('dropping'); $('#bin').style.background = ''; els.forEach(x => x.classList.remove('dragging'));
      if (u.bin) return remove([...ms]);
      if (u.tray) { moving.forEach(i => { if (i.type !== 'line') i.unsorted = true; }); sel.clear(); }
      else if (u.board) { let n = 0; moving.forEach(i => { if (i.type !== 'line' && place(i, u.board.ref)) { i.x = 40 + n % 4 * 340; i.y = 40 + Math.floor(n / 4) * 260; n++; } }); sel.clear(); if (n) toast('Moved to ' + S.boards[u.board.ref].name); }
      else if (c) moving.forEach((i, n) => intoCol(i, { id: c.id, n: c.n + n }));
      else if (moving.length === 1 && moving[0].type === 'comment') { const p = pinTarget(toW(v.clientX, v.clientY), moving[0].id); if (p) moving[0].pinTo = p; }
      if (typeof dup === 'string' && sel.size === 1) askSync(by(dup), by([...sel][0]), v); return commit();
    }
    const i = by(id), n = Date.now(), dbl = lastTap.id === id && n - lastTap.t < 400; lastTap = { id, t: dbl ? 0 : n };
    if (e.shiftKey) return pick(id, true); if (sel.size > 1) sel = new Set([id]); render();
    if (target.closest('.shield')) { const c = els.get(id); c?.classList.add('live'); c?.addEventListener('pointerleave', () => c.classList.remove('live'), { once: true }); }   // a click hands the mouse to the player until it leaves the card
    if (i.pinTo) return openPin(i); if (i.type === 'line') { if (dbl) lineText(i); return; }
    const f = target.closest('[data-ed]') || (dbl && ['note', 'todo'].includes(i.type) && els.get(id).querySelector('[data-ed]')); if (dbl && !(i.type === 'board' && !target.closest('.tile'))) { if (i.type === 'board') return e.metaKey || e.ctrlKey ? openTab(i.ref) : open(i.ref); if (i.type === 'image') return openImage(i); if (i.type === 'doc') return openDoc(i); }
    if (f && !i.locked && (was || dbl || f.dataset.task || f.dataset.cell)) { const live = f.isConnected ? f : els.get(id).querySelector('[data-ed]'); if (live) activate(live, v.clientX, v.clientY); }
  });
}
function under(v, ms) { const l = document.elementsFromPoint(v.clientX, v.clientY); const b = l.map(x => x.closest?.('.boardc')).find(x => x && !ms.has(x.dataset.id)); return { bin: l.some(x => x.id === 'bin'), tray: !tray.hidden && l.includes(tray), board: b && by(b.dataset.id) }; }
function askSync(a, b, v) { menu(v.clientX, v.clientY, [['Keep copies in sync', () => { a.sync = b.sync = a.sync || uid(); b.html = a.html; commit(); }], ['Separate copy', () => { delete b.sync; commit(); }]]); }
function resize(e, id) { const i = by(id), x0 = e.clientX, y0 = e.clientY, w0 = i.w, h0 = els.get(id).offsetHeight; const free = ['note', 'column', 'swatch', 'doc'].includes(i.type); track(v => { const z = V().z; i.w = Math.round(clamp(w0 + (v.clientX - x0) / z, i.type === 'drawing' ? 20 : 110, 2400)); if (free) i.h = Math.round(clamp(h0 + (v.clientY - y0) / z, 40, 3000)); pos(i); drawLines(); }, commit); }
function newLine(e, id) { const p = toW(e.clientX, e.clientY), l = make('line', 0, 0, { a: { id }, b: p }); let far = false; track(v => { l.b = toW(v.clientX, v.clientY); far = Math.hypot(l.b.x - p.x, l.b.y - p.y) > 15; drawLines(); }, () => { if (!far) delete S.items[l.id]; else { const t = pinTarget(l.b, id) || colAt(l.b, id); if (t) l.b = { id: t }; sel = new Set([l.id]); } commit(); }); }
const colAt = (p, not) => onBoard(cur).find(i => { if (i.type !== 'column' || i.id === not) return; const r = rect(i.id); return r && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h; })?.id;
function dragHandle(e, l, k) { const g = geo(l); track(v => { const p = toW(v.clientX, v.clientY); if (k === 'm') { l.bx = p.x - (g.a.x + g.b.x) / 2; l.by = p.y - (g.a.y + g.b.y) / 2; if (Math.hypot(l.bx, l.by) < 8) l.bx = l.by = 0; } else { const o = g[k === 'a' ? 'b' : 'a']; if (v.shiftKey) Math.abs(p.x - o.x) > Math.abs(p.y - o.y) ? p.y = o.y : p.x = o.x; l[k] = p; } drawLines(); }, () => { if (k !== 'm' && !l[k].id) { const other = l[k === 'a' ? 'b' : 'a'].id, t = pinTarget(l[k], other) || colAt(l[k], other); if (t) l[k] = { id: t }; } commit(); }); }
function lineText(l) { const t = prompt('Label on this line', l.text || ''); if (t != null) { l.text = t; commit(); } }

/* ---------- drawing ---------- */
let pen = { c: INKS[2], s: 4, er: false }, strokes = [], inkG;
function startDraw() { sel.clear(); mode = 'draw'; strokes = []; inkG = svg('svg', { style: 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;z-index:6000;pointer-events:none' }); world.append(inkG); vp.style.cursor = 'crosshair'; inspect(); }
function endDraw() {
  mode = ''; inkG?.remove(); vp.style.cursor = ''; const s = strokes; strokes = []; if (!s.length) return inspect();
  const xs = s.flatMap(k => k.p.map(p => p[0])), ys = s.flatMap(k => k.p.map(p => p[1])), m = 14, x = Math.min(...xs) - m, y = Math.min(...ys) - m, vw = Math.max(...xs) - x + m, vh = Math.max(...ys) - y + m;
  s.forEach(k => k.p = k.p.map(p => [+(p[0] - x).toFixed(1), +(p[1] - y).toFixed(1)])); const i = make('drawing', x, y, { w: vw, vw, vh, strokes: s }); sel = new Set([i.id]); commit();
}
function penDown(e) {
  const at = v => { const p = toW(v.clientX, v.clientY); return [p.x, p.y]; };
  if (pen.er) { const rub = v => { const [x, y] = at(v); strokes = strokes.filter(s => { const hit = s.p.some(p => Math.hypot(p[0] - x, p[1] - y) < 12 / V().z + s.s); if (hit) s.el.remove(); return !hit; }); }; rub(e); return track(rub, () => { }); }
  const s = { p: [at(e)], c: pen.c, s: pen.s }, el = svg('path', { d: strokeD(s.p), fill: 'none', stroke: s.c, 'stroke-width': s.s, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); Object.defineProperty(s, 'el', { value: el }); inkG.append(el); strokes.push(s);
  track(v => { for (const c of v.getCoalescedEvents?.().length ? v.getCoalescedEvents() : [v]) { const p = at(c), q = s.p.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) * V().z > 2) s.p.push(p); } el.setAttribute('d', strokeD(s.p)); }, () => { });
}

/* ---------- selection bar ---------- */
const l_free = l => !l.bx && !l.by;
const keep = e => e.preventDefault();
function inspect() {
  const a = document.activeElement, out = [], B = (t, fn, title) => out.push(h('button', { onpointerdown: keep, onclick: fn, title: title || t }, t));
  const dots = (list, now, fn) => list.forEach(c => out.push(h('button', { class: 'dotc', title: c || 'Default', 'aria-label': 'Colour ' + (c || 'default'), style: { background: c || 'var(--card)', outline: now === c ? '2px solid var(--brand)' : '' }, onpointerdown: keep, onclick: () => fn(c) })));
  if (mode === 'draw') { dots(INKS, pen.c, c => { pen.c = c; pen.er = false; inspect(); }); [2, 4, 8, 16].forEach((s, n) => B(pen.s === s ? `[${n + 1}]` : String(n + 1), () => { pen.s = s; inspect(); }, 'Pen size ' + (n + 1))); B(pen.er ? 'Pen' : 'Eraser', () => { pen.er = !pen.er; inspect(); }); B('Undo stroke', () => strokes.pop()?.el.remove()); B('Done', endDraw); out.at(-1).className = 'pri'; }
  else if (a?.isContentEditable && a._ed?.rich && !a.closest('dialog')) out.push(...fmtBar());
  else if (sel.size && !document.body.classList.contains('present')) {
    const L = [...sel].map(by).filter(Boolean), i = L[0], one = L.length === 1; if (!i) { insp.hidden = true; return; } const each = f => { L.forEach(f); commit(); };
    if (L.every(x => x.type === 'line')) { dots(INKS, i.color, c => each(l => l.color = c)); [1.5, 2.5, 5].forEach((w, n) => B(['Thin', 'Medium', 'Thick'][n], () => each(l => l.wt = w))); B(i.dash ? 'Solid' : 'Dashed', () => each(l => l.dash = !i.dash)); B('Start arrow', () => each(l => l.start = !i.start)); B('End arrow', () => each(l => l.end = i.end === false)); if (l_free(i)) B(i.direct ? 'Go around cards' : 'Straight', () => each(l => { l.direct = !i.direct; l.bx = l.by = 0; })); else B('Reset curve', () => each(l => { l.bx = l.by = 0; })); if (one) B('Label', () => lineText(i)); }
    else {
      if (one && i.type === 'board') dots(['', ...INKS.slice(1)], S.boards[i.ref]?.color || '', c => { S.boards[i.ref].color = c; commit(); }); else if (L.some(x => ['note', 'todo', 'doc', 'column', 'table', 'link', 'file'].includes(x.type))) dots(TONES, i.tone || '', c => each(x => x.tone = c));
      if (one) { if (i.type === 'board') { B('Open', () => open(i.ref)); B('Open in new tab', () => openTab(i.ref)); } if (i.type === 'image') { B('Edit image', () => openImage(i)); } if (i.type === 'doc') { B('Open', () => openDoc(i)); B(i.preview === false ? 'Show preview' : 'Hide preview', () => { i.preview = i.preview === false; commit(); }); }
        if ((i.type === 'video' || i.type === 'audio') && i.file) { B(i.loop ? 'Loop: on' : 'Loop: off', () => { i.loop = !i.loop; commit(); }); if (i.type === 'video') B(i.auto ? 'Autoplay: on' : 'Autoplay: off', () => { i.auto = !i.auto; commit(); }); }
        if (i.type === 'link' && i.url) { if (embedFor(i.url) || i.img) B(i.embed === false ? 'Show preview' : 'Hide preview', () => { i.embed = i.embed === false; commit(); }); B('Change link', () => { const u = safeURL(prompt('Link', i.url) || ''); if (u) { i.url = u; i.title = linkName(u); delete i.img; delete i.pv; fitCard(i); commit(); preview(i); } }); } if (i.type === 'map' && i.q) B('Change place', () => { i.q = ''; commit(); });
        if (i.type === 'table') { B('+ Row', () => { i.cells.push(Array(i.cells[0].length).fill('')); commit(); }); B('+ Column', () => { i.cells.forEach(r => r.push('')); commit(); }); B('− Row', () => { if (i.cells.length > 1) i.cells.pop(); commit(); }); B('− Column', () => { if (i.cells[0].length > 1) i.cells.forEach(r => r.pop()); commit(); }); B('Header row', () => { i.head = !i.head; commit(); }); } }
      B('Labels', e => labelMenu(e, L)); if (L.length > 1) B('Align', e => menu(e.clientX, e.clientY + 14, [['Align left', () => align('x')], ['Align top', () => align('y')], ['Tidy into grid', tidy], ['Group in a column', toColumn]]));
    }
    B('Duplicate', duplicate); B('⋯', e => context(i.id, e.clientX, e.clientY + 14), 'More'); B('Delete', () => remove([...sel]));
  }
  insp.replaceChildren(...out); insp.hidden = !out.length;
}
function duplicate() { const ids = [...sel]; if (!ids.length) return; const fr = ids.length === 1 && by(ids[0]).type === 'note' && by(ids[0]), r = insp.getBoundingClientRect(); sel = new Set(unpack(pack(ids), cur, 30, 30)); commit(); if (fr && sel.size === 1) askSync(fr, by([...sel][0]), { clientX: r.left + r.width / 2, clientY: r.bottom + 6 }); }
const chosen = () => [...sel].map(by).filter(i => i && i.type !== 'line' && !i.col && !i.locked);
function align(k) { const L = chosen(), m = Math.min(...L.map(i => i[k])); L.forEach(i => i[k] = m); commit(); }
function tidy() { const L = chosen().sort((a, b) => a.y - b.y || a.x - b.x), n = Math.ceil(Math.sqrt(L.length)), x0 = Math.min(...L.map(i => i.x)), y0 = Math.min(...L.map(i => i.y)), w = Math.max(...L.map(i => i.w)) + 20, hs = Array(n).fill(y0); L.forEach((i, k) => { const c = k % n; i.x = x0 + c * w; i.y = hs[c]; hs[c] += els.get(i.id).offsetHeight + 20; }); commit(); }
function toColumn() { const L = chosen().filter(i => i.type !== 'column').sort((a, b) => a.y - b.y); if (!L.length) return; const c = make('column', L[0].x, L[0].y); L.forEach((i, n) => { i.col = c.id; i.ord = n; }); sel = new Set([c.id]); commit(); }
function labelMenu(e, L) {
  const has = l => L.every(i => i.labels?.includes(l)), tog = l => { const on = has(l); L.forEach(i => { i.labels = (i.labels || []).filter(x => x !== l); if (!on) i.labels.push(l); }); commit(); };
  menu(e.clientX, e.clientY + 14, [...Object.entries(S.labels).map(([k, l]) => [(has(k) ? '✓ ' : '') + l.name, () => tog(k)]), '-', ['New label…', () => { const n = prompt('Label name'); if (n?.trim()) { const k = uid(); S.labels[k] = { name: n.trim(), color: TONES[2 + Object.keys(S.labels).length % 7] }; tog(k); } }], ['Edit labels…', labelsBox]]);
}
function labelsBox() { const d = dlg('Labels'), box = h('div', { class: 'rows' }); d.append(box); const draw = () => box.replaceChildren(...Object.entries(S.labels).map(([k, l]) => h('div', {}, h('input', { value: l.name, 'aria-label': 'Label name', onchange: e => { l.name = e.target.value; commit(); } }), h('span', {}, h('input', { type: 'color', value: l.color, 'aria-label': 'Label colour', onchange: e => { l.color = e.target.value; commit(); } }), h('button', { onclick: () => { delete S.labels[k]; commit(); draw(); } }, 'Delete')))), Object.keys(S.labels).length ? '' : 'No labels yet. Select a card and choose Labels.'); draw(); }

/* ---------- menus and dialogs ---------- */
function closeMenu() { $('#menu')?.remove(); }
function menu(x, y, list) { closeMenu(); const m = h('div', { id: 'menu', role: 'menu' }, list.filter(Boolean).map(l => l === '-' ? h('hr') : h('button', { role: 'menuitem', onclick: () => { closeMenu(); l[1](); } }, l[0], l[2] && h('small', {}, l[2])))); (document.querySelector('dialog[open]') || document.body).append(m); const r = m.getBoundingClientRect(); m.style.left = clamp(x, 6, innerWidth - r.width - 6) + 'px'; m.style.top = clamp(y, 6, Math.max(6, innerHeight - r.height - 6)) + 'px'; m.querySelector('button')?.focus({ preventScroll: true }); m.onkeydown = e => { const b = [...m.querySelectorAll('button')], n = b.indexOf(document.activeElement); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); b[(n + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); } if (e.key === 'Escape') closeMenu(); e.stopPropagation(); }; }
addEventListener('pointerdown', e => { if (!e.target.closest?.('#menu')) closeMenu(); }, true);
function dlg(title, wide, onclose) { document.querySelectorAll('dialog').forEach(d => d.close()); const d = h('dialog', { class: wide ? 'wide' : '', 'aria-label': title }, h('div', { class: 'dh' }, h('h2', {}, title), h('button', { 'aria-label': 'Close', onclick: () => d.close() }, '✕'))); document.body.append(d); d.addEventListener('close', () => { onclose?.(); d.remove(); }); d.addEventListener('pointerdown', e => { if (e.target === d) d.close(); }); d.addEventListener('keydown', e => e.stopPropagation()); d.showModal(); return d; }
function context(id, x, y) {
  if (id && !sel.has(id)) { sel = new Set([id]); render(); } const i = by(id), ids = [...sel], one = ids.length === 1;
  if (!i) return menu(x, y, [['Paste', () => pasteText(), '⌘V'], ['Select all', selectAll, '⌘A'], ['New ' + NOTE, () => addTool('note', toW(x, y))], ['Fit board', () => fit(null, true)], '-', ['Save board as template', saveTpl]]);
  const Z = d => { ids.map(by).forEach((k, n) => k.z = d > 0 ? maxZ() + 1 : Math.min(...all().filter(q => q.board === cur).map(q => q.z || 0)) - 1); commit(); };
  menu(x, y, [['Copy', () => document.execCommand('copy'), '⌘C'], ['Cut', () => document.execCommand('cut'), '⌘X'], ['Duplicate', duplicate, '⌘D'], '-', ['Bring to front', () => Z(1), '⌘⇧↑'], ['Send to back', () => Z(-1), '⌘⇧↓'], [i.locked ? 'Unlock position' : 'Lock position', () => { const v = !i.locked; ids.forEach(k => by(k).locked = v); commit(); }], i.type !== 'line' && ['Move to board…', () => boardPick('Move to board', b => { ids.map(by).forEach((k, n) => { if (k.type !== 'line') { delete k.col; if (place(k, b)) { k.x = 40 + n * 30; k.y = 40 + n * 30; } } }); sel.clear(); commit(); })], i.type !== 'line' && ['Move to Unsorted', () => { ids.map(by).forEach(k => { delete k.col; k.unsorted = true; }); sel.clear(); commit(); }],
    one && i.type === 'note' && ['Convert to document', () => { const t = plain(i.html).split('\n')[0].slice(0, 60); i.type = 'doc'; i.title = t || 'Untitled document'; delete i.sync; commit(); }], one && i.sync && ['Stop syncing', () => { delete i.sync; commit(); }], one && i.type === 'board' && ['Open in new tab', () => openTab(i.ref)], one && i.type === 'board' && ['Rename', () => renameBoard(i.ref)], one && i.type === 'board' && ['Create shortcut', () => { const a = make('board', i.x + 40, i.y + 40, { ref: i.ref, alias: true }); sel = new Set([a.id]); commit(); }], one && i.type === 'board' && !i.alias && [S.boards[i.ref].template ? 'Remove from templates' : 'Convert to template', () => { const b = S.boards[i.ref]; if (b.template) { S.templates = S.templates.filter(t => t.id !== b.template); delete b.template; } else b.template = addTpl(i.ref); commit(); }],
    one && (i.file || i.url) && i.type !== 'link' && i.file && ['Download', () => dl(fileURL(i.file), i.name || i.type)], '-', ['Move to trash', () => remove(ids), 'Del']]);
}
vp.addEventListener('contextmenu', e => { if (e.target.closest('[contenteditable],a')) return; e.preventDefault(); if (e.pointerType === 'touch' || document.body.classList.contains('present')) return; context(e.target.closest('[data-id]')?.dataset.id || e.target.closest('[data-line]')?.dataset.line, e.clientX, e.clientY); });
const selectAll = () => { sel = new Set(onBoard(cur).filter(i => !i.col && !i.pinTo).map(i => i.id)); render(); };
function boardPick(title, fn) { const d = dlg(title), box = h('div', { class: 'rows' }); d.append(box); Object.values(S.boards).filter(b => b.id === 'home' || alive(boardItem(b.id))).forEach(b => box.append(h('button', { onclick: () => { d.close(); fn(b.id); } }, path(b.id).map(p => S.boards[p].name).join(' / ')))); }
function taskDialog(i, t) {
  const d = dlg('Task'), who = h('input', { value: t.who || '', placeholder: 'Name' }), due = h('input', { type: 'datetime-local', value: t.due || '' }); const n = i.tasks.indexOf(t);
  const mv = k => { i.tasks.splice(n, 1); i.tasks.splice(clamp(n + k, 0, i.tasks.length), 0, t); d.close(); commit(); };
  d.append(h('div', { class: 'rows' }, h('label', {}, 'Assigned to ', who), h('label', {}, 'Due ', due)), h('p', { style: { color: 'var(--soft)' } }, 'Reminders appear while Workflow is open in a tab.'), h('div', { class: 'bar' }, h('button', { class: 'pri', onclick: () => { t.who = who.value.trim(); if (t.due !== due.value) delete t.told; t.due = due.value; if (t.due && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission(); d.close(); commit(); } }, 'Save'), h('button', { onclick: () => mv(-1) }, 'Move up'), h('button', { onclick: () => mv(1) }, 'Move down'), h('button', { onclick: () => { i.tasks.splice(n, 1); if (!i.tasks.length) i.tasks.push({ id: uid(), t: '' }); d.close(); commit(); } }, 'Delete task')));
}
function remind() { let ch = false; for (const i of all()) if (i.type === 'todo' && alive(i)) for (const t of i.tasks) if (t.due && !t.ok && !t.told && new Date(t.due) <= new Date()) { t.told = true; ch = true; toast('Due now: ' + (t.t || 'Task')); if ('Notification' in window && Notification.permission === 'granted') try { new Notification('Due now', { body: t.t, icon: 'icon.svg' }); } catch { } } if (ch) { snap = core(); save(); render(); } }
function openPin(i) { const d = dlg('Comment', false, () => { if (S.items[i.id] && !i.msgs.length) delete S.items[i.id]; commit(); }), box = h('div'); d.append(box); const draw = () => { save(); box.replaceChildren(commentThread(i, draw)); }; draw(); d.append(h('div', { class: 'bar', style: { marginTop: '12px' } }, h('button', { onclick: () => { const r = rect(i.id); delete i.pinTo; i.x = r.x + 30; i.y = r.y; if (!i.msgs.length) i.msgs.push({ who: S.me || 'Me', at: Date.now(), t: '…' }); d.close(); } }, 'Detach from card'), h('button', { onclick: () => { d.close(); remove([i.id]); } }, 'Delete thread'))); box.querySelector('input')?.focus(); }
function openDoc(i) {
  const d = dlg('Document', true, () => { i.title = t.innerText.trim() || 'Untitled document'; i.html = clean(b.innerHTML); commit(); });
  const t = h('div', { class: 'doct', contenteditable: 'true', 'data-ph': 'Title' }, i.title || ''), b = h('div', { class: 'docbody rich', contenteditable: 'true', 'data-ph': 'Start writing…' }); b.innerHTML = clean(i.html);
  b.oninput = () => { if (!b.textContent && !b.querySelector('li')) b.innerHTML = ''; i.html = clean(b.innerHTML); save(); }; b.onkeydown = v => { if (v.key !== 'Escape') keyEdit(v, b, { rich: true }); }; b.onpaste = v => { v.preventDefault(); const x = v.clipboardData.getData('text/html'); document.execCommand(x ? 'insertHTML' : 'insertText', false, x ? clean(x) : v.clipboardData.getData('text/plain')); };
  const nm = () => (t.innerText.trim() || 'Document').replace(/[\\/:*?"<>|]/g, '-'), H = () => clean(b.innerHTML);
  d.append(h('div', { class: 'docbar' }, fmtBar(), h('button', { class: 'pri', onclick: e => menu(e.clientX, e.clientY + 12, [['PDF', () => printHTML(`<h1>${esc(nm())}</h1>${H()}`, '@page{margin:22mm}body{font:12pt/1.6 system-ui}')], ['Word', () => dlText(word(nm(), H()), nm() + '.doc', 'application/msword')], ['Markdown', () => dlText('# ' + nm() + '\n\n' + md(H()), nm() + '.md')], ['Plain text', () => dlText(plain(H()), nm() + '.txt')]]) }, 'Export')), t, b); (i.html ? b : t).focus();
}

/* ---------- image editor ---------- */
async function openImage(i) {
  const src = i.file ? fileURL(i.file) : safeURL(i.url), d = dlg('Edit image', true), cv = h('canvas', { class: 'edcv' }), c = cv.getContext('2d', { willReadFrequently: true }); const im = new Image(); if (!i.file) im.crossOrigin = 'anonymous'; im.src = src;
  try { await im.decode(); } catch { d.append(h('p', {}, 'This image can’t be edited because its website doesn’t allow it. Save it to your computer and upload it.')); return; }
  const k = Math.min(1, 3000 / Math.max(im.naturalWidth, im.naturalHeight)); cv.width = im.naturalWidth * k; cv.height = im.naturalHeight * k; c.drawImage(im, 0, 0, cv.width, cv.height);
  let hist = [], tool = '', col = INKS[2], box, base; const grab = () => c.getImageData(0, 0, cv.width, cv.height), keepH = () => { hist.push([cv.width, cv.height, grab()]); if (hist.length > 12) hist.shift(); };
  const bar = h('div', { class: 'bar' }), hint = h('p', { style: { color: 'var(--soft)', margin: '6px 0' } });
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.onpointerdown = e => { if (!tool) return; cv.setPointerCapture(e.pointerId); const p = at(e); keepH(); if (tool === 'crop') { base = grab(); box = [...p, ...p]; } else { c.strokeStyle = col; c.lineWidth = Math.max(3, cv.width / 160); c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(...p); } cv.onpointermove = v => { const q = at(v); if (tool === 'crop') { box[2] = clamp(q[0], 0, cv.width); box[3] = clamp(q[1], 0, cv.height); c.putImageData(base, 0, 0); c.fillStyle = '#0007'; const [x, y, w, hh] = R(); c.fillRect(0, 0, cv.width, y); c.fillRect(0, y + hh, cv.width, cv.height); c.fillRect(0, y, x, hh); c.fillRect(x + w, y, cv.width, hh); } else { c.lineTo(...q); c.stroke(); } }; cv.onpointerup = () => { cv.onpointermove = cv.onpointerup = null; if (tool === 'crop') { const [x, y, w, hh] = R(); c.putImageData(base, 0, 0); if (w > 8 && hh > 8) { const g = c.getImageData(x, y, w, hh); cv.width = w; cv.height = hh; c.putImageData(g, 0, 0); } else hist.pop(); } }; };
  const R = () => [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1])].map(Math.round);
  const setTool = t => { tool = t; hint.textContent = t === 'crop' ? 'Drag over the part you want to keep.' : t === 'draw' ? 'Draw on the image.' : ''; };
  const tol = h('input', { type: 'range', min: '8', max: '110', value: '38', 'aria-label': 'Background tolerance' });
  bar.append(h('button', { onclick: () => setTool('crop') }, 'Crop'), h('button', { onclick: () => { keepH(); const t = h('canvas'); t.width = cv.height; t.height = cv.width; const x = t.getContext('2d'); x.translate(t.width, 0); x.rotate(Math.PI / 2); x.drawImage(cv, 0, 0); cv.width = t.width; cv.height = t.height; c.drawImage(t, 0, 0); } }, 'Rotate'), h('button', { onclick: () => setTool('draw') }, 'Draw'), h('input', { type: 'color', value: col, 'aria-label': 'Pen colour', oninput: e => { col = e.target.value; setTool('draw'); } }), h('button', { onclick: () => { keepH(); const g = grab(); cutout(g, +tol.value); c.putImageData(g, 0, 0); hint.textContent = 'Works best on plain backgrounds. Undo, move the slider and try again if needed.'; } }, 'Remove background'), tol, h('button', { onclick: () => { const s = hist.pop(); if (s) { cv.width = s[0]; cv.height = s[1]; c.putImageData(s[2], 0, 0); } } }, 'Undo'));
  d.append(bar, hint, cv, h('div', { class: 'bar' }, h('button', { class: 'pri', onclick: () => cv.toBlob(async b => { const f = await putFile(b); if (i.file && !i.orig) i.orig = i.file; i.file = f; i.mime = 'image/png'; i.r = cv.width / cv.height; d.close(); commit(); }, 'image/png') }, 'Save'), h('button', { onclick: () => cv.toBlob(b => dl(URL.createObjectURL(b), 'image.png')) }, 'Download'), i.orig && h('button', { onclick: async () => { i.file = i.orig; delete i.orig; const m = new Image(); m.src = fileURL(i.file); await m.decode(); i.r = m.naturalWidth / m.naturalHeight; d.close(); commit(); } }, 'Restore original')));
}
function cutout(g, tol) {      // flood from the edges through pixels close to the edge colour
  const { width: w, height: hh, data: a } = g, seen = new Uint8Array(w * hh), q = new Int32Array(w * hh); let s = 0, e = 0, sum = [0, 0, 0], n = 0;
  const edgeP = []; for (let x = 0; x < w; x++) edgeP.push(x, (hh - 1) * w + x); for (let y = 0; y < hh; y++) edgeP.push(y * w, y * w + w - 1);
  const px = p => [a[p * 4], a[p * 4 + 1], a[p * 4 + 2]], bins = new Map(); edgeP.forEach(p => { const c = px(p), k = c.map(v => v >> 4).join(); const b = bins.get(k) || [0, 0, 0, 0]; b[0] += c[0]; b[1] += c[1]; b[2] += c[2]; b[3]++; bins.set(k, b); });
  const refs = [...bins.values()].sort((x, y) => y[3] - x[3]).slice(0, 6).filter(b => b[3] > edgeP.length * .04).map(b => [b[0] / b[3], b[1] / b[3], b[2] / b[3]]);
  const near = p => { if (a[p * 4 + 3] < 10) return true; const r = a[p * 4], gg = a[p * 4 + 1], b = a[p * 4 + 2]; return refs.some(c => Math.hypot(r - c[0], gg - c[1], b - c[2]) < tol); }, add = p => { if (!seen[p] && near(p)) { seen[p] = 1; q[e++] = p; } };
  edgeP.forEach(add); while (s < e) { const p = q[s++], x = p % w; if (x) add(p - 1); if (x < w - 1) add(p + 1); if (p >= w) add(p - w); if (p < w * (hh - 1)) add(p + w); }
  for (let p = 0; p < w * hh; p++) if (seen[p]) a[p * 4 + 3] = 0; else { const x = p % w; let k = 0; if (x && seen[p - 1]) k++; if (x < w - 1 && seen[p + 1]) k++; if (p >= w && seen[p - w]) k++; if (p < w * (hh - 1) && seen[p + w]) k++; if (k) a[p * 4 + 3] = 255 - k * 55; }
}

/* ---------- files, paste, drop ---------- */
function pickFiles(accept, at, col) { const p = $('#pick'); p.accept = accept; p.value = ''; p.onchange = () => addFiles([...p.files], at, col); p.click(); }
async function addFiles(files, at, col) {
  const ids = []; let p = at || centre(320); let n = 0;
  for (const f of files) {
    if (/\.workflow\.json$/i.test(f.name)) { await importBackup(f); continue; }
    try {
      const file = await putFile(f), base = { file, name: f.name, mime: f.type, size: f.size }; let type = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'file';
      if (type === 'image') { const m = new Image(); m.src = fileURL(file); try { await m.decode(); base.r = m.naturalWidth / m.naturalHeight || 1.33; base.w = Math.min(320, Math.max(120, m.naturalWidth || 320)); } catch { type = 'file'; } }
      const i = make(type, p.x + n % 4 * 340, p.y + Math.floor(n / 4) * 280, base); if (col) intoCol(i, { id: col.id, n: col.n + n }); ids.push(i.id); n++;
    } catch (e) { toast(`Could not add ${f.name}: storage may be full`); }
  }
  if (ids.length) { sel = new Set(ids); commit(); navigator.storage?.persist?.(); }
}
vp.addEventListener('dragover', e => { e.preventDefault(); colMark(e, new Set(), 'image'); });
vp.addEventListener('dragleave', () => colMark());
vp.addEventListener('drop', e => { e.preventDefault(); const c = dropCol; colMark(); const p = toW(e.clientX, e.clientY); if (e.dataTransfer.files.length) return addFiles([...e.dataTransfer.files], p, c); const u = e.dataTransfer.getData('text/uri-list').split('\n')[0], t = e.dataTransfer.getData('text/plain'); addText(u || t, p); });
async function addText(t, p) {
  t = (t || '').trim(); if (!t) return; p ||= centre(); let i; const u = /^https?:\/\/\S+$/i.test(t) && safeURL(t);
  if (u && /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(u)) { const m = new Image(); m.src = u; try { await m.decode(); i = make('image', p.x, p.y, { url: u, r: m.naturalWidth / m.naturalHeight || 1.33 }); } catch { } }
  if (!i && u) { const e = embedFor(u); i = e && /youtube|vimeo/.test(e.src) ? make('video', p.x, p.y, { url: u, ...(e.r > 1 && { w: 300 }) }) : e && /spotify|soundcloud|music\.apple/.test(e.src) ? make('audio', p.x, p.y, { url: u }) : /google\.[a-z.]+\/maps/.test(u) && mapSrc(u) ? make('map', p.x, p.y, { q: u }) : make('link', p.x, p.y, { url: u, title: linkName(u), w: e?.w || W.link }); }
  i ||= make('note', p.x, p.y, { html: t.split('\n').map(l => `<div>${esc(l) || '<br>'}</div>`).join('') }); sel = new Set([i.id]); commit(); preview(i);
}
let clip = null; const typing = e => e.target.closest?.('input,textarea,select,[contenteditable],dialog') || document.querySelector('dialog[open]');
const itemText = i => i.type === 'todo' ? [i.title, ...i.tasks.map(t => (t.ok ? '[x] ' : '[ ] ') + t.t)].filter(Boolean).join('\n') : i.type === 'table' ? i.cells.map((r, a) => r.map((_, b) => show(i.cells, a, b)).join('\t')).join('\n') : i.type === 'board' ? S.boards[i.ref]?.name : i.type === 'comment' ? i.msgs.map(m => m.who + ': ' + m.t).join('\n') : i.type === 'swatch' ? i.color : [i.title, i.html && plain(i.html), i.name, i.url, i.q, i.cap].filter(Boolean).join('\n');
function onCopy(e, cut) { if (typing(e) || !sel.size) return; e.preventDefault(); const t = [...sel].map(by).map(itemText).filter(Boolean).join('\n\n') || 'Workflow cards'; clip = { t, p: pack([...sel]) }; e.clipboardData.setData('text/plain', t); if (cut) remove([...sel]); }
addEventListener('copy', e => onCopy(e)); addEventListener('cut', e => onCopy(e, true));
function pasteClip() { const r = vp.getBoundingClientRect(), c = toW(r.left + r.width / 2, r.top + r.height * .4), o = clip.p.items.filter(i => clip.p.roots.includes(i.id) && i.type !== 'line'); const x = Math.min(...o.map(i => i.x)), y = Math.min(...o.map(i => i.y)); clip.p.items.forEach(i => { if (clip.p.roots.includes(i.id)) delete i.col; }); sel = new Set(unpack(clip.p, cur, o.length ? Math.round(c.x - x - 130) : 20, o.length ? Math.round(c.y - y) : 20)); commit(); }
async function pasteText() { try { const t = await navigator.clipboard.readText(); clip && t.trim() === clip.t.trim() ? pasteClip() : addText(t); } catch { if (clip) pasteClip(); else toast('Press ⌘V or Ctrl+V to paste.'); } }
addEventListener('paste', e => { if (typing(e)) return; const f = [...e.clipboardData.files], t = e.clipboardData.getData('text/plain'); e.preventDefault(); if (clip && t.trim() === clip.t.trim()) return pasteClip(); if (f.length) return addFiles(f); addText(t); });

/* ---------- keyboard ---------- */
addEventListener('keydown', e => {
  const m = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(); if (m && k === 'f' && !document.querySelector('dialog[open]')) { e.preventDefault(); return searchBox(); } if (typing(e)) return;
  if (document.body.classList.contains('present')) { if (k === 'escape') endPresent(); return; }
  const go = f => { e.preventDefault(); f(); };
  if (mode === 'draw') { if (k === 'escape' || k === 'enter') return go(endDraw); if (k === 'e' || k === 'd') { pen.er = k === 'e'; return inspect(); } if ('1234'.includes(k)) { pen.s = [2, 4, 8, 16][k - 1]; return inspect(); } if (m && k === 'z') return go(() => strokes.pop()?.el.remove()); }
  if (e.altKey && !m) { const d = e.code.match(/^Digit([1-9])$/); if (e.code === 'KeyT') return go(newTab); if (e.code === 'KeyW') return go(() => closeTab(tab)); if (d) return go(() => S.tabs[d[1] - 1] && goTab(S.tabs[d[1] - 1].id)); }
  if (e.code === 'Space') { if (e.target.closest?.('button')) return; e.preventDefault(); space = true; vp.style.cursor = 'grab'; return; }
  if (m && e.shiftKey && k === 'd') return go(theme); if (m && e.shiftKey && (k === 'arrowup' || k === 'arrowdown') && sel.size) return go(() => { const z = k === 'arrowup' ? maxZ() + 1 : Math.min(...onBoard(cur).map(i => i.z || 0)) - 1; [...sel].forEach(s => by(s).z = z); commit(); });
  if (m) { if (k === 'z') go(() => e.shiftKey ? step(redo, undo) : step(undo, redo)); else if (k === 'y') go(() => step(redo, undo)); else if (k === 'a') go(selectAll); else if (k === 'd') go(duplicate); else if (k === '[') go(() => history.back()); else if (k === ']') go(() => history.forward()); else if (k === 'u') go(() => { const p = path(cur); if (p.length > 1) open(p.at(-2)); }); else if (k === '0') go(() => zoomAt(1)); else if (k === '=' || k === '+') go(() => zoomAt(V().z * 1.2)); else if (k === '-') go(() => zoomAt(V().z / 1.2)); else if (k === 'enter' && sel.size === 1) go(() => { const i = by([...sel][0]); if (['note', 'board', 'column', 'todo'].includes(i.type)) addTool(i.type, i.type === 'note' || i.type === 'todo' ? { x: i.x, y: i.y + els.get(i.id).offsetHeight + 16 } : { x: i.x + i.w + 20, y: i.y }); }); return; }
  if (e.target.closest?.('button') && (k === 'enter' || k === ' ')) return;
  if (e.shiftKey && k === 'd') return go(startDraw); if ((k === 'delete' || k === 'backspace') && sel.size) return go(() => remove([...sel])); if (k === 'escape') { sel.clear(); closeMenu(); return render(); } if (k === '/' || k === '?') return go(keysBox); if (k === 'z') return go(() => fit(null, true));
  if (k === 'enter' && sel.size === 1) return go(() => { const i = by([...sel][0]); if (i.type === 'board') open(i.ref); else if (i.type === 'doc') openDoc(i); else if (i.type === 'image') openImage(i); else { const f = els.get(i.id)?.querySelector('[data-ed]'); if (f && !i.locked) activate(f); } });
  const a = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]; if (a && sel.size) go(() => { const s = e.shiftKey ? 10 : 1; chosen().forEach(i => { i.x += a[0] * s; i.y += a[1] * s; }); commit(); });
});
addEventListener('keyup', e => { if (e.code === 'Space') { space = false; if (mode !== 'draw') vp.style.cursor = ''; } }); addEventListener('blur', () => { space = false; });
function keysBox() { const d = dlg('Keyboard shortcuts'); d.append(h('div', { class: 'keys' }, ['New ' + NOTE, 'Double-click empty space', 'Another of the same', '⌘ Enter', 'Edit or open', 'Enter', 'Pan', 'Hold Space and drag, or scroll', 'Zoom', '⌘ scroll, or pinch', 'Fit board', 'Z', 'Search', '⌘ F', 'Duplicate', '⌘ D, or Alt-drag', 'Undo / redo', '⌘ Z / ⌘ ⇧ Z', 'Nudge', 'Arrows (⇧ for more)', 'Bring forward / send back', '⌘ ⇧ ↑ / ↓', 'Draw', '⇧ D, Esc to finish', 'Parent board', '⌘ U', 'New tab / close tab', 'Alt T / Alt W', 'Go to tab 1 to 9', 'Alt 1 … 9', 'Dark mode', '⌘ ⇧ D', 'While writing', '⌘ B, I, U, K, J (highlight)', 'Start of a line', '#  ##  -  1.  >'].map((t, n) => h(n % 2 ? 'kbd' : 'span', {}, t))), h('p', { style: { color: 'var(--soft)' } }, 'On Windows use Ctrl instead of ⌘.')); }

/* ---------- unsorted, search, trash, templates ---------- */
function drawTray() {
  tray.hidden = !S.tray; if (!S.tray) return; const L = all().filter(i => i.board === cur && i.unsorted && !i.deleted);
  tray.replaceChildren(h('div', { class: 'dh' }, h('b', {}, 'Unsorted'), h('button', { 'aria-label': 'Close', onclick: () => { S.tray = false; save(); render(); } }, '✕')), h('div', { style: { color: 'var(--soft)' } }, L.length ? 'Drag cards onto the board when you know where they go.' : 'Drop cards here to sort later.'), ...L.map(i => { const e = h('div', { class: 'tri' }, i.type === 'image' ? h('img', { src: i.file ? fileURL(i.file) : i.url, alt: '' }) : (itemText(i) || i.type).slice(0, 160)); e.onpointerdown = v => { if (v.button) return; v.preventDefault(); let g; track(m => { if (!g && Math.hypot(m.clientX - v.clientX, m.clientY - v.clientY) > 5) document.body.append(g = h('div', { id: 'ghost' }, i.type)); if (g) { g.style.left = m.clientX + 8 + 'px'; g.style.top = m.clientY + 8 + 'px'; } }, m => { g?.remove(); const t = document.elementFromPoint(m.clientX, m.clientY); if (g && !vp.contains(t)) return; delete i.unsorted; const p = g ? toW(m.clientX, m.clientY) : centre(); i.x = p.x; i.y = p.y; i.z = maxZ() + 1; sel = new Set([i.id]); commit(); }); }; return e; }));
}
function where(i) { return path(i.board).map(b => S.boards[b]?.name).join(' / '); }
function jump(i) { if (i.type === 'board') return open(i.ref); if (i.unsorted) S.tray = true; open(i.board); if (!i.unsorted) { sel = new Set([i.id]); render(); fit([i.col || i.id], true); if (V().z > 1) zoomAt(1); } }
function searchBox() {
  const d = dlg('Search'), q = h('input', { type: 'search', placeholder: 'Search every board', 'aria-label': 'Search', style: { width: '100%', marginBottom: '10px' } }), box = h('div', { class: 'rows' }); d.append(q, box);
  const draw = () => { const t = q.value.trim().toLowerCase(); if (!t) return box.replaceChildren(h('small', {}, 'Recent boards'), ...S.recent.filter(b => S.boards[b] && (b === 'home' || alive(boardItem(b)))).map(b => h('button', { onclick: () => { d.close(); open(b); } }, S.boards[b].name))); const R = all().filter(i => i.type !== 'line' && alive(i) && ((itemText(i) || '') + ' ' + (i.labels || []).map(l => S.labels[l]?.name).join(' ')).toLowerCase().includes(t)).slice(0, 60); box.replaceChildren(...R.map(i => { const s = itemText(i) || i.type, n = Math.max(0, s.toLowerCase().indexOf(t) - 30); return h('button', { onclick: () => { d.close(); jump(i); } }, h('span', {}, s.slice(n, n + 110), h('small', {}, (i.type === 'note' ? NOTE : i.type) + ' in ' + where(i)))); }), R.length ? '' : 'Nothing found.'); }; q.oninput = draw; q.onkeydown = e => { if (e.key === 'Enter' && q.value.trim()) box.querySelector('button')?.click(); }; draw(); q.focus();
}
function trashBox() {
  const d = dlg('Trash'), box = h('div', { class: 'rows' }); d.append(h('p', { style: { color: 'var(--soft)' } }, 'Deleted cards stay here for 90 days.'), box);
  const draw = () => { const L = all().filter(i => i.deleted).sort((a, b) => b.deleted - a.deleted); box.replaceChildren(...L.map(i => h('div', {}, h('span', {}, (itemText(i) || i.type).slice(0, 90), h('small', {}, new Date(i.deleted).toLocaleDateString() + ' · ' + where(i))), h('button', { onclick: () => { delete i.deleted; if (!S.boards[i.board] || i.board !== 'home' && !alive(boardItem(i.board))) place(i, cur); if (i.col && (!by(i.col) || by(i.col).deleted)) delete i.col; commit(); draw(); } }, 'Restore'))), L.length ? h('button', { onclick: () => { if (confirm(`Permanently delete ${L.length} item(s)? This can’t be undone.`)) { L.forEach(purge); undo = []; redo = []; snap = core(); save(); render(); draw(); } } }, 'Empty trash') : 'Trash is empty.'); }; draw();
}
function addTpl(b) { const id = uid(); S.templates.push({ id, name: S.boards[b].name, pack: pack(onBoard(b).concat(all().filter(i => i.board === b && i.unsorted && !i.deleted)).map(i => i.id)) }); toast('Saved to Templates'); return id; }
function saveTpl() { addTpl(cur); commit(); }
const t_ = (id, type, x, y, o) => ({ id, type, board: '_', x, y, w: W[type], z: 1, ...o }), cols = (...n) => n.flatMap(([t, ...c], k) => [t_('c' + k, 'column', k * 310, 0, { title: t }), ...c.map((q, j) => t_(`k${k}${j}`, 'note', 0, 0, { html: q, col: 'c' + k, ord: j }))]);
const todo_ = (id, x, y, title, ...a) => t_(id, 'todo', x, y, { title, tasks: a.map((t, n) => ({ id: id + n, t })) });
const TPL = [
  ['Project plan', 'Goal, tasks by stage and a budget', () => [t_('g', 'note', 0, 0, { w: 400, html: '<h1>Project name</h1><div>What will be different when this is finished?</div>', tone: '#e0e0e0' }), todo_('a', 0, 190, 'To start', 'First task', 'Second task'), todo_('b', 300, 190, 'In progress', 'Task being worked on'), todo_('d', 600, 190, 'Finished', 'Completed task'), t_('t', 'table', 0, 400, { title: 'Budget', head: true, w: 560, cells: [['Item', 'Quantity', 'Cost', 'Total'], ['Design', '1', '500', '=B2*C2'], ['Print', '4', '75', '=B3*C3'], ['', '', 'Total', '=SUM(D2:D3)']] })]],
  ['Moodboard', 'Direction, palette and space for images', () => [t_('g', 'note', 0, 0, { html: '<h1>Mood</h1><div>Three words that describe the feeling.</div>' }), ...['#0f6b4c', '#f4b81c', '#ffc2a8', '#2f77c9'].map((c, n) => t_('s' + n, 'swatch', 290 + n * 165, 0, { color: c })), t_('i', 'column', 0, 230, { title: 'Images' }), t_('y', 'column', 310, 230, { title: 'Type' }), t_('x', 'column', 620, 230, { title: 'Texture and material' })]],
  ['Storyboard', 'Six shots with action, sound and time', () => [...Array(6)].map((_, n) => t_('s' + n, 'note', n % 3 * 310, Math.floor(n / 3) * 300, { w: 290, h: 270, html: `<h2>Shot ${n + 1}</h2><div><b>Picture:</b> </div><div><b>Action:</b> </div><div><b>Sound:</b> </div><div><b>Seconds:</b> </div>` })).concat([0, 1, 3, 4].map(n => t_('l' + n, 'line', 0, 0, { a: { id: 's' + n }, b: { id: 's' + (n + 1) } })))],
  ['Weekly planner', 'One list for each day', () => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Weekend'].map((d, n) => todo_('d' + n, n % 3 * 300, Math.floor(n / 3) * 220, d, '', ''))],
  ['Creative brief', 'Audience, message, deliverables', () => cols(['The problem', 'What isn’t working today?'], ['Audience', 'Who is this for, and what do they care about?'], ['Message', 'The one thing people should remember.'], ['Deliverables', 'Formats and sizes', 'Deadline'])],
  ['Brainstorm', 'A central idea with branches', () => [t_('m', 'note', 360, 200, { html: '<h2>Main idea</h2>', tone: '#e0e0e0' }), ...[[0, 0], [720, 0], [0, 400], [720, 400]].flatMap(([x, y], n) => [t_('b' + n, 'note', x, y, { html: 'Branch ' + (n + 1) }), t_('l' + n, 'line', 0, 0, { a: { id: 'm' }, b: { id: 'b' + n } })])]]
];
const tplPack = f => { const items = f(); return { items, boards: {}, roots: items.map(i => i.id) }; };
function templatesBox() {
  const d = dlg('Templates', true), use = (n, p) => { d.close(); const i = make('board', centre(130).x, centre(130).y); S.boards[i.ref].name = n; unpack(p, i.ref, 40, 40); commit(); open(i.ref); fit(); };
  d.append(h('div', { class: 'tpl' }, S.templates.map(t => h('button', { onclick: () => use(t.name, t.pack), oncontextmenu: e => { e.preventDefault(); menu(e.clientX, e.clientY, [['Delete template', () => { S.templates = S.templates.filter(x => x !== t); Object.values(S.boards).forEach(b => { if (b.template === t.id) delete b.template; }); commit(); templatesBox(); }]]); } }, h('b', {}, t.name), h('small', {}, 'Your template. Right-click to delete.'))), TPL.map(([n, s, f]) => h('button', { onclick: () => use(n, tplPack(f)) }, h('b', {}, n), h('small', {}, s)))));
}

/* ---------- present ---------- */
function present() { sel.clear(); document.body.classList.add('present'); render(); document.documentElement.requestFullscreen?.().catch(() => { }); const cb = h('input', { type: 'checkbox', checked: !!S.hideCm, onchange: e => { S.hideCm = e.target.checked; document.body.classList.toggle('nocm', S.hideCm); save(); } }); document.body.classList.toggle('nocm', !!S.hideCm); $('#pbar').hidden = false; $('#pbar').replaceChildren(h('label', {}, cb, ' Hide comments'), h('button', { onclick: () => { const p = path(cur); if (p.length > 1) { open(p.at(-2)); fit(); } } }, 'Up a board'), h('button', { onclick: () => fit(null, true) }, 'Show all'), h('button', { class: 'pri', onclick: endPresent }, 'Stop presenting')); setTimeout(() => fit(null, true), 350); }
function endPresent() { document.body.classList.remove('present', 'nocm'); $('#pbar').hidden = true; if (document.fullscreenElement) document.exitFullscreen(); render(); }
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('present')) endPresent(); });

/* ---------- export ---------- */
function dl(url, name) { const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); }
const dlBlob = (b, n) => { const u = URL.createObjectURL(b); dl(u, n); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const dlText = (t, n, type = 'text/plain') => dlBlob(new Blob([t], { type: type + ';charset=utf-8' }), n);
const word = (t, b) => `\ufeff<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(t)}</title></head><body><h1>${esc(t)}</h1>${b}</body></html>`;
const fname = () => S.boards[cur].name.replace(/[\\/:*?"<>|]/g, '-') || 'Board';
const b64 = b => new Promise((y, n) => { const r = new FileReader(); r.onload = () => y(r.result); r.onerror = n; r.readAsDataURL(b); });
async function snapshot(keepMedia) {
  sel.clear(); render(); await new Promise(r => setTimeout(r, 60)); const b = bounds(); if (!b) { toast('This board is empty.'); return null; }
  const pad = 40, w = Math.ceil(b.w + pad * 2), hh = Math.ceil(b.h + pad * 2), c = world.cloneNode(true); const live = [...world.querySelectorAll('video')], cl = [...c.querySelectorAll('video')];
  for (let n = 0; n < cl.length; n++) { const v = live[n]; if (keepMedia) { const f = await getFile([...urls].find(([, u]) => u === v.src)?.[0]); cl[n].src = await b64(f); cl[n].controls = true; continue; } let src = ''; try { const k = h('canvas'); k.width = v.videoWidth; k.height = v.videoHeight; k.getContext('2d').drawImage(v, 0, 0); src = k.toDataURL('image/jpeg', .85); } catch { } cl[n].replaceWith(src.length > 50 ? h('img', { src }) : h('div', { class: 'pad' }, '▶ Video')); }
  for (const f of c.querySelectorAll('iframe')) f.replaceWith(h('div', { class: 'pad' }, '▶ Embedded content'));
  for (const a of c.querySelectorAll('audio')) { if (keepMedia) { const f = [...urls].find(([, u]) => u === a.src); if (f) a.src = await b64(await getFile(f[0])); } else a.replaceWith(h('div', {}, '♪ Audio')); }
  for (const m of c.querySelectorAll('img')) if (!m.src.startsWith('data:')) { try { m.src = await b64(await (await fetch(m.src)).blob()); } catch { m.replaceWith(h('div', { class: 'pad' }, 'Image')); } }
  c.querySelectorAll('a[href^="blob:"]').forEach(a => a.remove()); c.querySelectorAll('input[type=checkbox]').forEach(x => { if (x.checked) x.setAttribute('checked', ''); x.setAttribute('disabled', ''); }); [...world.querySelectorAll('input[type=checkbox]')].forEach((x, n) => { if (x.checked) c.querySelectorAll('input[type=checkbox]')[n]?.setAttribute('checked', ''); });
  c.querySelectorAll('input:not([type=checkbox])').forEach(x => x.remove()); c.querySelectorAll('[data-ph]').forEach(x => x.removeAttribute('data-ph')); c.className = ''; c.style.transform = `translate(${pad - b.x}px,${pad - b.y}px)`; const box = h('div', { class: 'snap', style: { width: w + 'px', height: hh + 'px', overflow: 'hidden' } }, c); return { box, w, h: hh };
}
const css = () => $('#css').textContent;
async function exportPNG() {
  const s = await snapshot(); if (!s) return; s.box.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml'); const k = Math.min(2, 8000 / Math.max(s.w, s.h)), x = `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w * k}" height="${s.h * k}" viewBox="0 0 ${s.w} ${s.h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css().replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${new XMLSerializer().serializeToString(s.box)}</div></foreignObject></svg>`;
  try { const m = new Image(); m.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x); await m.decode(); await new Promise(r => setTimeout(r, 150)); const c = h('canvas'); c.width = s.w * k; c.height = s.h * k; c.getContext('2d').drawImage(m, 0, 0); const b = await new Promise((y, n) => { c.toBlob(b => b ? y(b) : n(), 'image/png'); }); dlBlob(b, fname() + '.png'); return b; } catch (e) { toast('PNG export isn’t supported in this browser. Use PDF, or try Chrome.'); }
}
function printHTML(body, style) { const f = h('iframe', { style: { position: 'fixed', width: '0', height: '0', border: '0' }, title: 'Print' }); f.srcdoc = `<!DOCTYPE html><meta charset="utf-8"><style>${style}</style>${body}`; f.onload = () => setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300); document.body.append(f); }
async function exportPDF() { const s = await snapshot(); if (s) printHTML(s.box.outerHTML, css() + `html,body{overflow:visible;height:auto}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:${s.w}px ${s.h}px;margin:0}`); }
async function exportPage() { const s = await snapshot(true); if (s) dlText(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(S.boards[cur].name)}</title><style>${css()}html,body{overflow:auto;height:auto}</style></head><body>${s.box.outerHTML}</body></html>`, fname() + '.html', 'text/html'); }
function boardText(mdown) { const one = i => { if (i.type === 'column') return (mdown ? '## ' : '') + i.title + '\n\n' + kidsOf(i.id).map(one).join('\n\n'); if (!mdown) return itemText(i); if (i.html != null) return (i.title ? '## ' + i.title + '\n\n' : '') + md(i.html); if (i.type === 'todo') return (i.title ? '### ' + i.title + '\n' : '') + i.tasks.map(t => `- [${t.ok ? 'x' : ' '}] ${t.t}`).join('\n'); if (i.type === 'table') return i.cells.map((r, a) => '| ' + r.map((_, b) => show(i.cells, a, b)).join(' | ') + ' |' + (a ? '' : '\n|' + ' --- |'.repeat(r.length))).join('\n'); if (i.type === 'link') return `[${i.title}](${i.url})`; return itemText(i); }; return onBoard(cur).filter(i => !i.col && i.type !== 'line').sort((a, b) => a.y - b.y || a.x - b.x).map(one).filter(Boolean).join('\n\n'); }
function boardHTML() { const one = i => i.type === 'column' ? `<h2>${esc(i.title)}</h2>` + kidsOf(i.id).map(one).join('') : i.html != null ? (i.title ? `<h2>${esc(i.title)}</h2>` : '') + clean(i.html) : i.type === 'todo' ? `<h3>${esc(i.title)}</h3><ul>${i.tasks.map(t => `<li>${t.ok ? '☑' : '☐'} ${esc(t.t)}</li>`).join('')}</ul>` : i.type === 'table' ? '<table border="1">' + i.cells.map((r, a) => '<tr>' + r.map((_, b) => `<td>${esc(show(i.cells, a, b))}</td>`).join('') + '</tr>').join('') + '</table>' : `<p>${esc(itemText(i))}</p>`; return onBoard(cur).filter(i => !i.col && i.type !== 'line').sort((a, b) => a.y - b.y || a.x - b.x).map(one).join(''); }
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = a => { let c = ~0; for (const b of a) c = CRC[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0; };
async function zip(files) {
  const parts = [], cd = []; let off = 0; const used = new Set(), W2 = (...v) => { const d = new DataView(new ArrayBuffer(v.reduce((s, [, n]) => s + n, 0))); let p = 0; v.forEach(([x, n]) => { n === 2 ? d.setUint16(p, x, true) : d.setUint32(p, x, true); p += n; }); return new Uint8Array(d.buffer); };
  for (let [name, blob] of files) { let n = name, k = 1; while (used.has(n)) n = name.replace(/(\.[^.]*)?$/, ` (${++k})$1`); used.add(n); const a = new Uint8Array(await blob.arrayBuffer()), nm = new TextEncoder().encode(n), c = crc(a), core_ = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5a21, 2], [c, 4], [a.length, 4], [a.length, 4], [nm.length, 2], [0, 2]]; parts.push(W2([0x04034b50, 4], ...core_), nm, a); cd.push(W2([0x02014b50, 4], [20, 2], ...core_, [0, 2], [0, 2], [0, 2], [0, 4], [off, 4]), nm); off += 30 + nm.length + a.length; }
  const s = cd.reduce((x, y) => x + y.length, 0); return new Blob([...parts, ...cd, W2([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [s, 4], [off, 4], [0, 2])], { type: 'application/zip' });
}
async function exportZIP() { const L = all().filter(i => i.board === cur && i.file && !i.deleted); if (!L.length) return toast('No files on this board.'); const f = []; for (const i of L) { const b = await getFile(i.file); if (b) f.push([i.name || i.type + '.png', b]); } dlBlob(await zip(f), fname() + ' files.zip'); }
async function backup(whole) {
  toast('Preparing…'); const p = whole ? { items: all().filter(i => !i.deleted), boards: S.boards, templates: S.templates } : pack(all().filter(i => i.board === cur && !i.deleted).map(i => i.id)); const files = {}; const need = new Set(p.items.flatMap(i => [i.file, i.orig]).concat((p.templates || []).flatMap(t => t.pack.items.map(i => i.file))).filter(Boolean));
  for (const id of need) { const b = await getFile(id); if (b) files[id] = await b64(b); } dlBlob(new Blob([JSON.stringify({ app: 'workflow', v: 1, whole: !!whole, name: whole ? 'Backup ' + new Date().toLocaleDateString('en-CA') : S.boards[cur].name, labels: S.labels, ...p, files })], { type: 'application/json' }), (whole ? 'Workflow backup' : fname()) + '.workflow.json');
}
async function importBackup(f) {
  let d; try { d = JSON.parse(await f.text()); if (d.app !== 'workflow' || !Array.isArray(d.items) || typeof d.boards !== 'object') throw 0; } catch { return toast('That isn’t a Workflow file.'); }
  const fm = {}; for (const k in d.files || {}) if (/^data:/.test(d.files[k])) fm[k] = await putFile(await (await fetch(d.files[k])).blob());
  const fix = L => L.filter(i => i && (BUILD[i.type] || i.type === 'line')).map(i => { i.file = fm[i.file]; i.orig = fm[i.orig]; if (!i.file) delete i.file; if (!i.orig) delete i.orig; if (i.html) i.html = clean(i.html); return i; });
  const boards = { ...d.boards }; delete boards.home; const lm = {}; for (const k in d.labels || {}) { const had = Object.keys(S.labels).find(x => S.labels[x].name === d.labels[k].name); lm[k] = had || uid(); if (!had) S.labels[lm[k]] = { name: String(d.labels[k].name), color: color(d.labels[k].color) || TONES[2] }; } const items = fix(d.items); items.forEach(i => { if (i.labels) i.labels = i.labels.map(l => lm[l]).filter(Boolean); });
  const c = centre(130), i = make('board', c.x, c.y); S.boards[i.ref].name = d.name || 'Imported'; unpack({ items, boards }, i.ref, 0, 0); all().forEach(k => { if (k.type === 'board' && !S.boards[k.ref]) delete S.items[k.id]; }); (d.templates || []).forEach(t => S.templates.push({ id: uid(), name: String(t.name), pack: { ...t.pack, items: fix(t.pack.items) } })); commit(); toast('Imported as a new board');
}
const exportMenu = () => [['PDF', exportPDF], ['PNG image', exportPNG], ['Web page (view only)', exportPage], ['Word', () => dlText(word(S.boards[cur].name, boardHTML()), fname() + '.doc', 'application/msword')], ['Markdown', () => dlText('# ' + S.boards[cur].name + '\n\n' + boardText(true), fname() + '.md')], ['Plain text', () => dlText(boardText(), fname() + '.txt')], ['All files (ZIP)', exportZIP], '-', ['Board file to share', () => backup(false)]];
function theme() { S.dark = !S.dark; document.documentElement.dataset.theme = S.dark ? 'dark' : 'light'; save(); }
const mainMenu = () => [['Undo', () => step(undo, redo), '⌘Z'], ['Redo', () => step(redo, undo), '⌘⇧Z'], [S.tray ? 'Hide Unsorted' : 'Show Unsorted', () => { S.tray = !S.tray; save(); render(); }], ['Present', present], [S.dark ? 'Light mode' : 'Dark mode', theme], [S.noPv ? 'Turn link previews on' : 'Turn link previews off', () => { S.noPv = !S.noPv; save(); if (!S.noPv) previews(); }], '-', ['Import board or backup…', () => { const p = $('#pick'); p.accept = '.json'; p.value = ''; p.onchange = () => p.files[0] && importBackup(p.files[0]); p.click(); }], ['Back up everything', () => backup(true)], '-', ['Labels…', labelsBox], ['Your name on comments…', () => { const n = prompt('Name', S.me || ''); if (n != null) { S.me = n.trim(); save(); } }], ['Keyboard shortcuts', keysBox, '/']];

/* ---------- start ---------- */
function seed() {
  S = { boards: { home: { id: 'home', name: 'Home' } }, items: {}, labels: {}, templates: [], views: {}, recent: [], me: '' }; cur = 'home';
  const n = make('note', 40, 60, { w: 340, tone: '#e0e0e0', html: `<h1>Welcome to Workflow</h1><div>Double-click anywhere to write. Drag tools up from the bar below, or drop images, videos and files straight onto the board.</div>` });
  const c = make('column', 440, 60, { title: 'Try these' }); [['Drag the round dot on a selected card’s top corner to connect it to another.'], ['Drop a card on a board to put it inside.'], ['Press / to see every shortcut.']].forEach(([t], k) => make('note', 0, 0, { html: t, col: c.id, ord: k }));
  const b = make('board', 790, 70); Object.assign(S.boards[b.ref], { name: 'My first board' }); make('line', 0, 0, { a: { id: n.id }, b: { id: c.id } });
  make('todo', 40, 300, { w: 340, title: 'Getting started', tasks: ['Open “My first board”', 'Try a template', 'Back up from the ⋯ menu'].map(t => ({ id: uid(), t })) });
}
async function start() {
  await openDB(); S = await rq(store('kv').get('state')); if (!S) seed();
  for (const i of all()) if (i.deleted && Date.now() - i.deleted > 90 * 864e5) purge(i);
  if (!S.mono) { S.mono = true; const was = '#0f6b4c'; for (const b of Object.values(S.boards)) if (b.color === was) delete b.color; for (const i of all()) if (i.type === 'line' && i.color === was) delete i.color; for (const i of all()) if (i.html === 'Drag the yellow dot on a selected card to connect it to another.') i.html = i.html.replace('yellow', 'round'); }
  const used = await loadFiles(); for (const k of await rq(store('files').getAllKeys())) if (!used.has(k) && Date.now() - parseInt(k.slice(0, -6), 36) > 864e5) store('files', 'readwrite').delete(k);
  document.documentElement.dataset.theme = S.dark ? 'dark' : 'light'; snap = core(); buildDock(); cur = 'home';
  S.tabs = (S.tabs || []).filter(t => liveBoard(t.b)); const want = location.hash.slice(1), last = S.tabs.find(t => t.id === S.tab), hit = want && liveBoard(want) ? (last?.b === want ? last : S.tabs.find(t => t.b === want)) || { id: uid(), b: want } : last || S.tabs[0];
  if (hit && !S.tabs.includes(hit)) S.tabs.push(hit); tab = hit?.id || null; open(hit?.b || 'home', false); await flush();
  if (chan) chan.onmessage = async () => { if (act || document.activeElement?.isContentEditable || document.querySelector('dialog[open]')) return; S = await rq(store('kv').get('state')); await loadFiles(); snap = core(); if (!S.boards[cur]) cur = 'home'; render(); };
  setInterval(remind, 20000); remind(); addEventListener('visibilitychange', () => { if (document.hidden) flush(); }); if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
}
start().catch(e => { console.error(e); document.body.append(h('p', { style: { position: 'fixed', top: '80px', left: '20px' } }, 'Workflow could not open its storage. Private browsing may be blocking it.')); });
