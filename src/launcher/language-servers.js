// The language servers, and the files each is for. `bundled` is where the copy is
// that comes with the app, if one does, and `tools` where others are that it runs,
// by the environment variable that tells it. A `command` that has none is the
// user's own, which may not be installed: clangd is not published for every
// processor, or gopls at all.
//
// Opening a folder should not run what is in it, so none is here that does by
// default, unless its options stop it.

const SERVERS = [
    {
        command: ['clangd'],
        languages: { c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hh: 'cpp', hpp: 'cpp', hxx: 'cpp' },
    },
    {
        // TypeScript has a server of its own from version 7.
        command: ['tsc', '--lsp', '--stdio'],
        bundled: 'typescript-{arch}/lib/tsc',
        languages: {
            js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascriptreact',
            ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescriptreact',
        },
    },
    {
        command: ['pyright-langserver', '--stdio'],
        bundled: 'pyright/langserver.index.js',
        languages: { py: 'python', pyi: 'python' },
    },
    {
        command: ['rust-analyzer'],
        bundled: 'rust-analyzer-{arch}/rust-analyzer',
        languages: { rs: 'rust' },
        // These would build and run the project's build scripts and macros.
        options: {
            cargo: { buildScripts: { enable: false } },
            procMacro: { enable: false },
            checkOnSave: false,
        },
    },
    {
        command: ['gopls'],
        languages: { go: 'go' },
    },
    {
        command: ['bash-language-server', 'start'],
        bundled: 'bash-language-server/node_modules/bash-language-server/out/cli.js',
        tools: { SHELLCHECK_PATH: 'shellcheck-{arch}/shellcheck' },
        languages: { sh: 'shellscript', bash: 'shellscript' },
    },
    {
        command: ['vscode-json-language-server', '--stdio'],
        bundled: 'vscode-json/jsonServerMain.js',
        languages: { json: 'json', jsonc: 'jsonc' },
    },
    {
        command: ['vscode-css-language-server', '--stdio'],
        bundled: 'vscode-css/cssServerMain.js',
        languages: { css: 'css', scss: 'scss' },
    },
];

// These may have comments, whatever their extension.
const JSONC = /^[jt]sconfig(\..+)?\.json$/i;

// { server, language } for a file of this name, where the language is what the
// protocol calls it. Null if there is no server to look for.
export function serverFor(name) {
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const server = SERVERS.find(({ languages }) => Object.hasOwn(languages, extension));
    if (!server) return null;

    return { server, language: JSONC.test(name) ? 'jsonc' : server.languages[extension] };
}
