"""
Record narration for a post as one continuous audio file, with word timings.

    npm run dev                                  # in another terminal
    .venv/Scripts/python scripts/narrate.py ni-no-kuni              # Kokoro (default)
    python scripts/narrate.py ni-no-kuni --engine underdog --model-dir ../underdog-woof

Reads the post from the dev server (so drafts work), voices each paragraph,
joins them, and writes:

    public/narration/<slug>.mp3    the whole post (or .wav if ffmpeg isn't installed)
    public/narration/<slug>.json   where each paragraph starts, text hashes, word start times

Each paragraph's clip is also kept in .narration-cache/ (not committed), so
after an edit only the changed paragraphs are voiced again before rejoining.

Word timings: Kokoro reports when each word starts, so they're exact.
Underdog doesn't, so its words are spread across each sentence by length.

--fake writes soft beeps instead of speech, for testing without the model.
"""

import argparse, json, math, os, re, shutil, struct, subprocess, sys, urllib.request, wave
from html.parser import HTMLParser

RATE = 24000
GAP = 0.18  # silence between sentences voiced separately (Underdog, fake)
LEAD = 0.04  # before the first word of a paragraph
TRIM_BEFORE = 0.03  # Kokoro: keep this much before the first word of a chunk
TRIM_AFTER = 0.12  # and this much after the last
PARA_GAP = 0.35  # silence between paragraphs in the joined file


