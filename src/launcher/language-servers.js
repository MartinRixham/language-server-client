import { clangProject } from './c.js';
import { goSettings } from './go.js';
import {
    JAVA_BUILDS, javaBuilds, javaCommand, javaContainer, javaFilesOptions, javaOptions, javaOptionsFor, javaSources, MIN_JAVA,
} from './java.js';
import { kotlinContainer, kotlinSources } from './kotlin.js';
import { luaSettings } from './lua.js';
import { pythonSettings } from './python.js';
import { rubyCommand, rubyContainer, rubyOptions } from './ruby.js';
import { ownRustOptions, rustOptions } from './rust.js';
import { scalaContainer } from './scala.js';
import { typescriptSettings } from './typescript.js';
import { yamlOptions } from './yaml.js';

// Where Python and its packages can be in the home, by pip, pyenv, uv, Conda and so on.
// Only these of what some of them keep, as they can have passwords in the rest.
const PYTHONS = [
    '.local/bin', '.local/lib', '.pyenv', '.asdf/installs', '.asdf/shims', '.local/share/mise/installs',
    '.local/share/uv/python', '.conda/envs', '.virtualenvs', '.venvs', '.local/share/virtualenvs',
    '.local/share/hatch/env', '.local/share/pdm/venvs', '.cache/pypoetry/virtualenvs',
];

// Where libraries and compilers for C can be in the home, by Conan, PlatformIO and so on.
const C_LIBRARIES = [
    '.local/include', '.local/lib', '.conan/data', '.conan2/p', '.cache/CPM', '.conda/envs',
    '.platformio/packages', '.platformio/lib', '.espressif/tools', '.arduino15/packages',
];

// The language servers, and the files each is for. `downloaded` is where the
// app has its copy, if it can download one, which the user is offered by its `name`,
// and `tools` where others are that it runs, by the environment variable that tells it.
// A `command` that has none is the user's own, which may not be installed: gopls is not published as a program.
// Nor is clangd for Arm, so there it is the user's own too.
//
// Opening a folder should not run what is in it, so none is here that does by
// default, unless its options stop it, or it is `confined`, which has the system
// stop it from running any other program, or `isolated`, which has the options of
// isolate.js, and what it `keeps` in a project.
//
// Some know only the open files, and what those import, unless there is a file in the
// folder that says what else is in the project. `project` is what to tell the server if
// there is none of its `names`, or if there is, by what it `found`, without writing
// anything: a `file` to give it as if it were there, or `options` from the paths of those
// that match Git's `patterns`.
//
// `container` is for one that needs a compiler, which the user may not have: see
// container.js. If what is `installed` fails and there is a `project` file, the
// server runs in `image`. First, `library` copies the language's own source to the
// path it is given, and `fetch` downloads the packages of the projects at those it
// is given. That must not run anything of theirs, but the server can, as it is
// kept in there.
//
// A server with a `command` in its container is a directory, which that runs, and so does
// `own` with the user's own compiler. It may need what `imports` says: to be run once
// with the network, which does run what is in the project. `sources` is how to ask for
// the text of what is defined where there is no file, and `optionsFor` gives more options
// from the path of the first open file. `ownCommand` is how to run the user's own, from
// its path and the folder, if not just by that. One that `needsRange` does not take a
// whole new text as the protocol allows. One that `lends` does not look for usages in all
// files, such as in tests that a project's settings leave out, so is given those that may
// have some, if they have one of these extensions. It may leave out where what is used is
// defined, if that is in a file that it `omits`. It does not find those that are linked
// by what is `unlinked` in a file, though it does find what they are defined as. One that
// is `late` can answer as if a change that it was just told of had not been made.
// A file with no extension is for the one whose `firstLine` it has, if any is. `files` has the
// languages of those that are known by the whole of their name, such as what a project is built by.
// What a server says that it can find, but cannot in some files, it `lacks`, by their names.
// Those that it reads only from disk have in `besides` what it can be given to have it read
// them: see trials.js. `builds` are files that it reads from disk too, but
// with the whole project: their `names`, what to tell it once one has `changed`, and which problems
// are `known` to be so, of those that it has in one. A server is not started for the files that
// are `joining`, by their names, but has them once it was for another, as it would import a project.
// `configuration` gives what to tell a server that asks for its settings in a folder, and
// `provides` the files that it is to see in place of those there. What a server finds
// is left out if its message is one that it `ignores`, as that is no problem. It is not for a file with
// text like that of a `template`, which is not yet in the language that its name says.

