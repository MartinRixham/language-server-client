# language-server-client
A language server client.

For now it is a simple code editor, built on
[Prakriti](https://github.com/martinrixham/prakriti): a file tree in the side
bar, and an editor with line numbers, syntax colours and automatic indentation.

| Shortcut | |
| --- | --- |
| Ctrl+O | Open a folder |
| Ctrl+S | Save the file |
| Tab, Shift+Tab | Indent, unindent the selected lines |
| Arrow keys, Enter | Move around the file tree, open a file |

Files with unsaved changes stay open, marked with a dot in the tree, when you
go to another. Closing the window or opening another folder asks about them.

## Running it

Open the project in GNOME Builder and run it, or build the Flatpak:

```sh
flatpak-builder --user --install --force-clean build-dir io.github.martinrixham.lsc.json
flatpak run io.github.martinrixham.lsc
```

To run it without Flatpak you need GJS, GTK 4, libadwaita and WebKitGTK 6.0.
Install Prakriti and then this with the same prefix, as the editor finds
Prakriti beside itself in `<prefix>/share`:

```sh
meson setup build --prefix="$HOME/.local"
meson install -C build
lsc
```

## Tests

```sh
gjs -m test/run.js
```

## Layout

- `src/main.js` starts Prakriti with the functions the page can call.
- `src/launcher` has those functions: files, the folder dialog, and asking
  about unsaved changes.
- `src/frontend` is the page. `workspace.js` ties together the side bar
  (`file-tree.js`) and the files being edited (`open-file.js`).
