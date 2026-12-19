/**
 * Something that moves through a post paragraph by paragraph.
 * The reader controls (prev, play, next) and the highlight only talk to this
 * interface, so recorded narration can replace the timer later: an
 * AudioNarrator would play clip i and call onParagraph(i + 1) when it ends.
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
  /** Playback stopped by itself at the end of the post. */
  onEnd(): void;
}

/** Advances at reading speed: a short pause plus ~250 words a minute. */
export class TimedNarrator implements Narrator {
  playing = false;
  private timer = 0;
  private at = 0;

  constructor(private paragraphs: HTMLElement[], private events: NarratorEvents) {}

  play(i: number) {
    this.playing = true;
    this.at = i;
    this.schedule();
  }

  stop() {
    this.playing = false;
    clearTimeout(this.timer);
  }

  private schedule() {
    clearTimeout(this.timer);
    const words = (this.paragraphs[this.at]?.textContent ?? "").split(/\s+/).filter(Boolean).length;
    this.timer = window.setTimeout(() => {
      if (this.at >= this.paragraphs.length - 1) {
        this.stop();
        this.events.onEnd();
        return;
      }
      this.at++;
      this.events.onParagraph(this.at);
      this.schedule();
    }, 900 + words * 240);
  }
}
