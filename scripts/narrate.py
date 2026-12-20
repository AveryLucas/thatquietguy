"""
Record narration for a post, one clip per paragraph, with word timings.

    npm run dev                                  # in another terminal
    python scripts/narrate.py ni-no-kuni --model-dir ../underdog-woof

Reads the post from the dev server (so drafts work), voices each paragraph
sentence by sentence with Underdog-Woof, and writes:

    public/narration/<slug>/<n>.mp3   (or .wav if ffmpeg isn't installed)
    public/narration/<slug>.json      clip paths, text hashes, word start times

Paragraphs whose text hasn't changed since the last run are reused, so after
an edit only the changed paragraphs are recorded again.

Word timings: sentence starts are exact; words inside a sentence are spread
by their length, which is close enough for word effects.

--fake writes soft beeps instead of speech, for testing without the model.
"""

import argparse, json, math, os, re, shutil, struct, subprocess, sys, urllib.request, wave
from html.parser import HTMLParser

RATE = 24000
GAP = 0.22  # seconds of silence between sentences
LEAD = 0.12  # before the first sentence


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
    ap.add_argument("--voice", default="juno", choices=["juno", "mira"])
    ap.add_argument("--url", default="http://localhost:4321")
    ap.add_argument("--model-dir", default="../underdog-woof", help="folder with the underdog_woof package")
    ap.add_argument("--fake", action="store_true", help="beeps instead of speech")
    ap.add_argument("--force", action="store_true", help="record every paragraph again")
    args = ap.parse_args()

    import numpy as np

    html = urllib.request.urlopen(f"{args.url}/words/{args.slug}").read().decode("utf-8")
    parser = Paragraphs()
    parser.feed(html)
    paras = [p.split() for p in parser.out]
    if not paras:
        sys.exit("No paragraphs found. Is `npm run dev` running?")

    if args.fake:
        voice, credit = "fake", "Test beeps"
    else:
        sys.path.insert(0, os.path.abspath(args.model_dir))
        from underdog_woof import Woof

        tts = Woof(voice=args.voice)
        voice = args.voice.capitalize()
        credit = f"{voice}, a voice from Underdog-Woof by Loyal AI (CC BY-NC 4.0)"

    out_dir = os.path.join("public", "narration", args.slug)
    manifest_path = os.path.join("public", "narration", f"{args.slug}.json")
    os.makedirs(out_dir, exist_ok=True)
    old = {}
    if os.path.exists(manifest_path) and not args.force:
        prev = json.load(open(manifest_path, encoding="utf-8"))
        if prev.get("voice") == voice:
            old = {p["hash"]: p for p in prev["paragraphs"]}
    ffmpeg = shutil.which("ffmpeg")
    ext = "mp3" if ffmpeg else "wav"
    entries = []

    for i, words in enumerate(paras):
        h = text_hash(words)
        src = f"/narration/{args.slug}/{i + 1}-{h}.{ext}"
        if h in old and os.path.exists("public" + old[h]["src"]):
            entries.append(old[h])
            print(f"{i + 1}/{len(paras)} unchanged")
            continue
        chunks, starts, t = [np.zeros(int(RATE * LEAD), "float32")], [], LEAD
        for sent in sentences(words):
            text = " ".join(sent)
            audio = fake_voice(text) if args.fake else np.asarray(tts(text, seed=0), "float32")
            dur = len(audio) / RATE
            # Spread the sentence's words over its clip by length (+1 for the space).
            weights = [len(w) + 1 for w in sent]
            total, acc = sum(weights), 0
            for w in weights:
                starts.append(round(t + dur * acc / total, 3))
                acc += w
            chunks += [audio, np.zeros(int(RATE * GAP), "float32")]
            t += dur + GAP
        wav_path = os.path.join(out_dir, f"{i + 1}-{h}.wav")
        save_wav(wav_path, np.concatenate(chunks))
        if ffmpeg:
            subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", wav_path, "-ac", "1", "-b:a", "64k", wav_path[:-3] + "mp3"], check=True)
            os.remove(wav_path)
        entries.append({"src": src, "hash": h, "words": starts})
        print(f"{i + 1}/{len(paras)} recorded ({t:.1f}s)")

    # Remove clips that no paragraph uses any more.
    keep = {os.path.basename(e["src"]) for e in entries}
    for f in os.listdir(out_dir):
        if f not in keep:
            os.remove(os.path.join(out_dir, f))

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump({"voice": voice, "credit": credit, "paragraphs": entries}, f, indent=1)
    print(f"Wrote {manifest_path} ({len(entries)} paragraphs, {ext}).")


if __name__ == "__main__":
    main()