class Paragraphs(HTMLParser):
    """Collects the text of the same paragraphs src/scripts/reader.ts reads:
    p and li inside .prose, skipping figures and anything nested in an li."""

    VOID = {"br", "img", "hr", "input", "meta", "link", "source", "wbr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.out, self.current = [], [], None

    def handle_starttag(self, tag, attrs):
        if tag in self.VOID:
            return
        cls = (dict(attrs).get("class") or "").split()
        in_prose = any(c for t, c in self.stack if "prose" in c) or "prose" in cls
        in_skip = any(t in ("figure", "li") for t, _ in self.stack)
        if tag in ("p", "li") and in_prose and not in_skip and self.current is None:
            self.current = [len(self.stack), []]
        self.stack.append((tag, cls))

    def handle_endtag(self, tag):
        if tag in self.VOID:
            return
        while self.stack:
            t, _ = self.stack.pop()
            if self.current and len(self.stack) == self.current[0]:
                self.out.append("".join(self.current[1]))
                self.current = None
            if t == tag:
                break

    def handle_data(self, data):
        if self.current:
            self.current[1].append(data)


def fetch_page(base, path):
    """The dev server may listen on IPv6 only, so try localhost both ways."""
    bases = [base]
    if "//localhost" in base:
        bases += [base.replace("//localhost", "//[::1]"), base.replace("//localhost", "//127.0.0.1")]
    for i, b in enumerate(bases):
        try:
            return urllib.request.urlopen(b + path, timeout=30).read().decode("utf-8")
        except OSError:
            if i == len(bases) - 1:
                raise


def text_hash(words):
    """Same as textHash() in src/scripts/narrator.ts."""
    h = 5381
    units = " ".join(words).encode("utf-16-le")
    for i in range(0, len(units), 2):
        h = ((h * 33) ^ int.from_bytes(units[i : i + 2], "little")) & 0xFFFFFFFF
    digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    while True:
        h, r = divmod(h, 36)
        out = digits[r] + out
        if h == 0:
            return out


def sentences(words):
    """Groups the paragraph's words into sentences, keeping every word."""
    out, cur = [], []
    for w in words:
        cur.append(w)
        if re.search(r"[.!?…]+[\"')\]]*$", w):
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


def spread(words, dur):
    """Word starts spread over a clip by word length (+1 for the space)."""
    weights = [len(w) + 1 for w in words]
    total, acc, out = sum(weights), 0, []
    for w in weights:
        out.append(dur * acc / total)
        acc += w
    return out


def kokoro_engine(voice, speed):
    import numpy as np
    from kokoro import KPipeline

    pipe = KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M")

    def say(words):
        audio, groups, offset = [], [], 0.0
        for r in pipe(" ".join(words), voice=voice, speed=speed, split_pattern=None):
            a = r.audio.numpy() if hasattr(r.audio, "numpy") else np.asarray(r.audio)
            a = a.astype("float32")
            # Kokoro pads each chunk with silence; cut it to just before the
            # first word and just after the last one.
            starts = [t.start_ts for t in r.tokens if t.start_ts is not None]
            ends = [t.end_ts for t in r.tokens if t.end_ts is not None]
            cut0 = max(0.0, min(starts) - TRIM_BEFORE) if starts else 0.0
            cut1 = min(len(a) / RATE, max(ends) + TRIM_AFTER) if ends else len(a) / RATE
            a = a[int(cut0 * RATE) : int(cut1 * RATE)]
            # Tokens split off punctuation; regroup them by whitespace into words.
            group = None
            for t in r.tokens:
                if group is None:
                    group = {"text": "", "start": None}
                group["text"] += t.text
                if group["start"] is None and t.start_ts is not None:
                    group["start"] = offset + max(0.0, t.start_ts - cut0)
                if t.whitespace:
                    groups.append(group)
                    group = None
            if group:
                groups.append(group)
            audio.append(a)
            offset += len(a) / RATE
        clip = np.concatenate(audio) if audio else np.zeros(1, "float32")
        dur = len(clip) / RATE
        if len(groups) == len(words) and all(g["start"] is not None for g in groups):
            return clip, [g["start"] for g in groups]
        return clip, spread(words, dur)  # numbers read out as several words, etc.

    return say


def fake_voice(text):
    import numpy as np

    parts = []
    for w in text.split():
        n = int(RATE * (0.08 + 0.035 * len(w)))
        t = np.arange(n) / RATE
        tone = 0.12 * np.sin(2 * math.pi * (300 + 20 * (len(w) % 7)) * t) * np.hanning(n)
        parts += [tone, np.zeros(int(RATE * 0.06))]
    return np.concatenate(parts).astype("float32")


def save_wav(path, audio):
    import numpy as np

    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    with wave.open(path, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(pcm)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("slug")
    ap.add_argument("--engine", default="kokoro", choices=["kokoro", "underdog", "fake"])
    ap.add_argument("--voice", help="kokoro: am_michael (default), af_heart, bm_george... underdog: juno or mira")
    ap.add_argument("--speed", type=float, default=1.0, help="kokoro only")
    ap.add_argument("--url", default="http://localhost:4321")
    ap.add_argument("--model-dir", default="../underdog-woof", help="folder with the underdog_woof package")
    ap.add_argument("--fake", action="store_true", help="same as --engine fake")
    ap.add_argument("--force", action="store_true", help="record every paragraph again")
    args = ap.parse_args()

    import numpy as np

    html = fetch_page(args.url, f"/words/{args.slug}")
    parser = Paragraphs()
    parser.feed(html)
    paras = [p.split() for p in parser.out]
    if not paras:
        sys.exit("No paragraphs found. Is `npm run dev` running?")

    engine = "fake" if args.fake else args.engine
    if engine == "fake":
        voice, credit = "fake", "Test beeps"
        say = lambda words: (lambda a: (a, spread(words, len(a) / RATE)))(fake_voice(" ".join(words)))
    elif engine == "kokoro":
        name = args.voice or "am_michael"
        say = kokoro_engine(name, args.speed)
        voice = f"kokoro:{name}:{args.speed}"
        credit = f"{name.split('_', 1)[-1].capitalize()}, a voice from Kokoro"
    else:
        sys.path.insert(0, os.path.abspath(args.model_dir))
        from underdog_woof import Woof

        name = args.voice or "juno"
        tts = Woof(voice=name)
        say = lambda words: (lambda a: (a, spread(words, len(a) / RATE)))(np.asarray(tts(" ".join(words), seed=0), "float32"))
        voice = f"underdog:{name}"
        credit = f"{name.capitalize()}, a voice from Underdog-Woof by Loyal AI (CC BY-NC 4.0)"

    key = re.sub(r"[^\w.-]+", "_", voice)
    cache = os.path.join(".narration-cache", args.slug, key)
    os.makedirs(cache, exist_ok=True)
    os.makedirs(os.path.join("public", "narration"), exist_ok=True)
    if args.force:
        for f in os.listdir(cache):
            os.remove(os.path.join(cache, f))

    clips = []  # (audio, word starts within the clip, hash)
    for i, words in enumerate(paras):
        h = text_hash(words)
        wav, meta = os.path.join(cache, f"{h}.wav"), os.path.join(cache, f"{h}.json")
        if os.path.exists(wav) and os.path.exists(meta):
            with wave.open(wav) as f:
                audio = np.frombuffer(f.readframes(f.getnframes()), "<i2").astype("float32") / 32767
            clips.append((audio, json.load(open(meta))["words"], h))
            print(f"{i + 1}/{len(paras)} unchanged")
            continue
        chunks, starts, t = [np.zeros(int(RATE * LEAD), "float32")], [], LEAD
        # Kokoro voices a whole paragraph at once, so it paces the sentences
        # itself; the others go sentence by sentence.
        for sent in [words] if engine == "kokoro" else sentences(words):
            audio, rel = say(sent)
            dur = len(audio) / RATE
            starts += [round(t + r, 3) for r in rel]
            gap = 0.0 if engine == "kokoro" else GAP
            chunks += [audio, np.zeros(int(RATE * gap), "float32")]
            t += dur + gap
        audio = np.concatenate(chunks)
        save_wav(wav, audio)
        json.dump({"words": starts}, open(meta, "w"))
        clips.append((audio, starts, h))
        print(f"{i + 1}/{len(paras)} recorded ({t:.1f}s)")

    # Join the paragraphs into one file and note where each one starts.
    gap = np.zeros(int(RATE * PARA_GAP), "float32")
    parts, entries, t = [], [], 0.0
    for audio, words, h in clips:
        entries.append({"start": round(t, 3), "hash": h, "words": [round(t + w, 3) for w in words]})
        parts += [audio, gap]
        t += (len(audio) + len(gap)) / RATE
    ffmpeg = shutil.which("ffmpeg")
    ext = "mp3" if ffmpeg else "wav"
    base = os.path.join("public", "narration", args.slug)
    save_wav(base + ".wav", np.concatenate(parts))
    if ffmpeg:
        subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", base + ".wav", "-ac", "1", "-b:a", "64k", base + ".mp3"], check=True)
        os.remove(base + ".wav")
    elif os.path.exists(base + ".mp3"):
        os.remove(base + ".mp3")

    # Clean up the old one-file-per-paragraph layout and unused cached clips.
    shutil.rmtree(base, ignore_errors=True)
    keep = {f"{h}.{x}" for _, _, h in clips for x in ("wav", "json")}
    for f in os.listdir(cache):
        if f not in keep:
            os.remove(os.path.join(cache, f))

    with open(base + ".json", "w", encoding="utf-8") as f:
        json.dump({"voice": voice, "credit": credit, "src": f"/narration/{args.slug}.{ext}", "paragraphs": entries}, f, indent=1)
    print(f"Wrote {base}.{ext} ({t / 60:.1f} min) and {base}.json.")

if __name__ == "__main__":
    main()
