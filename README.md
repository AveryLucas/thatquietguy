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

Leave blank lines inside the wrapper so the text stays real paragraphs that the reader can highlight. Anything inside a `<figure>` is skipped by the highlight. Keep the text readable with JavaScript off: scripts should only add behaviour.

## Narration later

`src/scripts/narrator.ts` defines the `Narrator` interface the play controls use. `TimedNarrator` moves at reading speed. To use recorded audio, write an `AudioNarrator` that plays one clip per paragraph and calls `onParagraph(i + 1)` when each clip ends, then swap it in `src/scripts/reader.ts`.

## Deploy

Vercel builds the site using `vercel.json` (Astro preset, `npm run build`, output in `dist/`).
