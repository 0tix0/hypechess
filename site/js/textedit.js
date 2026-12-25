// Hypechess — live text editing for the founder (AGPL-3.0-or-later)
// Every visitor: texts the founder changed are swapped in as pages draw (original text → new text, so
// the same label changes everywhere it appears), plus the founder's extra CSS.
// The founder: an "Edit" switch in the header. While it is on, clicking any text opens a small editor;
// saving changes it for everyone at once, no deploy needed. "Reset" brings the original back.
import { h, toast } from './util.js';
import { ME, api } from './account.js';

const MAP = new Map();             // original (trimmed) → replacement
const ORIG = new WeakMap();        // text node → its original text
// numbers, times and scores change by themselves (ratings, clocks), so they are never editable
const DATA = /^[\d\s:.,+\-−%/·?()]+$/;
const SKIP = 'script, style, textarea, input, select, .hb, svg, .te-pop, .te-bar, [contenteditable=true], .no-edit, .moves, .pgnline';
let styleEl = null, editing = false, observer = null;

function swapNode(n) {
  const p = n.parentElement; if (!p || p.closest(SKIP)) return;
  const t = n.nodeValue.trim(); if (t.length < 2 || t.length > 800 || DATA.test(t)) return; // single letters (weekdays) are never swapped
  // the page itself may change a text later (a clock, a name): then that new text is the original
  let o = ORIG.get(n);
  if (o == null || (t !== o && t !== MAP.get(o))) { o = t; ORIG.set(n, o); }
  const want = MAP.has(o) ? MAP.get(o) : o, cur = n.nodeValue;
  if (cur.trim() === want) return;
  const lead = cur.match(/^\s*/)[0], trail = cur.match(/\s*$/)[0];
  n.nodeValue = lead + want + trail;
}
function swapPlaceholder(el) {
  let o = el.dataset.ph0; if (o == null) { o = el.getAttribute('placeholder'); if (!o) return; el.dataset.ph0 = o; }
  const want = MAP.get('ph:' + o) ?? o; if (el.getAttribute('placeholder') !== want) el.setAttribute('placeholder', want);
}
function apply(root = document.body) {
  if (!MAP.size && !editing) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) swapNode(n);
  (root.querySelectorAll ? root.querySelectorAll('[placeholder]') : []).forEach(swapPlaceholder);
}
export async function initTexts() {
  try {
    const j = await fetch('/api/texts', { credentials: 'same-origin' }).then(r => r.json());
    for (const [k, v] of Object.entries(j.map || {})) MAP.set(k, v);
    setCss(j.css || '');
  } catch (e) { /* offline: originals stay */ }
  apply();
  observer = new MutationObserver(ms => { if (!MAP.size) return; for (const m of ms) { if (m.type === 'characterData') swapNode(m.target); else m.addedNodes.forEach(x => x.nodeType === 3 ? swapNode(x) : x.nodeType === 1 && apply(x)); } });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
function setCss(css) { if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'founder-css'; document.head.append(styleEl); } styleEl.textContent = css; }

async function save(k, v) { await api('/admin/text', { k, v }); if (v.trim()) MAP.set(k, v); else MAP.delete(k); apply(); }

