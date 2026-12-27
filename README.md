<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/hemodiff-on-dark.svg">
    <img src="brand/logo/hemodiff.svg" width="360" alt="hemodiff">
  </picture>
</h1>

Compare and merge text files. hemodiff never makes a script or an agent wait
for a person. It is written in [Blood](https://github.com/anomalyco/blood).

![The hemodiff window: blue changes on the left join red changes on the right](docs/window.png)

## Use

```sh
hemodiff old.txt new.txt          # print a unified diff and exit
hemodiff old/ new/                # compare two directories
hemodiff --stat old/ new/         # print only the number of changed lines
hemodiff --open old.txt new.txt   # open a window and return immediately
hemodiff --open old/ new/         # browse two directories in a window

hemodiff mine.txt base.txt theirs.txt                       # print a three-way merge
hemodiff -o out.txt mine.txt base.txt theirs.txt            # write the merge to a file
hemodiff --open -o out.txt mine.txt base.txt theirs.txt     # merge in a window
```

The exit status is 0 for no differences, 1 for differences, and 2 for an
error, the same as `diff`. For a merge, 0 is a complete merge and 1 is a merge
with conflicts. `hemodiff --help` lists every option.

### Agents and scripts

A command without `--open` cannot open a window. The compiler checks this:
the code for the text output does not have the permission to open one. With
`--open`, the window is a separate process, so the command still returns
immediately. Only `--open --wait` waits for the window to close.

### Git

Git deletes its temporary files when the tool returns, so this configuration
needs `--wait`:

```sh
git config --global difftool.hemodiff.cmd 'hemodiff --open --wait "$LOCAL" "$REMOTE"'
git difftool --tool=hemodiff
```

To resolve merge conflicts:

```sh
git config --global mergetool.hemodiff.cmd 'hemodiff --open --wait --label Ours --label Base --label Theirs -o "$MERGED" "$LOCAL" "$BASE" "$REMOTE"'
git config --global mergetool.hemodiff.trustExitCode true
git mergetool --tool=hemodiff
```

Keep `trustExitCode`. With it, git adds a file only when you saved it with no
open conflicts. If a conflict is still open, git puts back the file that it had
before the tool started.

## The window

Blue is the left text and red is the right text. A vessel joins the two sides
of each change, and stronger color marks the words that changed. Code has pale
syntax colors that stay clear of the blue and the red. Both texts are
editable, and the comparison follows each edit. The strip on the right shows
all the changes in the files.

| Key | Action |
| --- | --- |
| ⌥⌘↓ / ⌥⌘↑ | Go to the next or the previous change |
| ⌥⌘→ / ⌥⌘← | Copy the change to the right or to the left |
| ⌘F | Find and replace in the active text |
| ⌘G / ⇧⌘G | Go to the next or the previous match |
| ⌘S | Save the texts that have changes |
| ⌘Z / ⇧⌘Z | Undo or redo |
| ⌘W | Close (press again to discard unsaved text) |

The buttons between the texts also copy (← →) or remove (×) a change. Each
button is on the side of the text that it changes.

A search ignores the case of letters. A capital letter in the search makes it
exact. In the replacement field, ⏎ replaces one match and ⌘⏎ replaces all.

In a comparison, if another program changes a file, the window shows the new text. If you also
have unsaved text in that file, hemodiff keeps your text and warns you before
it replaces the file.

### Folders

![The list of files: two folders side by side, with the changed files in color](docs/folders.png)

The list shows each file that is different, in the same colors. A file that
only one side has becomes a thin line on the other side. Open a file to compare
or edit it, and go on to the next file without a return to the list.

| Key | Action |
| --- | --- |
| ↑ / ↓ | Select a row |
| ← / → | Close or open a folder |
| ⏎ | Open the file |
| ⌥⌘↓ / ⌥⌘↑ | Go to the next or the previous file with a change |
| ⌥⌘→ / ⌥⌘← | Copy the file to the right or to the left |
| = | Show or hide the files that are the same |
| ⌘R | Read the folders again |

In an open file, ⌘W or Esc goes back to the list. After the last change, a
second ⌥⌘↓ goes to the next file. When a copy replaces or removes a file, the
old file goes to the Trash.

### Merge

![The merge window: two conflicts in amber between the left and right versions](docs/merge.png)

The result is in the middle, between the two versions. hemodiff has already
merged each change that only one version has. Amber marks a conflict, and the
result shows the base text there until you choose. The footer counts the
conflicts that are left.

| Key | Action |
| --- | --- |
| ⌥⌘↓ / ⌥⌘↑ | Go to the next or the previous conflict |
| ⇧⌥⌘↓ / ⇧⌥⌘↑ | Go to the next or the previous change |
| ⌥⌘→ / ⌥⌘← | Use the left or the right version |
| ⇧⌥⌘→ / ⇧⌥⌘← | Add that version after the text that you chose |
| ⌥⌘↩ | Keep the base text |

You can also edit the result. If you save with an open conflict, the file gets
the usual conflict markers there.

## Limits

- macOS only.
- There is no version control view yet.

## Develop

[mise](https://mise.jdx.dev) installs the tools and runs the tasks.

`mise run install` puts the app in `~/Applications` and the command in
`~/.local/bin`.

```sh
mise install
mise run setup     # packages and git hooks
mise run check     # lint and tests, the same as CI
mise run install   # build, then install the app and the hemodiff command
```

Commits follow [Conventional Commits](https://www.conventionalcommits.org).
release-please makes the changelog and the releases from them. Each release
has a signed and notarized `hemodiff.dmg`. A manual run of the Release workflow
builds the same image and publishes nothing.

## Artwork

The [brand kit](brand/README.md) includes the logo, macOS icon, interface
icons and release artwork.

## License

[GPL-3.0](LICENSE)
