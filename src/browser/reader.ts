import { RISKY, SECRET } from './policy.js'

/**
 * What the agent sees of a page, and how it finds a thing on it again. This one script is the shared layer: VARA runs it
 * through the DevTools protocol in Chrome on a computer and in the phone's own web engine (the app carries the same text
 * as an asset; tests/browser-reader.test.ts compares the two).
 *
 * It runs in a world of its own next to the page: the page cannot see it, change it or answer for it, and nothing is
 * written into the page. It reads what a person would see, in reading order, with each control where it stands:
 *
 *     # Sign up
 *     Email [3 text field "Email"] [4 checkbox "Send me news" on] [5 button "Create account"]
 *
 * A control keeps its number for as long as it is on the page. Text nobody can see is left out: it is where a page
 * would hide orders for an agent.
 */
export const READER_JS = `(() => {
  if (globalThis.__vara) return true;
  const RISKY = new RegExp(${JSON.stringify(RISKY.source)}, 'i'), SECRET = new RegExp(${JSON.stringify(SECRET.source)}, 'i');
  const ids = new WeakMap(), els = new Map(), frames = new WeakMap();
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'OBJECT', 'EMBED', 'CANVAS', 'AUDIO', 'VIDEO']);
  const ROLES = { button: 'button', link: 'link', checkbox: 'checkbox', radio: 'choice', switch: 'switch', tab: 'tab', menuitem: 'menu item', menuitemcheckbox: 'checkbox', menuitemradio: 'choice', option: 'option', combobox: 'text field', searchbox: 'search field', textbox: 'text field', slider: 'slider', spinbutton: 'number field', treeitem: 'item' };
  const flat = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const kids = (e) => (e.shadowRoot ? e.shadowRoot.childNodes : e.tagName === 'SLOT' && e.assignedNodes && e.assignedNodes().length ? e.assignedNodes() : e.childNodes);
  const parent = (e) => e.assignedSlot || e.parentElement || (e.getRootNode && e.getRootNode().host) || null;
  const holds = (a, b) => { for (let e = b; e; e = parent(e)) if (e === a) return true; return false; };

  const kind = (e, st) => {
    const t = e.tagName, r = (e.getAttribute('role') || '').split(' ')[0];
    if (t === 'INPUT') {
      const i = (e.type || 'text').toLowerCase();
      return i === 'hidden' ? '' : ({ checkbox: 'checkbox', radio: 'choice', submit: 'button', button: 'button', reset: 'button', image: 'button', file: 'file field', password: 'password field', search: 'search field', range: 'slider', number: 'number field', email: 'email field', tel: 'phone field', date: 'date field' })[i] || 'text field';
    }
    if (t === 'TEXTAREA') return 'text area';
    if (t === 'SELECT') return 'menu';
    if (t === 'BUTTON') return ROLES[r] || 'button';
    if (t === 'SUMMARY') return 'toggle';
    if (t === 'A' && e.hasAttribute('href')) return ROLES[r] || 'link';
    if (ROLES[r]) return ROLES[r];
    if (e.isContentEditable && !(e.parentElement && e.parentElement.isContentEditable)) return 'text area';
    if (e.hasAttribute('onclick')) return 'area';
    // Pages that make a button out of a plain box: the hand cursor starts here.
    if (st.cursor === 'pointer' && t !== 'LABEL') { const p = parent(e); if (p && getComputedStyle(p).cursor !== 'pointer') return 'area'; }
    return '';
  };
  const named = (e) => {
    const by = e.getAttribute('aria-labelledby');
    const root = e.getRootNode();
    let s = by ? by.split(/\\s+/).map((i) => (root.getElementById && root.getElementById(i) || {}).innerText || '').join(' ') : '';
    s = flat(s) || flat(e.getAttribute('aria-label'));
    if (!s && e.labels && e.labels.length) s = flat(Array.from(e.labels).map((l) => l.innerText).join(' '));
    if (!s && e.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(e.type)) s = flat(e.value) || (e.type === 'submit' ? 'Submit' : '');
    if (!s && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !e.isContentEditable) s = flat(e.innerText) || flat(seen(e));
    if (!s) s = flat(e.getAttribute('placeholder')) || flat(e.getAttribute('title')) || flat(e.getAttribute('alt'));
    if (!s) { const i = e.querySelector && e.querySelector('img[alt],svg title,[aria-label],[title]'); if (i) s = flat(i.getAttribute('alt') || i.getAttribute('aria-label') || i.getAttribute('title') || i.textContent); }
    if (!s && e.tagName === 'A') { try { const u = new URL(e.href); s = u.pathname.length > 1 ? decodeURIComponent(u.pathname) : u.host; } catch (_) {} }
    if (!s) s = flat(e.getAttribute('name')) || flat(e.id);
    return cut(s, 160);
  };
  /** innerText does not go into shadow roots. */
  const seen = (e) => { let s = ''; for (const n of kids(e)) s += n.nodeType === 3 ? n.data : n.nodeType === 1 && !SKIP.has(n.tagName) ? ' ' + seen(n) : ''; return s; };
  const secret = (e, label) => e.type === 'password' || (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && SECRET.test([e.name, e.id, e.autocomplete, label, e.getAttribute('placeholder')].join(' ')));

  const facts = (e, k) => {
    const label = named(e);
    const f = { id: ids.get(e), kind: k, label };
    if (e.type === 'file') { f.file = true; if (e.multiple) f.multiple = true; }
    if (secret(e, label)) { f.secret = true; if (e.value) f.filled = true; }
    else if (k === 'menu') { const o = e.selectedOptions; f.value = o ? cut(Array.from(o).map((x) => flat(x.text)).join(', '), 80) : ''; f.options = e.options.length; }
    else if (/field|area$|slider/.test(k) && k !== 'area' && k !== 'file field') { const v = flat('value' in e ? e.value : e.innerText); if (v) f.value = cut(v, 120); }
    if (/^(checkbox|choice|switch|option|tab)$/.test(k)) { const a = e.getAttribute('aria-checked') || e.getAttribute('aria-selected'); f.on = 'checked' in e ? !!e.checked : a === 'true'; }
    if (e.getAttribute('aria-expanded')) f.open = e.getAttribute('aria-expanded') === 'true';
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') f.off = true;
    if (k === 'link') f.href = String(e.href || '');
    const form = e.form || (e.closest && e.closest('form'));
    if (form) f.form = (form.getAttribute('method') || '').toLowerCase() === 'post' || form.querySelector('input[type=password]') ? 'post' : form.getAttribute('role') === 'search' || form.querySelector('input[type=search],[role=searchbox]') || (form.getAttribute('action') !== null && !form.hasAttribute('onsubmit')) ? 'get' : 'post';
    const sends = f.form === 'post' && (k === 'button') && (e.type === 'submit' || e.type === 'image');
    if (/^(button|link|menu item|area|option)$/.test(k) && (sends || RISKY.test(label))) f.risky = true;
    return f;
  };
  const number = (e, box) => { let id = ids.get(e); if (!id) { id = box.next++; ids.set(e, id); els.set(id, new WeakRef(e)); } return id; };
  const say = (f) => '[' + f.id + ' ' + f.kind + ' ' + JSON.stringify(f.label) + (f.secret ? (f.filled ? ' filled in' : ' empty') + ', only the person types here' : f.value ? ' = ' + JSON.stringify(f.value) : '') + (f.options ? ' of ' + f.options : '') + (f.on === true ? ' on' : f.on === false && /checkbox|choice|switch/.test(f.kind) ? ' off' : '') + (f.open === true ? ' open' : f.open === false ? ' closed' : '') + (f.off ? ' disabled' : '') + ']';

  const read = (next) => {
    const box = { next }, out = [], list = [];
    let size = 0, dim = 0;
    const put = (s) => { if (size < 400000) { out.push(s); size += s.length; } };
    const walk = (n) => {
      if (n.nodeType === 3) { if (!dim && n.data.trim()) put(n.data.replace(/\\s+/g, ' ')); else if (!dim && n.data) put(' '); return; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName)) return;
      const st = getComputedStyle(n);
      if (st.display === 'none') return;
      if (n.tagName === 'BR') return put('\\n');
      if (n.tagName === 'IFRAME' || n.tagName === 'FRAME') { const r = n.getBoundingClientRect(); const f = frames.get(n); if (f && r.width > 4 && r.height > 4 && st.visibility !== 'hidden') put('\\n\\u0001' + f + '\\u0001\\n'); return; }
      const hid = st.opacity === '0' || st.visibility === 'hidden' || st.visibility === 'collapse' || parseFloat(st.fontSize) < 2;
      const back = st.visibility === 'visible' && st.opacity !== '0' && dim && getComputedStyle(parent(n) || n).visibility === 'hidden';
      const was = dim; if (hid) dim = 1; else if (back) dim = 0;
      const k = kind(n, st);
      const r = k ? n.getBoundingClientRect() : null;
      // A box ticked through its label is often drawn by the page and see-through itself: it is still the control.
      const there = k && (r.width > 0 && r.height > 0 || st.display === 'contents') && st.visibility !== 'hidden' && (!dim || n.tagName === 'INPUT');
      const block = !/^(inline|contents|ruby)/.test(st.display);
      const cell = st.display === 'table-cell';
      const head = /^H[1-6]$/.test(n.tagName) ? '#'.repeat(+n.tagName[1]) + ' ' : '';
      if (block && !cell) put('\\n' + head); else if (cell) put(' | ');
      if (n.tagName === 'LI') put('- ');
      if (there) {
        number(n, box);
        const f = facts(n, k); list.push(f); put(' ' + say(f) + ' ');
        // A whole card that can be pressed: what is inside it still matters.
        if ((k === 'area' || k === 'text area' && !n.isContentEditable) && n.tagName !== 'TEXTAREA') for (const c of kids(n)) walk(c);
      } else if (n.tagName === 'IMG' || n.tagName === 'svg') { const a = flat(n.getAttribute('alt') || n.getAttribute('aria-label')); if (a && !dim) put(' (picture: ' + cut(a, 160) + ') '); }
      else for (const c of kids(n)) walk(c);
      if (block && !cell) put('\\n');
      dim = was;
    };
    if (document.body) walk(document.body);
    const text = out.join('').replace(/[ \\t]+/g, ' ').replace(/ ?\\n ?/g, '\\n').split('\\n').filter((l) => /[^\\s|#-]/.test(l)).join('\\n');
    const d = document.scrollingElement || document.documentElement;
    return { url: location.href, title: document.title, text, elements: list, next: box.next, scroll: { y: Math.round(d.scrollTop), page: d.scrollHeight, view: innerHeight }, signIn: list.some((f) => f.kind === 'password field'), robot: /^just a moment|^attention required/i.test(document.title) || !!document.querySelector('#challenge-form,#challenge-running,[name=cf-turnstile-response]') || /recaptcha|hcaptcha|turnstile|challenges\\.cloudflare|arkoselabs|datadome/i.test(Array.from(document.querySelectorAll('iframe[src]')).filter((f) => { const r = f.getBoundingClientRect(); return r.width > 40 && r.height > 40; }).map((f) => f.src).join(' ')) };
  };

  const get = (id) => { const w = els.get(id), e = w && w.deref(); return e && e.isConnected ? e : null; };
  const under = (x, y) => { let e = document.elementFromPoint(x, y); while (e && e.shadowRoot) { const i = e.shadowRoot.elementFromPoint(x, y); if (!i || i === e) break; e = i; } return e; };
  const place = (id) => {
    const e = get(id); if (!e) return null;
    const st = getComputedStyle(e), k = kind(e, st) || 'area';
    let r = e.getBoundingClientRect();
    if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) { e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); }
    const rs = Array.from(e.getClientRects()).filter((q) => q.width > 0 && q.height > 0);
    r = rs[0] || e.getBoundingClientRect();
    const spots = [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]].map(([a, b]) => [r.left + r.width * a, r.top + r.height * b]).filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
    let over = null;
    for (const [x, y] of spots) {
      const h = under(x, y);
      if (h && (holds(e, h) || holds(h, e) && h.tagName === 'LABEL' || h.tagName === 'LABEL' && h.control === e)) return { x, y, ...facts(e, k) };
      if (h && !over) over = h;
    }
    const c = spots[0];
    return { x: c ? c[0] : -1, y: c ? c[1] : -1, ...facts(e, k), ...(over ? { covered: cut(over.tagName.toLowerCase() + ' ' + JSON.stringify(flat(over.innerText).slice(0, 60)), 90) } : {}) };
  };
  globalThis.__vara = {
    read, place,
    what: (id) => { const e = get(id); return e ? facts(e, kind(e, getComputedStyle(e)) || 'area') : null; },
    node: (id) => get(id),
    /** Which frame a frame element shows: VARA tells it, the page cannot. */
    frame: (e, name) => { frames.set(e, name); const r = e.getBoundingClientRect(), s = getComputedStyle(e); return { x: r.left + e.clientLeft + (parseFloat(s.paddingLeft) || 0), y: r.top + e.clientTop + (parseFloat(s.paddingTop) || 0), seen: r.width > 4 && r.height > 4 }; },
    focus: (id, clear) => { const e = get(id); if (!e) return false; e.focus(); if (clear) { if (e.select) e.select(); else { const s = getSelection(), g = document.createRange(); g.selectNodeContents(e); s.removeAllRanges(); s.addRange(g); } } return true; },
    options: (id) => { const e = get(id); return e && e.options ? Array.from(e.options).slice(0, 400).map((o, i) => ({ n: i, text: cut(flat(o.text), 100), on: o.selected, off: o.disabled })) : null; },
    pick: (id, want) => {
      const e = get(id); if (!e || !e.options) return null;
      const all = Array.from(e.options), w = want.map((s) => flat(s).toLowerCase());
      const hit = w.map((s) => all.find((o) => flat(o.text).toLowerCase() === s || String(o.value).toLowerCase() === s) || all.find((o) => flat(o.text).toLowerCase().includes(s)));
      if (hit.some((h) => !h)) return { missing: want[hit.findIndex((h) => !h)], options: all.slice(0, 40).map((o) => cut(flat(o.text), 60)) };
      if (e.multiple) for (const o of all) o.selected = hit.includes(o); else e.selectedIndex = all.indexOf(hit[0]);
      e.dispatchEvent(new Event('input', { bubbles: true, composed: true })); e.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return { ok: true };
    },
    choose: (id, n) => { const e = get(id); if (!e || !e.options || !e.options[n]) return false; e.selectedIndex = n; e.dispatchEvent(new Event('input', { bubbles: true, composed: true })); e.dispatchEvent(new Event('change', { bubbles: true, composed: true })); return true; },
    /** A menu under a point, numbered so that it can be shown and answered outside the page. */
    menuAt: (x, y, next) => { const e = under(x, y); if (!e || e.tagName !== 'SELECT' || e.disabled || e.size > 1 || e.multiple) return null; const box = { next }; return { id: number(e, box), next: box.next }; },
    /** The control at a point of a picture of the page. */
    hit: (x, y, next) => { let e = under(x, y); for (; e; e = parent(e)) { const k = e.tagName === 'BODY' ? '' : kind(e, getComputedStyle(e)); if (k) { const box = { next }; number(e, box); return { next: box.next, control: facts(e, k) }; } } return null; },
    /** What of the page is in the picture: a phone page without a width of its own is laid out wide and shown small. */
    view: () => { const v = globalThis.visualViewport; return v ? { w: v.width, h: v.height, x: v.offsetLeft, y: v.offsetTop } : { w: innerWidth, h: innerHeight, x: 0, y: 0 }; },
    scroll: (id, dx, dy) => { let e = id ? get(id) : null; if (id && !e) return false; for (; e; e = parent(e)) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (e.scrollHeight > e.clientHeight + 4 || e.scrollWidth > e.clientWidth + 4)) break; } (e || document.scrollingElement || document.documentElement).scrollBy({ left: dx * innerWidth, top: dy * innerHeight, behavior: 'instant' }); return true; },
    selected: () => { const a = document.activeElement; if (a && 'selectionStart' in a && a.type !== 'password') try { return a.value.slice(a.selectionStart, a.selectionEnd); } catch (_) {} return String(getSelection() || ''); },
    /** Resolves when the page stops changing for \`still\` ms, or after \`most\`. */
    quiet: (still, most) => new Promise((done) => { let t = setTimeout(end, still); const o = new MutationObserver(() => { clearTimeout(t); t = setTimeout(end, still); }); const m = setTimeout(end, most); function end() { o.disconnect(); clearTimeout(t); clearTimeout(m); done(true); } o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); }),
  };
  return true;
})()`

/** One control as the page shows it now. */
export interface PageElement {
  id: number
  kind: string
  label: string
  value?: string
  href?: string
  options?: number
  on?: boolean
  open?: boolean
  off?: boolean
  file?: boolean
  multiple?: boolean
  /** Passwords, codes, card numbers: the person types them, and what is in them is never read. */
  secret?: boolean
  filled?: boolean
  /** Pressing it sends, buys, deletes: a person says yes first. */
  risky?: boolean
  form?: 'get' | 'post'
}

export interface PageRead {
  url: string
  title: string
  text: string
  elements: PageElement[]
  next: number
  scroll: { y: number; page: number; view: number }
  /** A password is asked for on this page. */
  signIn: boolean
  /** A "prove you are human" check is on this page. */
  robot: boolean
}
