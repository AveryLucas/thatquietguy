import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { getPosts } from "../lib/content";

export async function GET(context: APIContext) {
  const posts = await getPosts();
  return rss({
    title: "That Quiet Guy",
    description: "Words by That Quiet Guy: game reviews, devlogs and thoughts.",
    site: context.site!,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.excerpt,
      pubDate: post.data.date,
      categories: [post.data.type],
      link: `/words/${post.id}/`,
    })),
  });
}
