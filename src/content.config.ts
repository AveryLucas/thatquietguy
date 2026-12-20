import { defineCollection } from "astro:content";
import { glob, file } from "astro/loaders";
import { z } from "astro/zod";
import { parse } from "yaml";
import { coverNames } from "./components/covers/names";

const posts = defineCollection({
  loader: glob({ pattern: "**/*.mdx", base: "./src/content/posts" }),
  schema: z.object({
    title: z.string(),
    // Optional on-page heading. Wrap a word in *stars* to make it violet.
    headline: z.string().optional(),
    type: z.enum(["Review", "Devlog", "Thoughts"]),
    date: z.coerce.date(),
    excerpt: z.string(),
    cover: z.enum(coverNames).optional(),
    // How wide the post sits on the homepage: a full row or half of one.
    size: z.enum(["full", "half"]).default("full"),
    draft: z.boolean().default(false),
  }),
});

// One file, one entry: { updated, ideas: [...] }.
const ideas = defineCollection({
  loader: file("src/data/ideas.yaml", { parser: (text) => [{ id: "ideas", ...parse(text) }] }),
  schema: z.object({
    updated: z.coerce.date(),
    ideas: z.array(
      z.object({
        title: z.string(),
        type: z.enum(["Review", "Devlog", "Thoughts"]),
        cover: z.enum(coverNames).optional(),
        // Slug of the finished post, e.g. ni-no-kuni. Crosses the idea off.
        post: z.string().optional(),
      }),
    ),
  }),
});

export const collections = { posts, ideas };
