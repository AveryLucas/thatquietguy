import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Narration recorded for a draft stays in public/ for dev, but never ships. */
const dropDraftNarration = {
  name: "drop-draft-narration",
  hooks: {
    "astro:build:done": ({ dir, logger }) => {
      const out = fileURLToPath(dir);
      for (const file of readdirSync("src/content/posts")) {
        if (!file.endsWith(".mdx")) continue;
        const front = readFileSync(`src/content/posts/${file}`, "utf8").split(/^---$/m)[1] ?? "";
        if (!/^draft:\s*true\s*$/m.test(front)) continue;
        const slug = file.replace(/\.mdx$/, "");
        rmSync(`${out}narration/${slug}`, { recursive: true, force: true });
        rmSync(`${out}narration/${slug}.json`, { force: true });
        for (const ext of ["mp3", "wav"]) rmSync(`${out}narration/${slug}.${ext}`, { force: true });
        logger.info(`left out narration for draft "${slug}"`);
      }
    },
  },
};

export default defineConfig({
  site: "https://www.thatquietguy.com",
  output: "static",
  // Keep straight quotes and "..." exactly as written.
  integrations: [mdx({ smartypants: false }), sitemap(), dropDraftNarration],
});
