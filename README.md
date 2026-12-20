# That Quiet Guy

Source for [thatquietguy.com](https://www.thatquietguy.com): Astro with MDX, static output, plain CSS and small vanilla scripts.

```sh
npm install
npm run dev      # http://localhost:4321, drafts included
npm run build    # production build into dist/, drafts left out
npm run preview  # serve dist/
```

Node 24 (see `.nvmrc` and `engines` in `package.json`). `reference/preview.html` is the approved design. It is never built.

## Add a post

Create `src/content/posts/<slug>.mdx`. The file name is the URL: `ni-no-kuni.mdx` becomes `/words/ni-no-kuni`.

```mdx
---
title: "Ni no Kuni: Wrath of the White Witch Remastered"
headline: "Ni no Kuni: Wrath of the White Witch, *reviewed*."  # optional, *word* turns violet
type: Review          # Review, Devlog or Thoughts
date: 2026-12-19
excerpt: "One or two sentences for the homepage, RSS and link previews."
cover: bars           # optional: bars, clone or grind. Leave it out for a plain grey cover.
size: full            # optional: full (default) or half, its width on the homepage
draft: true           # drafts show in `npm run dev` only
---

Write paragraphs as normal Markdown.
```

The build fails if a field is missing or misspelled. Reading time is worked out from the text. The paragraph highlight, progress bar and play controls work on every post without extra markup. Leave a note for yourself with an MDX comment: `{/* like this */}`.

## Add an idea

Edit `src/data/ideas.yaml`. Each idea has a `title`, a `type` and an optional `cover`. Change `updated` by hand when you edit the list. That date shows on the homepage and the "Not written yet" page.

```yaml
updated: 2026-12-19
ideas:
  - title: Rebuilding the clone army in 7 days
    type: Devlog
    cover: clone
```

"Not written yet" is a half-width article on the homepage, placed by its `updated` date. Its tile types the titles of the ideas that aren't done.

## Homepage layout

The homepage is a two-column grid of everything, newest first. A `full` post takes a whole row. Two `half` articles next to each other share a row. A `half` article with no half partner beside it gets an interactive widget in the empty slot. The widgets aren't tied to any article: they're listed in `fillers` in `src/lib/home.ts` and used in that order, then repeat. Any cover name works as a widget; it's shown in its interactive `idea` mode.

## Cross one off

Add `post: <slug>` to the idea once the post is published:

```yaml
  - title: "Ni no Kuni: Wrath of the White Witch Remastered"
    type: Review
    cover: bars
    post: ni-no-kuni
```

The idea is crossed off and links to the post. While that post is still a draft, it is crossed off in dev only, so the live site never links to a missing page.

## Make a new cover

1. Add the name to `src/components/covers/names.ts`.
2. Create `src/components/covers/<Name>.astro`. It gets `mode` (`post` on the homepage inside a link, `idea` on the ideas page), plus `done`, `href` and `label`. Look at `Grind.astro` for a small example. Use a `<button>` only in `idea` mode, because in `post` mode the cover is already inside a link.
3. Register it in the `covers` map in `src/components/covers/Cover.astro`.

## Make an interactive component

Put it in `src/components/`, then pass it to `<Content components={{ … }} />` in `src/pages/words/[slug].astro` so every post can use it without importing it. `HealthBars.astro` and `Hit.astro` are the example:

```mdx
<HealthBars team={["Bulbasaur", "Benched", "Benched", "Benched"]}>

Torchic <Hit target="first">lands a critical blow</Hit>.

Now imagine <Hit target="all">your entire roster</Hit> took it too.

</HealthBars>
```

Each `<Hit>` lands on its own when the reader reaches it (scrolling past it, or the narrator saying it), and can still be clicked. While play is running, every button and link in the post is locked and `<Hit>` reads as plain text, so nothing interrupts the narration. Style your own components for this with `.guided` (it's on `.prose` during play). To make any element of your own react the same way, give it a `data-reach` attribute and listen for the `fx:reach` event on it.

Leave blank lines inside the wrapper so the text stays real paragraphs that the reader can highlight. Anything inside a `<figure>` is skipped by the highlight. Keep the text readable with JavaScript off: scripts should only add behaviour.

## Word effects and scenes

Wrap a word to give it an effect when the reader reaches it, either by scrolling (its line passes the reading line) or by narration (the voice says it):

```mdx
Torchic <Hit target="first">lands a <Fx effect="hit">critical</Fx> blow</Hit>.
```

Effects:

| Effect | What it does |
| --- | --- |
| `hit` | flashes red and gets knocked back |
| `shake` | a quick wobble |
| `glow` | a soft yellow halo |
| `rise` | a little hop |
| `stretch` | letters spread out, like a slow wind-up |
| `shout` | swells for a beat |
| `whisper` | goes quiet, then comes back |
| `freeze` | frosts over, then thaws |
| `strike` | a pink line drawn through, then wiped away |
| `wave` | letters ripple up one after another |
| `drop` | letters fall into place |
| `fire` | letters flicker through flame colours |
| `type` | letters appear one at a time |
| `scramble` | letters decode from random glyphs |
| `count` | a number counts up from zero (`2,400`, `10k`, `3.5`) |

Add one in `src/components/Fx.astro`: a `.fx-<name>.play` animation, plus its name in the `Effect` type (and in `letters` if it animates letter by letter).

Wrap paragraphs in a scene for a full-screen atmosphere behind the text while they're being read:

```mdx
<Scene effect="rain" strength={0.6}>

It had been raining for three days...

</Scene>
```

`strength` runs from 0 to 1. With reduced motion, words don't move (they just turn pink once reached) and scenes don't run. With JavaScript off, everything is plain text. The draft post `effects-sampler.mdx` shows every effect; open it in `npm run dev`.

## Narration

Play speaks the post. It uses, in order:

1. **Recorded narration**, if the post has some (below). Word effects fire on the exact word.
2. **The browser's own voice**, otherwise. Quality depends on the reader's device; word effects follow the voice where the browser reports words, and an estimate where it doesn't.
3. **Silent reading** at about 250 words a minute, in browsers without speech.

While play runs, buttons and links in the post are locked and triggers read as plain text.

### Record a post with Kokoro

[Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0) runs on the CPU and reports when each word starts. One-time setup, from the repo folder:

```sh
uv venv .venv --python 3.12
uv pip install --python .venv/Scripts/python.exe kokoro soundfile
```

Then run `npm run dev`, and in another terminal:

```sh
.venv/Scripts/python scripts/narrate.py ni-no-kuni                       # am_michael
.venv/Scripts/python scripts/narrate.py ni-no-kuni --voice af_heart --speed 1.05
```

The first run downloads the model (about 330 MB). This writes `public/narration/<slug>.mp3` (the whole post as one file, or wav without ffmpeg) and `public/narration/<slug>.json` (where each paragraph starts and when each word starts). Commit both. Each paragraph's clip is also cached in `.narration-cache/` (not committed), so after an edit only changed paragraphs are voiced again before the file is rejoined. `--force` records everything again. The browser console warns if a clip is out of date. Narration for a draft is left out of production builds.

`--engine underdog --model-dir ../underdog-woof` uses Underdog-Woof instead (CC BY-NC 4.0, no word timings), and `--engine fake` writes beeps for testing. The voice credit shows under the post title.

`src/scripts/narrator.ts` holds the `Narrator` interface and the three narrators. Another voice source only needs to report `onParagraph`, `onWord` and `onEnd`.

## Deploy

Vercel builds the site using `vercel.json` (Astro preset, `npm run build`, output in `dist/`).
