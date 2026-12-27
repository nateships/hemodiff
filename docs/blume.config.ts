import { defineConfig } from "blume";

// The site is one custom page, pages/index.astro. The first Markdown page in
// content/ goes to /docs.
export default defineConfig({
  title: "hemodiff",
  description: "Diff text, folders, Git changes, images, CSV, JSON, YAML and TOML, and merge text files. Written in Blood.",
  basePath: "/docs",
  content: { sources: [] },
  github: { owner: "nateships", repo: "hemodiff", branch: "main", dir: "docs" },
  // These outputs describe Markdown pages, and there are none yet.
  agents: { llmsTxt: false, agentReadability: false, api: false, catalog: false, skillMd: false },
  search: false,
  // A static build: vercel.json runs it with no framework preset.
  deployment: { site: "https://hemodiff.nateships.dev" },
});
