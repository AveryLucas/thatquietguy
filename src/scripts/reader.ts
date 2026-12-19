import { TimedNarrator, type Narrator } from "./narrator";

/**
 * Works on any post: every paragraph or list item in .prose is a stop.
 * The current one turns dark, the rest stay gray. Text inside a
 * <figure> (like the health bars panel) is skipped.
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
  let at = 0, locked = false;

  ps.forEach((p) => p.classList.add("t"));
  article.classList.add("reading");
  $("controls").hidden = false;

  const mark = (i: number) => {
    at = i;
    ps.forEach((p, k) => p.classList.toggle("on", k === i));
  };

  const go = (i: number) => {
    i = Math.max(0, Math.min(ps.length - 1, i));
    locked = true;
    mark(i);
    const r = ps[i].getBoundingClientRect();
    scrollTo({ top: scrollY + r.top - Math.max(90, (innerHeight - r.height) / 2), behavior: calm ? "auto" : "smooth" });
  };

  const setIcon = (playing: boolean) => {
    icon.setAttribute("d", playing ? PAUSE : PLAY);
    play.setAttribute("aria-label", playing ? "Pause" : "Play");
  };

  const narrator: Narrator = new TimedNarrator(ps, { onParagraph: go, onEnd: () => setIcon(false) });
  const stop = () => { narrator.stop(); setIcon(false); };

  const onScroll = () => {
    const e = document.documentElement, max = e.scrollHeight - innerHeight;
    const q = max > 0 ? Math.min(1, scrollY / max) : 0;
    prog.style.transform = `scaleX(${q})`;
    if (locked) return;
    // The reading line drifts down the screen as you near the end, so the last paragraphs can be reached.
    const y = innerHeight * (0.3 + 0.3 * q);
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
    go(at);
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
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();
}