// ---------- the founder's editor ----------
export function editButton() {
  const b = h('button', { class: 'te-toggle', title: 'Edit any text on the site', hidden: true }, '✎', h('span', null, ' Edit'));
  const bar = h('div', { class: 'te-bar', hidden: true },
    h('span', null, h('b', null, 'Editing text.'), ' Click any text to change it for everyone.'),
    h('button', { class: 'button small button-empty', onclick: () => cssEditor() }, 'Custom CSS'),
    h('button', { class: 'button small', onclick: () => toggle(false) }, 'Done'));
  const toggle = on => { editing = on; document.body.classList.toggle('text-editing', on); bar.hidden = !on; b.classList.toggle('on', on); closePop(); };
  b.onclick = () => toggle(!editing);
  const show = () => { b.hidden = !(ME.user && ME.user.role === 'admin'); if (b.hidden && editing) toggle(false); };
  import('./util.js').then(({ bus }) => bus.on('me', show)); show();
  document.body.append(bar);
  // while editing, a click picks the text under the pointer instead of doing what it normally does
  document.addEventListener('click', e => {
    if (!editing || e.target.closest('.te-pop, .te-bar, .te-toggle')) return;
    e.preventDefault(); e.stopPropagation();
    const field = e.target.closest('input[placeholder], textarea[placeholder]');
    if (field) { const o = field.dataset.ph0 || field.getAttribute('placeholder'); field.dataset.ph0 = o; return pop(field, 'ph:' + o, field.getAttribute('placeholder'), o); }
    const node = textAt(e.clientX, e.clientY, e.target); if (!node) return toast('No editable text there', 'bad');
    if (DATA.test(node.nodeValue.trim())) return toast('Numbers and times update by themselves, so they can\'t be edited', 'bad');
    const o = ORIG.get(node) ?? node.nodeValue.trim(); ORIG.set(node, o);
    pop(node.parentElement, o, node.nodeValue.trim(), o);
  }, true);
  return b;
}
function textAt(x, y, target) {
  let n = null;
  if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); n = c && c.offsetNode; }
  else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); n = r && r.startContainer; }
  if (!n || n.nodeType !== 3 || !n.nodeValue.trim()) { // fall back to the first text inside the clicked element
    const w = document.createTreeWalker(target, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) if (t.nodeValue.trim()) { n = t; break; }
  }
  return n && n.nodeType === 3 && n.parentElement && !n.parentElement.closest(SKIP) ? n : null;
}
let popEl = null;
const closePop = () => { if (popEl) popEl.remove(); popEl = null; };
function pop(anchor, key, current, original) {
  closePop();
  const ta = h('textarea', { class: 'input', rows: Math.min(8, Math.max(2, Math.ceil(current.length / 46))) }); ta.value = current;
  const doSave = async v => { try { await save(key, v); toast(v.trim() ? 'Saved for everyone' : 'Back to the original', 'ok'); closePop(); } catch (e) { toast(e.message, 'bad'); } };
  popEl = h('div', { class: 'te-pop' },
    h('p', { class: 'muted small' }, 'Original: ', h('i', null, original.length > 120 ? original.slice(0, 120) + '…' : original)), ta,
    h('div', { class: 'row' }, h('button', { class: 'button small', onclick: () => doSave(ta.value) }, 'Save'),
      h('button', { class: 'button small button-empty', onclick: () => doSave('') }, 'Reset to original'),
      h('button', { class: 'button small button-empty', onclick: closePop }, 'Cancel')),
    h('p', { class: 'muted small' }, 'The same text changes everywhere it appears.'));
  document.body.append(popEl);
  const r = anchor.getBoundingClientRect();
  popEl.style.top = Math.min(innerHeight - popEl.offsetHeight - 10, Math.max(10, r.bottom + 6)) + 'px';
  popEl.style.left = Math.min(innerWidth - popEl.offsetWidth - 10, Math.max(10, r.left)) + 'px';
  ta.focus(); ta.select();
  ta.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doSave(ta.value); if (e.key === 'Escape') closePop(); };
}
function cssEditor() {
  closePop();
  const ta = h('textarea', { class: 'input te-css', rows: 14, spellcheck: 'false', placeholder: '/* e.g. */\n.pool .tc { font-size: 40px; }\n:root { --primary: #c9a45c; }' }); ta.value = styleEl ? styleEl.textContent : '';
  const before = ta.value; ta.oninput = () => setCss(ta.value); // live preview
  popEl = h('div', { class: 'te-pop te-wide' }, h('p', null, h('b', null, 'Custom CSS'), h('span', { class: 'muted small' }, ' · previews as you type, applies to every page and visitor once saved')), ta,
    h('div', { class: 'row' }, h('button', { class: 'button small', onclick: async () => { try { await api('/admin/text', { k: '__css', v: ta.value }); toast('CSS saved for everyone', 'ok'); closePop(); } catch (e) { toast(e.message, 'bad'); } } }, 'Save'),
      h('button', { class: 'button small button-empty', onclick: () => { setCss(before); closePop(); } }, 'Cancel')));
  document.body.append(popEl); popEl.style.top = '70px'; popEl.style.left = Math.max(10, innerWidth - popEl.offsetWidth - 20) + 'px'; ta.focus();
}