// As the server has it with no such file, except that it takes in the whole folder.
const JS_PROJECT = {
    compilerOptions: { module: 'preserve', jsx: 'preserve', strict: false, types: ['*'] },
    // Looking for types to download crashes TypeScript 7.1 at an import with a
    // query, such as 'gi://Gtk?version=4.0'.
    typeAcquisition: { enable: false },
    exclude: ['**/node_modules', '**/.*/', '**/build', '**/dist'],
};

// Each is the top of a crate, and says what else is in it.
const rustProject = (paths) => ({
    linkedProjects: [{ crates: paths.map((path) => ({ root_module: path, edition: '2021', deps: [] })) }],
});

const RUST = '1.101.0';

const rustContainer = {
    name: 'Rust',
    projects: ['Cargo.toml'],
    deep: true,
    lock: 'Cargo.lock',
    // Where rust-analyzer looks too.
    installed: 'PATH="$PATH:${CARGO_HOME:-$HOME/.cargo}/bin"; command -v cargo && command -v rustc',
    image: `docker.io/library/rust:${RUST}-slim`,
    library: 'rustup component add rust-src && rm -rf "$1.part"'
        + ' && cp -r "$(rustc --print sysroot)/lib/rustlib/src/rust" "$1.part" && mv -T "$1.part" "$1"',
    // Cargo reads settings, which can name programs to run, from the directory it is
    // in, and that is not the project.
    fetch: 'for project; do cargo fetch --manifest-path "$project/Cargo.toml" || failed=1; done; [ -z "$failed" ]',
    variables: ({ packages, built, lock }) => ({
        CARGO_HOME: packages,
        CARGO_TARGET_DIR: built,
        // Whatever version the project asks for, as it has no other.
        RUSTUP_TOOLCHAIN: RUST,
        ...(lock && { CARGO_RESOLVER_LOCKFILE_PATH: lock }),
    }),
    options: async ({ inside, projects, library }) => ({
        ...await rustOptions(inside, projects, {
            buildScripts: { enable: true },
            sysrootSrc: `${library}/library`,
            extraEnv: { CARGO_NET_OFFLINE: 'true' },
        }),
        procMacro: { enable: true },
    }),
};

