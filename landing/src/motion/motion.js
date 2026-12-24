/**
 * Motion runtime. No dependencies, one observer and one scroll loop per page.
 *
 *   initMotion()               start; returns a function that stops everything
 *   data-motion="rise"         enters once, when it is first seen
 *   data-motion-group          its data-motion children follow one another
 *   data-motion="count"        counts up to the number written in it
 *   data-scroll                gets --p, 0 → 1, while it crosses the screen
 *   data-scene                 pinned: --p over its whole length, and
 *                              data-active="n" when it has [data-step] children
 *   data-ambient               its loops pause while it is out of sight
 *
 * React: render <MotionRoot />. Plain HTML: <html data-motion-auto> and
 * motion.js loaded with type="module".
 */
const READY = "motion-ready";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)");

/** Wraps each word, leaving spaces, links and emphasis where they were. */
function splitWords(el, masked) {
  if (el.dataset.motionSplit) return;
  el.dataset.motionSplit = "1";
  const texts = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) texts.push(walk.currentNode);
  let i = 0;
  for (const node of texts) {
    const parts = document.createDocumentFragment();
    for (const piece of node.data.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) { parts.append(piece); continue; }
      const word = document.createElement("span");
      word.className = "motion-word";
      word.style.setProperty("--i", String(i++));
      if (masked) {
        const inner = document.createElement("span");
        inner.textContent = piece;
        word.append(inner);
      } else word.textContent = piece;
      parts.append(word);
    }
    node.replaceWith(parts);
  }
}

/** Words that share a baseline leave together. */
function numberLines(el) {
  let line = -1;
  let top = null;
  for (const word of el.querySelectorAll(".motion-word")) {
    if (top === null || Math.abs(word.offsetTop - top) > word.offsetHeight / 2) { line += 1; top = word.offsetTop; }
    word.style.setProperty("--line", String(line));
  }
}

const EASTERN = /[٠-٩]/;
/** "1,240+", "98.5%", "١٬٢٤٠": the first number in the text, and how it is written. */
function readNumber(text) {
  const latin = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٬/g, ",").replace(/٫/g, ".");
  const m = /\d[\d,]*(?:\.\d+)?/.exec(latin);
  if (!m) return null;
  const decimals = (m[0].split(".")[1] ?? "").length;
  const format = new Intl.NumberFormat(EASTERN.test(text) ? "ar-EG" : "en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: m[0].includes(",") });
  return { value: Number(m[0].replace(/,/g, "")), before: text.slice(0, m.index), after: text.slice(m.index + m[0].length), format };
}

function count(el, live) {
  const final = el.textContent ?? "";
  const n = readNumber(final);
  if (!n || !Number.isFinite(n.value)) return;
  // Screen readers get the result, not the counting; the box keeps its width.
  el.setAttribute("aria-label", final.trim());
  el.style.minWidth = `${el.getBoundingClientRect().width}px`;
  const ms = Math.min(1600, 700 + Math.log10(n.value + 1) * 200);
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms);
    el.textContent = t < 1 ? n.before + n.format.format(n.value * (1 - (1 - t) ** 4)) + n.after : final;
    if (t < 1 && live()) requestAnimationFrame(step);
    else { el.textContent = final; el.style.minWidth = ""; }
  };
  requestAnimationFrame(step);
}

/** Lights the step the scroll has reached. A list and its pictures are two
 *  sets of steps under two parents, and stay in time with each other. */
function markSteps(scene, p, all) {
  const sets = new Map();
  for (const step of scene.querySelectorAll("[data-step]")) {
    const set = sets.get(step.parentElement);
    if (set) set.push(step); else sets.set(step.parentElement, [step]);
  }
  for (const steps of sets.values()) {
    const active = Math.min(steps.length - 1, Math.floor(p * steps.length));
    scene.dataset.active = String(active);
    steps.forEach((step, i) => {
      step.classList.toggle("is-active", all || i === active);
      step.classList.toggle("is-past", !all && i < active);
    });
  }
}

