// A language server for the tests, run as a program: it finds a problem wherever
// a file says "bad". Its argument is how: 'push' tells of them unasked, 'pull'
// only when asked, and only the second time, and so with where "bad" is used or
// defined, which is where it is first, 'library' has that in a library, by names of
// its own, or one that leads out of it, 'moved' has it at /project/made/Thing, if its
// settings say that it can, 'late' finds nothing until it has said that it is ready,
// 'every' finds what is bad in all the files it has, 'behind' takes in a change only once
// it is asked for something else, 'settings' finds what is bad only in files of the kind that its settings name, if
// it was sent nothing more until it had answered that it has those, 'range' tells of what each change is in place of, 'list' tells of the files it has
// been given instead, 'beside' finds what is bad in the .fake beside each file that it is
// given, as it is on disk, before what is in that, 'build' what is bad in the build.fake of
// the folder, as it is on disk, when it starts and when it is told that it has changed, 'die' exits at the text "die", and 'gone' exits at once.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GioUnix from 'gi://GioUnix';
import System from 'system';

import { encodeMessage, MessageReader } from '../src/launcher/message-reader.js';

const [mode] = ARGV;

if (mode === 'gone') {
    System.exit(1);
}

const input = new GioUnix.InputStream({ fd: 0 });
const output = new GioUnix.OutputStream({ fd: 1 });
const reader = new MessageReader();
const texts = new Map();
let ready = false;
let settled = false;
let isLate = mode === 'late';
let behind = null;
let refused = false;
let modified = false;
let kind = null;

const send = (message) => output.write_all(encodeMessage({ jsonrpc: '2.0', ...message }), null);

const pulls = ['pull', 'every', 'behind'].includes(mode);

const names = () => [...texts.keys()].map((uri) => uri.slice(uri.lastIndexOf('/') + 1)).join();

const find = (uri) => (mode === 'settings' && !uri.endsWith(`.${kind}`)) ? [] : texts.get(uri).split('\n').flatMap((text, line) => {
    const character = text.indexOf('bad');

    return character < 0 ? [] : [{
        range: { start: { line, character }, end: { line, character: character + 3 } },
        severity: 1,
        message: mode === 'list' ? names() : `Bad ${ready ? '' : 'too early '}ü`,
        source: 'fake',
    }, { range: { start: { line, character }, end: { line, character } }, severity: 4, message: 'A hint' }];
});

// What is bad in a file on disk.
const takeSaved = (uri) => {
    const [, bytes] = Gio.File.new_for_uri(uri).load_contents(null);
    texts.set(uri, new TextDecoder().decode(bytes));
    send({ method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: find(uri) } });
    texts.delete(uri);
};

const take = (uri, version, text) => {
    texts.set(uri, text);

    if (mode === 'die' && text === 'die') {
        System.exit(1);
    }

    if (mode === 'beside') {
        takeSaved(uri.replace(/[^/]*$/, '.fake'));
    }

    if (!pulls) {
        // As some do, it escapes more than it must.
        send({
            method: 'textDocument/publishDiagnostics',
            params: { uri: uri.replace('(', '%28'), version, diagnostics: find(uri) },
        });
    }
};

const handlers = {
    'fake/text': ({ uri }) => ({ result: `bad ${uri}` }),
    initialize: ({ rootUri }) => {
        if (mode === 'build') {
            takeSaved(`${rootUri}/build.fake`);
        }

        return { result: { capabilities: pulls ? {
            diagnosticProvider: {}, referencesProvider: true, definitionProvider: true, hoverProvider: {},
        } : {} } };
    },
    'fake/built': ({ uri }) => takeSaved(uri),
    initialized: () => {
        // The answer would be taken for what was sent too soon.
        if (mode === 'settings') return;

        send({ id: 'config', method: 'workspace/configuration', params: { items: mode === 'moved' ? [{ section: 'fake' }] : [{}, {}] } });
    },
    'workspace/didChangeConfiguration': ({ settings }) => {
        GLib.usleep(100_000);
        kind = input.is_readable() ? null : settings.kind;

        return { error: { code: -32601, message: 'No such method' } };
    },
    'textDocument/didOpen': ({ textDocument: { uri, version, text } }) => take(uri, version, text),
    'textDocument/didChange': ({ textDocument: { uri, version }, contentChanges: [{ range, text }] }) => {
        if (mode === 'range') {
            send({ method: 'fake/changed', params: range });
        }

        if (mode === 'behind') {
            behind = [uri, version, text];
            return;
        }

        take(uri, version, text);
    },
    'textDocument/didClose': ({ textDocument: { uri } }) => { texts.delete(uri); },
    'lsc/settled': () => {
        take(...behind);

        return { error: { code: -32601, message: 'No such method' } };
    },
    'fake/names': () => ({ result: names() }),
    'textDocument/diagnostic': ({ textDocument: { uri } }) => {
        if (!refused) {
            refused = true;

            return { error: { code: -32802, message: 'Busy' } };
        }

        return { result: { kind: 'full', items: find(uri) } };
    },
    'textDocument/references': ({ textDocument: { uri }, position, context }) => {
        if (isLate) return { result: [] };

        if (!modified) {
            modified = true;

            return { error: { code: -32801, message: 'Modified' } };
        }

        const found = (mode === 'every' ? [...texts.keys()] : [uri]).flatMap((each) => find(each)
            .filter(({ severity }) => severity === 1).map(({ range }) => ({ uri: each, range })));
        const isThere = found.some(({ range: { start } }) =>
            start.line === position.line && start.character === position.character);

        return isThere && context.includeDeclaration
            ? { result: found }
            : { error: { code: 1, message: 'Nothing there' } };
    },
    'textDocument/definition': ({ textDocument: { uri }, position: { line } }) => {
        if (mode === 'moved') {
            const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };

            return { result: { uri: settled && uri.startsWith('file:///project/') ? 'file:///project/made/Thing' : 'file:///wrong', range } };
        }

        if (mode === 'library') {
            const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
            const there = uri.startsWith('fake:') ? 'fake://contents/a.jar/in/Other.java?' : 'fake://contents/a.jar/in%20it/Thing.class?a=/b';

            const wanted = [there, 'fake://contents/a.jar/%2E%2E/Thing.class', 'other:///some/where/b.jar!/in/Thing.kt'];

            return { result: { uri: wanted[line], range } };
        }

        const [{ range }] = find(uri);

        // The protocol has three forms for these.
        return { result: [
            null,
            { uri, range },
            [{ targetUri: uri, targetRange: { start: { line: 0, character: 0 }, end: range.end }, targetSelectionRange: range }],
        ][line] };
    },
    'textDocument/hover': ({ position: { line, character } }) => ({
        result: line ? null : { contents: { kind: 'markdown', value: `\`\`\`c\nint at${character}\n\`\`\`\nDocs.` } },
    }),
    shutdown: () => ({ result: null }),
    exit: () => System.exit(0),
};

for (;;) {
    const bytes = input.read_bytes(4096, null).toArray();
    if (!bytes.length) break;

    for (const { id, method, params, result } of reader.read(bytes)) {
        if (id === 'config') {
            ready = JSON.stringify(result) === '[null,null]';
            settled = result[0]?.a === 1;

            if (mode === 'late') {
                isLate = false;
                send({ method: 'fake/ready' });
            }
        }

        const response = handlers[method]?.(params);

        if (response) {
            send({ id, ...response });
        }
    }
}
