import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://www.thatquietguy.com",
  output: "static",
  // Keep straight quotes and "..." exactly as written.
  integrations: [mdx({ smartypants: false }), sitemap()],
});
