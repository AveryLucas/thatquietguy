/**
 * Something that moves through a post paragraph by paragraph, and word by
 * word inside each paragraph. The reader controls (prev, play, next), the
 * highlight and the word effects only talk to this interface.
 */
export interface Narrator {
  /** Start or restart at paragraph i. */
  play(i: number): void;
  stop(): void;
  readonly playing: boolean;
}

export interface NarratorEvents {
  /** The narrator moved on to paragraph i; highlight it and scroll to it. */
  onParagraph(i: number): void;
  /** The narrator reached word w (counted from 0) of paragraph i. */
  onWord(i: number, w: number): void;
  /** Playback stopped by itself at the end of the post. */
  onEnd(): void;
}

/** Words in a paragraph, split the same way everywhere. */
export const wordsOf = (el: Element) => (el.textContent ?? "").split(/\s+/).filter(Boolean);

const WORD_MS = 240; // ~250 words a minute
const PAUSE_MS = 900; // between paragraphs; half before the first word, half after the last

/** Advances at reading speed, with no audio. */
export class TimedNarrator implements Narrator {
  playing = false;
  private at = 0;
  private timer = 0;
  private ticker = 0;

  constructor(private paragraphs: HTMLElement[], private events: NarratorEvents) {}

  play(i: number) {
    this.stop();
    this.playing = true;
    this.at = i;
    this.run();
  }

  stop() {
    this.playing = false;
    clearTimeout(this.timer);
    clearInterval(this.ticker);
  }

  private run() {
    const i = this.at, n = wordsOf(this.paragraphs[i]).length, t0 = performance.now();
    let last = -1;
    clearInterval(this.ticker);
    this.ticker = window.setInterval(() => {
      const k = Math.min(n - 1, Math.floor((performance.now() - t0 - PAUSE_MS / 2) / WORD_MS));
      while (last < k) this.events.onWord(i, ++last);
    }, 50);
    this.timer = window.setTimeout(() => {
      clearInterval(this.ticker);
      if (i >= this.paragraphs.length - 1) {
        this.stop();
        this.events.onEnd();
        return;
      }
      this.at = i + 1;
      this.events.onParagraph(this.at);
      this.run();
    }, PAUSE_MS + n * WORD_MS);
  }
}

/**
 * Narration recorded ahead of time (see scripts/narrate.py). One clip per
 * paragraph, plus the time each word starts.
 */
export interface NarrationManifest {
  voice: string;
  paragraphs: { src: string; hash: string; words: number[] }[];
}

/** Same hash as scripts/narrate.py, so stale clips can be spotted. */
export function textHash(s: string) {
  let h = 5381;
  const text = s.split(/\s+/).filter(Boolean).join(" ");
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Plays the recorded clips and reports words from the audio's clock. */
export class AudioNarrator implements Narrator {
  playing = false;
  private at = 0;
  private frame = 0;
  private audio = new Audio();

  constructor(private manifest: NarrationManifest, private paragraphs: HTMLElement[], private events: NarratorEvents) {
    this.audio.preload = "auto";
    this.audio.addEventListener("ended", () => this.next());
    manifest.paragraphs.forEach((p, i) => {
      const el = paragraphs[i];
      if (el && p.hash !== textHash(el.textContent ?? ""))
        console.warn(`[narration] paragraph ${i + 1} changed since it was recorded. Run scripts/narrate.py again.`);
    });
  }

  play(i: number) {
    this.stop();
    this.playing = true;
    this.at = i;
    this.start();
  }

  stop() {
    this.playing = false;
    this.audio.pause();
    cancelAnimationFrame(this.frame);
  }

  private start() {
    const i = this.at, clip = this.manifest.paragraphs[i];
    const count = wordsOf(this.paragraphs[i]).length;
    // If the words were counted differently, map them proportionally.
    const scale = clip.words.length ? count / clip.words.length : 1;
    let last = -1;
    this.audio.src = clip.src;
    this.audio.currentTime = 0;
    this.audio.play().catch(() => this.stop());
    const tick = () => {
      const t = this.audio.currentTime;
      let k = -1;
      while (k + 1 < clip.words.length && clip.words[k + 1] <= t) k++;
      const w = Math.min(count - 1, Math.floor(k * scale));
      while (last < w) this.events.onWord(i, ++last);
      if (this.playing) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private next() {
    if (!this.playing) return;
    cancelAnimationFrame(this.frame);
    if (this.at >= this.paragraphs.length - 1) {
      this.stop();
      this.events.onEnd();
      return;
    }
    this.at++;
    this.events.onParagraph(this.at);
    this.start();
  }
}
