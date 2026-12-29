import { defineConfig } from "blume";
import { agents } from "./components/agents";

// The site is one custom page, pages/index.astro. The first Markdown page in
// content/ goes to /docs.
export default defineConfig({
  title: "hemodiff",
  description: "Compare text, folders, Git changes, images, PDF, CSV, JSON, YAML, TOML, SQLite, archives and bytes, and merge text. Written in Blood.",
  basePath: "/docs",
  content: { sources: [] },
  github: { owner: "nateships", repo: "hemodiff", branch: "main", dir: "docs" },
  agents: {
    llmsTxt: {
      details: `Use hemodiff to see what changed between two files or folders, or to merge three files, from a script or an agent. ${agents} [The README](https://github.com/nateships/hemodiff#readme) shows how to install it, and all the options.`,
    },
    // These outputs describe Markdown pages, and there are none yet.
    agentReadability: false,
    api: false,
    catalog: false,
    skillMd: false,
  },
  search: false,
  seo: { x: { handle: "@nateships_" } },
  // A static build: vercel.json runs it with no framework preset.
  deployment: { site: "https://hemodiff.nateships.dev" },
});
