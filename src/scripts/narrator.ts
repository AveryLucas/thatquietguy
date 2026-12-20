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
  credit?: string;
  /** One audio file for the whole post. */
  src: string;
  /** Where each paragraph starts in the file, and when each of its words starts (seconds). */
  paragraphs: { start: number; hash: string; words: number[] }[];
}

/** Same hash as scripts/narrate.py, so stale clips can be spotted. */
export function textHash(s: string) {
  let h = 5381;
  const text = s.split(/\s+/).filter(Boolean).join(" ");
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * Plays the post's recording, one continuous file, and reports paragraphs and
 * words from the audio's clock. Jumping to a paragraph seeks within the file.
 */
export class AudioNarrator implements Narrator {
  playing = false;
  private at = 0;
  private last = -1; // last word reported in paragraph `at`
  private frame = 0;
  private audio = new Audio();

  constructor(private manifest: NarrationManifest, private paragraphs: HTMLElement[], private events: NarratorEvents) {
    this.audio.preload = "auto";
    this.audio.src = manifest.src;
    this.audio.addEventListener("ended", () => {
      if (!this.playing) return;
      this.check();
      this.stop();
      this.events.onEnd();
    });
    // Animation frames give smooth timing; timeupdate keeps words coming if frames pause.
    this.audio.addEventListener("timeupdate", () => this.check());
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
    this.last = -1;
    this.audio.currentTime = this.manifest.paragraphs[i].start;
    this.audio.play().catch(() => this.stop());
    const tick = () => {
      this.check();
      if (this.playing) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop() {
    this.playing = false;
    this.audio.pause();
    cancelAnimationFrame(this.frame);
  }

  private check() {
    if (!this.playing) return;
    const t = this.audio.currentTime, ps = this.manifest.paragraphs;
    // Moved into the next paragraph: finish this one's words, then follow.
    while (this.at + 1 < ps.length && ps[this.at + 1].start <= t) {
      this.emitUpTo(Infinity);
      this.at++;
      this.last = -1;
      this.events.onParagraph(this.at);
    }
    this.emitUpTo(t);
  }

  private emitUpTo(t: number) {
    const i = this.at, words = this.manifest.paragraphs[i].words;
    const count = wordsOf(this.paragraphs[i]).length;
    // If the words were counted differently, map them proportionally.
    const scale = words.length ? count / words.length : 1;
    let k = -1;
    while (k + 1 < words.length && words[k + 1] <= t) k++;
    const w = Math.min(count - 1, Math.floor(k * scale));
    while (this.last < w) this.events.onWord(i, ++this.last);
  }
}

/** Groups words into sentences, the same way scripts/narrate.py does. */
export function sentencesOf(words: string[]) {
  const out: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    cur.push(w);
    if (/[.!?…]+["')\]]*$/.test(w)) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Reads aloud with the browser's own voice, for posts with no recording.
 * Speaks a sentence at a time (some browsers cut long utterances short) and
 * follows the voice's word boundaries. Voices that don't report boundaries
 * fall back to an estimate.
 */
export class SpeechNarrator implements Narrator {
  playing = false;
  private at = 0;
  private run = 0; // bumps on stop, so callbacks from a cancelled utterance are ignored
  private estimate = 0;

  static available() {
    return typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
  }

  constructor(private paragraphs: HTMLElement[], private events: NarratorEvents) {
    speechSynthesis.getVoices(); // starts loading the voice list in some browsers
  }

  /** Prefers natural-sounding English voices, then on-device ones (they report word boundaries). */
  private voice() {
    const score = (v: SpeechSynthesisVoice) =>
      (/natural|neural|premium|enhanced/i.test(v.name) ? 4 : 0) + (v.localService ? 2 : 0) + (/^en[-_](US|GB)/i.test(v.lang) ? 1 : 0);
    return speechSynthesis
      .getVoices()
      .filter((v) => /^en([-_]|$)/i.test(v.lang))
      .sort((a, b) => score(b) - score(a))[0];
  }

  play(i: number) {
    this.stop();
    this.playing = true;
    this.at = i;
    this.speak();
  }

  stop() {
    this.playing = false;
    this.run++;
    clearInterval(this.estimate);
    speechSynthesis.cancel();
  }

  private speak() {
    const run = this.run, i = this.at;
    const sentences = sentencesOf(wordsOf(this.paragraphs[i]));
    const voice = this.voice();
    let base = 0, s = 0, last = -1;
    const emit = (w: number) => { while (last < w) this.events.onWord(i, ++last); };

    const next = () => {
      if (run !== this.run) return;
      clearInterval(this.estimate);
      if (s >= sentences.length) return this.advance();
      const words = sentences[s], text = words.join(" ");
      const offsets: number[] = [];
      words.reduce((o, w) => (offsets.push(o), o + w.length + 1), 0);
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? "en-US";
      let heard = false;
      u.onboundary = (e) => {
        if (run !== this.run || (e.name && e.name !== "word")) return;
        heard = true;
        let k = 0;
        while (k + 1 < offsets.length && offsets[k + 1] <= e.charIndex) k++;
        emit(base + k);
      };
      u.onstart = () => {
        const t0 = performance.now();
        // No boundaries after a moment: estimate at ~180 spoken words a minute.
        this.estimate = window.setInterval(() => {
          if (!heard && performance.now() - t0 > 600)
            emit(base + Math.min(words.length - 1, Math.floor((performance.now() - t0) / 330)));
        }, 80);
      };
      const done = () => {
        if (run !== this.run) return;
        emit(base + words.length - 1);
        base += words.length;
        s++;
        next();
      };
      u.onend = done;
      u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") done(); };
      speechSynthesis.speak(u);
    };
    next();
  }

  private advance() {
    if (this.at >= this.paragraphs.length - 1) {
      this.stop();
      this.events.onEnd();
      return;
    }
    this.at++;
    this.events.onParagraph(this.at);
    this.speak();
  }
}
