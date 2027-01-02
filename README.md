# language-server-client
A language server client.

## Running it

Open the project in GNOME Builder and run it, or build the Flatpak:

```sh
flatpak-builder --user --install --install-deps-from=flathub --force-clean build-dir io.github.martinrixham.language-server-client.json
flatpak run io.github.martinrixham.language-server-client
```

To run it without Flatpak you need GJS, GTK 4, libadwaita and WebKitGTK 6.0, and
Git for the file tree and the editor to show what has changed. To build it, you need
Meson, Clang and LLD.
It runs straight from the repository, with Prakriti from the `prakriti`
submodule:

```sh
git submodule update --init
meson setup build
meson compile -C build
gjs -m src/main.js
```

Meson downloads the source of [Tree-sitter](https://tree-sitter.github.io/), and of a
grammar for each language it colours by its syntax, and builds them for WebAssembly
with Clang and LLD, which has `wasm-ld`.
Without the grammars, and for Vala, Meson and desktop entries, which have none that
suits them, the colours come from simpler patterns, if there are any for the
language.

To install it, install Prakriti and then this with the same prefix, as the
installed editor finds Prakriti beside itself in `<prefix>/share`:

```sh
meson setup build --prefix="$HOME/.local"
meson install -C build
lsc
```

## Opening files

Drop a folder on the window to work in it, or a file to open it beside the folder
that is open. In Files, Open With offers the editor for folders and for most kinds of
text, once it is installed, and `lsc` takes paths too:

```sh
lsc ~/project ~/notes.txt
```

If it is already running, they open in its window. A system where no other app is the
default for folders, or for a kind of file, may take the editor to be it. To choose
another, use Open With in Files, or `gio mime inode/directory org.gnome.Nautilus.desktop`.

## Language servers

Errors and warnings are underlined in the code as you type, with what is wrong in
a tooltip, and so are the names of the files that have them, once opened, and of the
directories those are in. They come from [language servers](https://microsoft.github.io/language-server-protocol/).
It uses your own, if it is in your `PATH` and works. Otherwise it downloads most of
them, for x86-64 and 64-bit Arm, each the first time that you open a file that needs it
and choose Install in the bar below the code, with the [Node.js](https://nodejs.org/)
that some need, and GCC's libatomic for that, as not every system has it. If you choose
Cancel, it offers again the next time that you open such a file. It downloads none if
the connection is metered. They are checked against the SHA-256 that is in `servers`,
and kept in `lsc/servers` in your cache directory.

The servers also find where a symbol is defined, and where it is used: right-click it in
the code, and choose Go to Definition or Find Usages. The menu has those once the
server for the file has started, if it can. Back (Alt+Left) then returns to where
you were, even in the same file.

Rest the pointer on a symbol to see its type, or how it is declared, if the server
can tell, above anything that is wrong there.

For JavaScript and TypeScript, a `tsconfig.json` or `jsconfig.json` says which files
to look in. If the folder has neither, and nor does any that it is in, all of it is
looked in, except for `node_modules`, `build`, `dist` and hidden directories.
Likewise, C and C++ files are all looked in if there is no `compile_commands.json` or
other settings for `clangd`, with headers from any directory called `include`, or from
wherever the folder has those that are included in quotes, and Rust
files if there is no `Cargo.toml`, from each `main.rs` or `lib.rs`.

| Language               | Server                                                      |
|------------------------|-------------------------------------------------------------|
| JavaScript, TypeScript | TypeScript                                                  |
| Python                 | Pyright                                                     |
| Rust                   | rust-analyzer, with your own Cargo or a container's         |
| Java                   | Eclipse's jdtls, in a container or with your own Java 21    |
| Kotlin                 | JetBrains' kotlin-lsp, in a container                       |
| Ruby                   | Shopify's ruby-lsp, in a container, or your own             |
| Scala                  | Metals, in a container                                      |
| Shell, and Bats        | bash-language-server, with ShellCheck                       |
| JSON, CSS, SCSS        | Visual Studio Code's                                        |
| YAML                   | Red Hat's yaml-language-server                              |
| TOML                   | Tombi                                                       |
| Dockerfile             | dockerfile-language-server                                  |
| Lua                    | LuaLS's lua-language-server                                 |
| PHP                    | PHPantom, which needs Landlock and util-linux 2.40 or later |
| C, C++                 | clangd, or on Arm your own, if it is in your `PATH`         |
| Go                     | your own `gopls`, if it is in your `PATH`                   |

Go's finds mistakes in `go.mod` and `go.work` too, and `clangd` in `.clangd`. Java's finds
those in a `pom.xml` in its container, when the project is opened and whenever you save it, once
a Java file is open. It then has no network, so it says nothing of packages that it does not have
until the project is imported again, when you next open the folder. Nor does it say anything of
one that could not be read at all when it was first imported. Scala's finds what is not valid
in an `.sbt` file, once a Scala file is open, but not what `sbt` would not take, such as a setting
of the wrong type.

The Flatpak runs them on the host, outside its sandbox, where your compilers and
packages are. For that it has permission to run any command there. `rust-analyzer`
is told not to run build scripts or macros, as opening a folder should not run
what is in it, so it can miss some errors, except in a container. Likewise, `lua-language-server` is told not
to load a project's plugins, and PHPantom, which would run a project's own PHPStan
and the like, is kept by Landlock from running any other program.

The servers for TypeScript, JSON, YAML, TOML, Dockerfiles, CSS, Shell, Lua, PHP, Python and C, even if that is
your own `clangd`, are also run in a sandbox, if you have Bubblewrap and your system lets
it make one. In there they can change nothing, have no network, and cannot see what is
hidden in your home, such as `~/.ssh`, unless that is where the project is. But:

- JSON's has the network, as a file can say that its schema is on the web.
- YAML's has it too, to get schemas for files that it knows by name, such as GitHub's workflows.
  They are listed by [SchemaStore](https://www.schemastore.org/), and some are on other sites,
  which can so tell what kind of file you opened, though not what is in it.
- Lua's can write in a cache of its own, and `clangd` its index, which is in
  `~/.cache/clangd`, and in `.cache/clangd` by a project's `compile_commands.json`.
- PHP's, TOML's and `clangd` can read their settings in `~/.config`.
- Python's and `clangd` can read where packages usually are, such as `~/.local/lib`,
  `~/.pyenv` and `~/.conan2/p`.

TOML's has schemas with it for the likes of `Cargo.toml` and `pyproject.toml`, and is told to get no
others. What it says of the order of tables is left out, as is what YAML's says of tags that it does not
know, which are mostly right. Helm's templates are not taken for YAML.

Some of what a project does not tell its server, the app works out:

- TypeScript 7 has no `baseUrl`, so settings that have it are read as if they had `paths`.
- Python's modules are also looked for in each directory that has a `pyproject.toml`,
  `setup.py`, `setup.cfg` or `manage.py`, and in `src`, `lib` and `python` there.
- Rust's features are those that `package.metadata.docs.rs` in `Cargo.toml` names, if it does.
- Go's tests are also found if they need a build tag, unless other files need its absence.
- Lua's tests can use Busted, if there are any called `*_spec.lua`, games can use LÖVE, and
  plugins for Neovim can use `vim`.
- C++ is of the version that CMake, Meson or Make is told, if that is newer than `clangd`'s own.
- Shell can be in files with no extension, if they start with `#!` and name a shell.

If you open a Rust file in a project that has a `Cargo.toml`, and have no Cargo,
`rust-analyzer` runs in a container, if you have [Podman](https://podman.io/). The
first time, that downloads Rust, which takes about 1 GB, unless the connection is
metered, and then the packages that each project needs. They are kept in
`lsc/containers` in your cache directory. In there it does run build scripts and
macros, but they cannot use the network, or change your files. A project that asks
for another version of Rust gets the container's all the same.

Java's server runs in a container if you have Podman, even if you have Java, as it
has to import a Maven or Gradle project, and that can run what is in it. Importing
has the network, to download what the project needs, so what is in the project could
then tell others of its code, but not of your other files. It is done again when the
project's build files change, once you next open the folder. Without Podman, the
server uses your own Java, from version 21, and does not import the project, so knows
only the open file if there is a Maven or Gradle one, and otherwise all but libraries.

Kotlin's server is downloaded for a container, which takes 1.2 GB. It is
JetBrains' own, which is not all open source, and is told not to send
them anything. What is above of importing in Java is true of it too. With no project,
or one that could not be imported, it knows all of the folder's Kotlin but no
libraries other than its own, so it finds errors where others are used. It sees Java's
code from Kotlin, but Java's server does not see Kotlin's.

Ruby's server is downloaded for a container too. It needs no more
than the source of the gems that `Gemfile.lock` says a project uses, so those are
downloaded without running anything of the project's or theirs, and the server has no
network. Without a `Gemfile.lock`, it knows only the folder's own code and Ruby's, and
it never knows gems from Git, or from a server that asks who you are. It finds only
what is not valid Ruby, and does not run a project's RuboCop. Without Podman, your own
`ruby-lsp` is used if it is in your `PATH`, but knows no gems, as it would have to run
the `Gemfile`.

Scala's server, Metals, is downloaded for a container too. What
is above of importing in Java is true of an `sbt` project: that runs what is in it,
with the network. Metals has no need to compile Scala 2, but knows only what Scala 3
was compiled to, so if the project has any, it is imported again whenever its code has
changed since. For files in no project, or in one of another build tool, it finds
definitions, but usages only in the same file. Scala 3 before 3.3.4 is not understood
as well. In a project that is all Scala 3, or in no project, it finds only what is not
valid Scala, and not, say, what is of the wrong type.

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

What the language servers find is tested too, in small projects that are set out as
many on GitHub are, which are in `test/projects`. A server that is missing is downloaded
to where the app has it, as if you had chosen Install, with the containers that some need.
The first time, that takes about 4 GB, and some minutes. Only what the app cannot download
is skipped if you do not have it, which is `gopls`, and on Arm `clangd`.

Those in `test/integration` run the app in a real window, in a headless
[mutter](https://mutter.gnome.org/), and change its folder from outside. They are
skipped unless that and `dbus-run-session` are installed:

```sh
sudo dnf install mutter dbus-daemon
meson setup --reconfigure build
meson test -C build --suite integration
```
