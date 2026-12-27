// What each tool can do, from its own documentation, its release notes and its
// source code. The README has the same table: change both. `true` is yes and
// `false` is no. A text is a yes with a condition. `unlisted` is for a feature
// that the documentation does not mention, when nothing shows that it is a no.
export const checked = "December 27, 2026";

export const tools = [
  { name: "hemodiff", url: "https://github.com/nateships/hemodiff#readme" },
  { name: "Kaleidoscope", url: "https://kaleidoscope.app/help" },
  { name: "Beyond Compare", url: "https://www.scootersoftware.com/kb/feature_compare" },
  { name: "Meld", url: "https://meldmerge.org" },
  { name: "VS Code", url: "https://code.visualstudio.com/docs/sourcecontrol/overview" },
  { name: "difftastic", url: "https://difftastic.wilfred.me.uk" },
];

export const unlisted = "Not listed";

type Cell = boolean | string;
// The cells have the order of the tools.
export const rows: [feature: string, ...cells: [Cell, Cell, Cell, Cell, Cell, Cell]][] = [
  ["Folders", true, true, true, true, "With an extension", true],
  ["Three-way merge", true, true, "Pro edition", true, true, false],
  ["All changes in a Git repo", true, true, "With git difftool -d", true, true, "In git diff"],
  ["Images", true, true, true, "Side by side", "Side by side", false],
  ["PDF", "Text and pages", "Text", "Text", false, "Pages", false],
  ["CSV as a table", true, unlisted, true, false, false, false],
  ["SQLite tables", true, unlisted, unlisted, false, false, false],
  ["Inside zip and tar files", true, "With macOS Shortcuts", true, false, false, false],
  ["Prints to the terminal", true, false, "To a file", false, false, true],
  ["Syntax-aware diff", "JSON, YAML, TOML", "JSON", "Ignores comments, JSON with an add-on", false, false, "49 languages, JSON, YAML, TOML"],
  ["FTP and cloud storage", false, unlisted, "FTP, and cloud in Pro", unlisted, false, false],
  ["Runs on", "macOS, Linux (CLI)", "macOS", "Windows, macOS, Linux", "Windows, Linux", "Windows, macOS, Linux", "Windows, macOS, Linux"],
  ["Price", "Free, open source", "From $8 a month", "$35, Pro $70", "Free, open source", "Free, mostly open source", "Free, open source"],
];
