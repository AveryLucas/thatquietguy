import { getCollection, getEntry } from "astro:content";

/** Published posts, newest first. Drafts appear only in `astro dev`. */
export async function getPosts() {
  const all = await getCollection("posts", ({ data }) => import.meta.env.DEV || !data.draft);
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** The ideas list, with each idea's finished post resolved if it is published. */
export async function getIdeas() {
  const entry = await getEntry("ideas", "ideas");
  if (!entry) throw new Error("src/data/ideas.yaml is missing");
  const posts = await getPosts();
  const ideas = entry.data.ideas.map((idea) => {
    const post = idea.post ? posts.find((p) => p.id === idea.post) : undefined;
    if (idea.post && !post && import.meta.env.DEV)
      console.warn(`[ideas] "${idea.title}" links to "${idea.post}", which is missing or a draft.`);
    return { ...idea, href: post ? `/words/${post.id}` : undefined, done: Boolean(post) };
  });
  return { updated: entry.data.updated, ideas };
}

export const formatDate = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Minutes to read a post, from its MDX source at ~250 words a minute (the same pace play uses). */
export function readingTime(body = "") {
  const text = body
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, " ") // MDX comments
    .replace(/<[^>]*>/g, " ") // component tags and their props
    .replace(/^(import|export) .*$/gm, " ")
    .replace(/[*_#>`~\[\]()]/g, " ");
  const words = text.split(/\s+/).filter((w) => /\w/.test(w)).length;
  return Math.max(1, Math.round(words / 250));
}