export function initMotion(root = document) {
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) return () => {};
  const html = document.documentElement;
  window.__motion = true; // tells the head script's timeout that we made it
  // The inline head script hides before the first paint. Without it, what is
  // already on screen stays put: showing, hiding and showing again is a flicker.
  const prepared = html.classList.contains(READY);
  const still = reduced();
  const scrolled = new Set();
  const known = new WeakSet();
  let running = true;
  let frame = 0;

  const enter = (el) => {
    if (el.dataset.motion === "lines") numberLines(el);
    // One frame between the hidden state and the shown one, or nothing moves.
    requestAnimationFrame(() => {
      el.classList.add("is-in");
      if (el.dataset.motion === "count" && !still.matches) count(el, () => running);
    });
  };
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting && e.boundingClientRect.top > 0) continue;
      seen.unobserve(e.target); // also what was jumped over: it must not stay hidden
      enter(e.target);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.01 });
  const near = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.target.hasAttribute("data-ambient")) e.target.classList.toggle("is-away", !e.isIntersecting);
      if (!e.target.matches("[data-scroll], [data-scene]")) continue;
      if (e.isIntersecting) { scrolled.add(e.target); continue; }
      // A fast scroll can skip the last frame: it still ends where it should.
      if (scrolled.delete(e.target) && !still.matches) {
        const p = e.boundingClientRect.top > 0 ? 0 : 1;
        e.target.style.setProperty("--p", String(p));
        markSteps(e.target, p, false);
      }
    }
    schedule();
  }, { rootMargin: "20% 0px" });

  const measure = () => {
    frame = 0;
    const vh = window.innerHeight;
    // All reads first, then all writes: no layout inside the loop.
    const boxes = [...scrolled].map((el) => [el, el.getBoundingClientRect()]);
    for (const [el, box] of boxes) {
      const pinned = el.hasAttribute("data-scene");
      const distance = pinned ? box.height - vh : box.height + vh;
      const travelled = pinned ? -box.top : vh - box.top;
      const p = still.matches ? 1 : distance <= 0 ? 1 : Math.min(1, Math.max(0, travelled / distance));
      const value = p.toFixed(4);
      if (el.style.getPropertyValue("--p") === value) continue;
      el.style.setProperty("--p", value);
      markSteps(el, p, still.matches);
    }
  };
  const schedule = () => { if (!frame && running) frame = requestAnimationFrame(measure); };

  const adopt = (el) => {
    if (known.has(el)) return;
    known.add(el);
    if (el.matches("[data-scroll], [data-scene], [data-ambient]")) near.observe(el);
    if (!el.hasAttribute("data-motion")) return;
    const kind = el.dataset.motion;
    const group = el.parentElement?.closest("[data-motion-group]");
    if (group && !el.style.getPropertyValue("--i")) {
      // Past a dozen, waiting for the last one is waiting.
      const place = [...group.querySelectorAll("[data-motion]")].indexOf(el);
      el.style.setProperty("--i", String(Math.min(place, 12)));
    }
    if (kind === "words" || kind === "lines") splitWords(el, kind === "lines");
    const box = el.getBoundingClientRect();
    if (!prepared && box.top < window.innerHeight && box.bottom > 0) el.classList.add("is-in");
    else seen.observe(el);
  };
  const SELECTOR = "[data-motion], [data-scroll], [data-scene], [data-ambient]";
  const scan = (node) => {
    if (node instanceof Element && node.matches(SELECTOR)) adopt(node);
    node.querySelectorAll?.(SELECTOR).forEach(adopt);
  };

  scan(root);
  html.classList.add(READY);
  // Routes and lists that render later take part without another call.
  const added = new MutationObserver((records) => { for (const r of records) r.addedNodes.forEach((n) => n instanceof Element && scan(n)); });
  added.observe(root === document ? document.body : root, { childList: true, subtree: true });
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  schedule();

  return () => {
    running = false;
    cancelAnimationFrame(frame);
    seen.disconnect();
    near.disconnect();
    added.disconnect();
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    html.classList.remove(READY); // everything is visible again
  };
}

/** Changes the page inside a view transition where the browser has them. */
export function transitionTo(update) {
  if (!document.startViewTransition || reduced().matches) return Promise.resolve(update());
  return document.startViewTransition(update).finished;
}

if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-motion-auto")) initMotion();
