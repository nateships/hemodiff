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
```

The exit status is 0 for no differences, 1 for differences, and 2 for an
error, the same as `diff`. `hemodiff --help` lists every option.

### Agents and scripts

A comparison without `--open` cannot open a window. The compiler checks this:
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

## The window

Blue is the left text and red is the right text. A vessel joins the two sides
of each change, and stronger color marks the words that changed. Both texts
are editable, and the comparison follows each edit. The strip on the right
shows all the changes in the files.

| Key | Action |
| --- | --- |
| ⌥⌘↓ / ⌥⌘↑ | Go to the next or the previous change |
| ⌥⌘→ / ⌥⌘← | Copy the change to the right or to the left |
| ⌘S | Save the texts that have changes |
| ⌘Z / ⇧⌘Z | Undo or redo |
| ⌘W | Close (press again to discard unsaved text) |

The buttons between the texts also copy (← →) or remove (×) a change. Each
button is on the side of the text that it changes.

If another program changes a file, the window shows the new text. If you also
have unsaved text in that file, hemodiff keeps your text and warns you before
it replaces the file.

## Limits

- macOS only.
- The window compares two files. Directories have text output only.
- There is no three-way merge, version control view, syntax color or search yet.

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