const SERVERS = [
    {
        name: 'C and C++',
        command: ['clangd'],
        downloaded: 'clangd-{arch}/bin/clangd',
        isolated: {
            sees: ['.config/clangd', ...C_LIBRARIES],
            // Its index, which takes long to make: of a project in that, and of the rest here.
            writes: ['.cache/clangd'],
            keeps: { beside: ['compile_commands.json', 'build/compile_commands.json'], at: '.cache/clangd' },
        },
        languages: {
            c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hh: 'cpp', hpp: 'cpp', hxx: 'cpp',
            // What a header includes, such as the bodies of its templates.
            ipp: 'cpp', inl: 'cpp', tpp: 'cpp',
        },
        files: { '.clangd': 'yaml' },
        // It would take it for C if it were open.
        besides: { '.clangd': { name: 'empty.c', language: 'c' } },
        project: {
            names: ['compile_commands.json', 'build/compile_commands.json', 'compile_flags.txt', '.clangd'],
            patterns: ['*.c', '*.cc', '*.cpp', '*.cxx', '*.h', '*.hh', '*.hpp', '*.hxx',
                '*.ipp', '*.inl', '*.tpp'],
            options: clangProject,
        },
    },
    {
        name: 'JavaScript and TypeScript',
        // TypeScript has a server of its own from version 7.
        command: ['tsc', '--lsp', '--stdio'],
        downloaded: 'typescript-{arch}/lib/tsc',
        isolated: {},
        languages: {
            js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascriptreact',
            ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescriptreact',
        },
        lends: ['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx'],
        provides: typescriptSettings,
        // CommonJS, as TypeScript 7 has it.
        unlinked: /\brequire\s*\(|\bexports\b/,
        project: {
            names: ['tsconfig.json', 'jsconfig.json'],
            file: { name: 'jsconfig.json', language: 'jsonc', text: JSON.stringify(JS_PROJECT) },
        },
    },
    {
        name: 'Python',
        command: ['pyright-langserver', '--stdio'],
        downloaded: 'pyright/langserver.index.js',
        isolated: { sees: PYTHONS },
        languages: { py: 'python', pyi: 'python' },
        lends: ['py', 'pyi'],
        configuration: pythonSettings,
    },
    {
        name: 'Rust',
        command: ['rust-analyzer'],
        downloaded: 'rust-analyzer-{arch}/rust-analyzer',
        languages: { rs: 'rust' },
        // These would build and run the project's build scripts and macros.
        options: {
            cargo: { buildScripts: { enable: false } },
            procMacro: { enable: false },
            checkOnSave: false,
        },
        project: {
            names: ['Cargo.toml', 'rust-project.json', '.rust-project.json'],
            patterns: [':(glob)**/main.rs', ':(glob)**/lib.rs'],
            options: rustProject,
            found: ownRustOptions,
        },
        container: rustContainer,
    },
    {
        name: 'Java',
        command: ['jdtls'],
        downloaded: 'jdtls',
        languages: { java: 'java' },
        files: { 'pom.xml': 'xml' },
        builds: javaBuilds,
        joining: /^pom\.xml$/,
        options: javaOptions,
        project: { names: JAVA_BUILDS, patterns: ['*.java'], options: javaFilesOptions },
        optionsFor: javaOptionsFor,
        own: { version: ['java', '--version'], atLeast: MIN_JAVA, command: javaCommand },
        container: javaContainer,
        sources: javaSources,
    },
    {
        // Not .kts, which is mostly for Gradle, and it knows nothing of what that has.
        name: 'Kotlin',
        command: ['kotlin-lsp', '--stdio'],
        languages: { kt: 'kotlin' },
        container: kotlinContainer,
        sources: kotlinSources,
    },
    {
        name: 'Scala',
        command: ['metals'],
        languages: { scala: 'scala', sc: 'scala', sbt: 'scala' },
        joining: /\.sbt$/,
        // It finds each thing in these only where it is asked of it.
        lacks: { usages: /\.sbt$/, definitions: /\.sbt$/, types: /\.sbt$/ },
        // It finds which files may have some, but fails to read them if there are many. It can
        // say where what is in each is defined.
        lends: ['scala', 'sc'],
        unlinked: /^/,
        container: scalaContainer,
    },
    {
        name: 'Ruby',
        command: ['ruby-lsp'],
        ownCommand: rubyCommand,
        // Some of these are the whole of a file's name.
        languages: { rb: 'ruby', rake: 'ruby', gemspec: 'ruby', ru: 'ruby', gemfile: 'ruby', rakefile: 'ruby' },
        options: rubyOptions,
        needsRange: true,
        late: true,
        // It looks only in .rb files.
        lends: ['rake', 'gemspec', 'ru', 'gemfile', 'rakefile'],
        container: rubyContainer,
    },
    {
        command: ['gopls'],
        languages: { go: 'go' },
        // It finds what is wrong in these too.
        files: { 'go.mod': 'go.mod', 'go.work': 'go.work' },
        lacks: { definitions: /^go\.(mod|work)$/ },
        configuration: goSettings,
    },
    {
        name: 'Shell',
        command: ['bash-language-server', 'start'],
        downloaded: 'bash-language-server/node_modules/bash-language-server/out/cli.js',
        isolated: {},
        tools: { SHELLCHECK_PATH: 'shellcheck-{arch}/shellcheck' },
        languages: { sh: 'shellscript', bash: 'shellscript', bats: 'shellscript' },
        // Commands mostly have no extension, and say what runs them.
        firstLine: /^#!.*\b(ba|da|k)?sh\b/,
        // Of these, it looks only in what Bats tests with if it is open.
        lends: ['bats'],
    },
    {
        name: 'JSON',
        command: ['vscode-json-language-server', '--stdio'],
        downloaded: 'vscode-json/jsonServerMain.js',
        // A file can say that its schema is on the web.
        isolated: { network: true },
        // Not .jsonl, as it would take all but the first line for a mistake.
        languages: {
            json: 'json', jsonc: 'jsonc', webmanifest: 'json', geojson: 'json', 'code-workspace': 'jsonc',
        },
    },
    {
        name: 'YAML',
        command: ['yaml-language-server', '--stdio'],
        downloaded: 'yaml-language-server/languageserver.js',
        // What is right in many files, such as GitHub's workflows, is in schemas on the web.
        isolated: { network: true },
        // Not .clangd, which is for clangd.
        languages: { yaml: 'yaml', yml: 'yaml', 'clang-format': 'yaml', 'clang-tidy': 'yaml' },
        optionsFor: yamlOptions,
        // Any program can have tags of its own, such as CloudFormation's !Ref.
        ignores: /^Unresolved tag: /,
        // Helm's, though not where a comment tells of one. Others, such as Jinja's, are mostly within
        // what is YAML.
        template: new RegExp([
            /^\s*\{\{-?\s*(\/\*|(if|range|with|end|define|include|template|block)\b)/,
            /^[^#\n]*\{\{-?\s*(include\b|\$?\.(Values|Release|Chart)\b)/,
        ].map(({ source }) => source).join('|'), 'm'),
    },
    {
        name: 'TOML',
        // It has schemas with it for Cargo.toml and pyproject.toml, so needs no network.
        command: ['tombi', 'lsp', '--offline'],
        downloaded: 'tombi-{arch}/tombi',
        isolated: { sees: ['.config/tombi'] },
        languages: { toml: 'toml' },
        // That it has no others, and what is only a matter of style.
        ignores: /^(unsupported reference|failed to fetch schema): |^defining tables out-of-order is discouraged$/,
    },
    {
        name: 'Dockerfile',
        command: ['docker-langserver', '--stdio'],
        downloaded: 'dockerfile-language-server/server.js',
        isolated: {},
        // These are mostly the whole of a file's name.
        languages: { dockerfile: 'dockerfile', containerfile: 'dockerfile' },
    },
    {
        name: 'CSS',
        command: ['vscode-css-language-server', '--stdio'],
        downloaded: 'vscode-css/cssServerMain.js',
        isolated: {},
        languages: { css: 'css', scss: 'scss' },
    },
    {
        name: 'Lua',
        // It would otherwise write these where it is installed.
        command: [
            'lua-language-server',
            '--logpath=~/.cache/lsc/lua-language-server/log',
            '--metapath=~/.cache/lsc/lua-language-server/meta',
        ],
        downloaded: 'lua-language-server-{arch}/bin/lua-language-server',
        // What it writes has where Lua's own functions are defined, to go to.
        isolated: { writes: ['.cache/lsc/lua-language-server'] },
        languages: { lua: 'lua' },
        // The project's settings can name plugins, which this stops.
        options: { workspaceTrusted: false },
        configuration: luaSettings,
    },
    {
        name: 'PHP',
        command: ['phpantom_lsp'],
        downloaded: 'phpantom-{arch}/phpantom_lsp',
        isolated: { sees: ['.config/phpantom_lsp'] },
        // Drupal has the functions of each module in a .module, and others have templates in
        // .phtml, and tests in .phpt.
        languages: { php: 'php', module: 'php', phtml: 'php', phpt: 'php' },
        lends: ['module', 'phtml', 'phpt'],
        omits: /\.module$/,
        // It runs the project's own PHPStan and others, or any command that the
        // project's settings give for them, and has no option not to.
        confined: true,
    },
];

// These may have comments, whatever their extension.
const JSONC = /^[jt]sconfig(\..+)?\.json$/i;

// { server, language } for a file of this name, where the language is what the
// protocol calls it. Null if there is no server to look for. With no extension, its text
// may say, if that is given, and that it is a template.
export function serverFor(name, text = '') {
    const named = SERVERS.find(({ files = {} }) => Object.hasOwn(files, name));
    if (named) return { server: named, language: named.files[name] };

    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const server = SERVERS.find(({ languages }) => Object.hasOwn(languages, extension));

    if (!server) {
        const other = name.includes('.') ? null : SERVERS.find(({ firstLine }) => firstLine?.test(text.split('\n', 1)[0]));

        return other ? { server: other, language: Object.values(other.languages)[0] } : null;
    }

    if (server.template?.test(text)) return null;

    return { server, language: JSONC.test(name) ? 'jsonc' : server.languages[extension] };
}
