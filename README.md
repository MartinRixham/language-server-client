# language-server-client
A language server client.

## Running it

Open the project in GNOME Builder and run it, or build the Flatpak:

```sh
flatpak-builder --user --install --force-clean build-dir io.github.martinrixham.lsc.json
flatpak run io.github.martinrixham.lsc
```

To run it without Flatpak you need GJS, GTK 4, libadwaita and WebKitGTK 6.0, and
Git for the file tree and the editor to show what has changed.
It runs straight from the repository, with Prakriti from the `prakriti`
submodule:

```sh
git submodule update --init
meson subprojects download
gjs -m src/main.js
```

Meson downloads [Tree-sitter](https://tree-sitter.github.io/), and a grammar for each language
it colours by its syntax. Without them, and for Vala, Meson and desktop entries,
which have no grammar that suits them, the colours come from simpler patterns, if
there are any for the language.

To install it, install Prakriti and then this with the same prefix, as the
installed editor finds Prakriti beside itself in `<prefix>/share`:

```sh
meson setup build --prefix="$HOME/.local"
meson install -C build
lsc
```

## Tests

The tests are written with [Jasmine](https://jasmine.github.io/), and run by the
copy of it that GJS tests itself with. That is in the GNOME SDK, or in Fedora's
`gjs-tests` package. They also use Prakriti from the `prakriti` submodule, so
fetch it first:

```sh
sudo dnf install gjs-tests
git submodule update --init
meson setup build
meson test -C build
```
