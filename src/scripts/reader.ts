import { TimedNarrator, AudioNarrator, SpeechNarrator, type Narrator, type NarratorEvents, type NarrationManifest } from "./narrator";

/**
 * Works on any post: every paragraph or list item in .prose is a stop.
 * The current one turns dark, the rest stay gray. Text inside a
 * <figure> (like the health bars panel) is skipped.
 *
 * Events for effects:
 * - document "reader:paragraph" { index, el } when the current paragraph changes.
 * - "fx:reach" on each [data-fx] or [data-reach] element when the reader reaches it: as its
 *   line crosses the reading line while scrolling, or as the narrator says it.
 */
const article = document.querySelector<HTMLElement>(".prose");
if (article) {
  const $ = (id: string) => document.getElementById(id)!;
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const ps = [...article.querySelectorAll<HTMLElement>("p, li")].filter(
    (el) => !el.closest("figure") && !el.parentElement?.closest("li"),
  );
  const prog = $("prog"), play = $("play"), icon = $("icon");
  const PLAY = "M6 4l14 8-14 8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
  let at = -1, locked = false;

  ps.forEach((p) => p.classList.add("t"));
  article.classList.add("reading");
  $("controls").hidden = false;

  // Each effect knows its paragraph and the index of its first word there.
  const fxs = [...article.querySelectorAll<HTMLElement>("[data-fx], [data-reach]")].flatMap((el) => {
    const p = ps.findIndex((q) => q.contains(el));
    if (p < 0) return [];
    const r = document.createRange();
    r.setStart(ps[p], 0);
    r.setEndBefore(el);
    const before = r.toString();
    const n = before.split(/\s+/).filter(Boolean).length;
    return [{ el, p, w: /\S$/.test(before) ? Math.max(0, n - 1) : n, below: true }];
  });
  const reach = (el: HTMLElement) => el.dispatchEvent(new CustomEvent("fx:reach"));

  const mark = (i: number) => {
    if (i === at) return;
    at = i;
    ps.forEach((p, k) => p.classList.toggle("on", k === i));
    document.dispatchEvent(new CustomEvent("reader:paragraph", { detail: { index: i, el: ps[i] } }));
  };

  const go = (i: number) => {
    i = Math.max(0, Math.min(ps.length - 1, i));
    locked = true;
    mark(i);
    const r = ps[i].getBoundingClientRect();
    scrollTo({ top: scrollY + r.top - Math.max(90, (innerHeight - r.height) / 2), behavior: calm ? "auto" : "smooth" });
  };

  // While play is running, everything clickable in the post is locked and
  // styled as plain text, so nothing can interrupt or change the reading.
  const lockable = [...article.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")];
  const guide = (on: boolean) => {
    article.classList.toggle("guided", on);
    for (const el of lockable) {
      if ("disabled" in el) {
        if (on) { el.dataset.wasDisabled = String((el as HTMLButtonElement).disabled); (el as HTMLButtonElement).disabled = true; }
        else if (el.dataset.wasDisabled) { (el as HTMLButtonElement).disabled = el.dataset.wasDisabled === "true"; delete el.dataset.wasDisabled; }
      } else if (on) {
        el.dataset.tabindex = el.getAttribute("tabindex") ?? "";
        el.setAttribute("tabindex", "-1");
        el.setAttribute("aria-disabled", "true");
      } else if (el.dataset.tabindex !== undefined) {
        if (el.dataset.tabindex) el.setAttribute("tabindex", el.dataset.tabindex); else el.removeAttribute("tabindex");
        el.removeAttribute("aria-disabled");
        delete el.dataset.tabindex;
      }
    }
  };

  const setIcon = (playing: boolean) => {
    guide(playing);
    icon.setAttribute("d", playing ? PAUSE : PLAY);
    play.setAttribute("aria-label", playing ? "Pause" : "Play");
  };

  const events: NarratorEvents = {
    onParagraph: go,
    onWord: (i, w) => fxs.forEach((f) => f.p === i && f.w === w && reach(f.el)),
    onEnd: () => setIcon(false),
  };
  // Recorded narration > the browser's own voice > silent reading at reading speed.
  let narrator: Narrator = SpeechNarrator.available() ? new SpeechNarrator(ps, events) : new TimedNarrator(ps, events);
  const stop = () => { narrator.stop(); setIcon(false); };

  // Recorded narration, if this post has it, replaces the timer.
  const src = article.dataset.narration;
  if (src)
    fetch(src)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((m: NarrationManifest) => {
        if (m.paragraphs.length !== ps.length)
          return console.warn(`[narration] ${m.paragraphs.length} clips for ${ps.length} paragraphs. Using the timer.`);
        if (!narrator.playing) narrator = new AudioNarrator(m, ps, events);
        play.dataset.voice = m.voice;
      })
      .catch((e) => console.warn("[narration] not loaded:", e));

  const readingLine = (q: number) => innerHeight * (0.3 + 0.3 * q);

  const onScroll = () => {
    const e = document.documentElement, max = e.scrollHeight - innerHeight;
    const q = max > 0 ? Math.min(1, scrollY / max) : 0;
    prog.style.transform = `scaleX(${q})`;
    const y = readingLine(q);
    // While scrolling by hand, an effect plays when its line passes the reading line.
    for (const f of fxs) {
      const below = f.el.getBoundingClientRect().top > y;
      if (f.below && !below && !narrator.playing) reach(f.el);
      f.below = below;
    }
    if (locked) return;
    let best = 0, bd = Infinity;
    ps.forEach((p, i) => {
      const r = p.getBoundingClientRect();
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bd) { bd = d; best = i; }
    });
    mark(best);
  };

  play.addEventListener("click", () => {
    if (narrator.playing) return stop();
    setIcon(true);
    go(Math.max(0, at));
    narrator.play(at);
  });
  $("next").addEventListener("click", () => { go(at + 1); if (narrator.playing) narrator.play(at); });
  $("prev").addEventListener("click", () => { go(at - 1); if (narrator.playing) narrator.play(at); });

  // Any scrolling by the reader hands control back to them.
  const take = () => { locked = false; if (narrator.playing) stop(); };
  addEventListener("wheel", take, { passive: true });
  addEventListener("touchmove", take, { passive: true });
  addEventListener("keydown", (e) => { if (/^(Arrow(Up|Down)|Page|Home|End| )/.test(e.key) && !(e.target as HTMLElement).closest("button")) take(); });
  addEventListener("pointerdown", (e) => { if (e.target === document.documentElement) take(); });
  addEventListener("pagehide", () => narrator.stop()); // don't keep talking after you leave
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  // First pass records where everything is without playing anything.
  for (const f of fxs) f.below = f.el.getBoundingClientRect().top > readingLine(0);
  onScroll();
}
