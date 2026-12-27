// The instructions for an agent. The page and llms.txt show them.
export const agents =
  "To compare files or directories, run `hemodiff OLD NEW`. It prints a unified diff and exits. The exit status is 0 for no differences, 1 for differences and 2 for an error. To merge three files, run `hemodiff OURS BASE THEIRS`: 0 is a complete merge and 1 is a merge with conflicts. Do not use `--wait`: it waits for a person.";
