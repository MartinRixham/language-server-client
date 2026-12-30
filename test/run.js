// The unit tests: gjs -m test/run.js. Prints TAP for meson.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import { detectIndent, indentAt, indentLines, unindentLines } from '../src/frontend/indent.js';
import { highlight, languageOf } from '../src/frontend/highlight.js';
import { fileApi } from '../src/launcher/files.js';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function equal(actual, expected) {
    const [a, b] = [actual, expected].map((value) => JSON.stringify(value));
    if (a !== b) throw new Error(`expected ${b}, got ${a}`);
}

async function rejects(promise, pattern) {
    const error = await promise.then(() => null, (e) => e);
    if (!pattern.test(String(error))) throw new Error(`expected ${pattern}, got ${error}`);
}

const directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
const at = (name) => GLib.build_filenamev([directory, name]);
const files = fileApi();

test('lists directories first, by name, without .git', async () => {
    for (const name of ['src', '.git']) GLib.mkdir_with_parents(at(name), 0o700);
    for (const name of ['b10.js', 'b9.js', 'A.js']) GLib.file_set_contents(at(name), '');

    const entries = await files.listDirectory(directory);
    equal(entries.map(({ name }) => name), ['src', 'A.js', 'b9.js', 'b10.js']);
    equal(entries[0], { name: 'src', path: at('src'), directory: true });
});

test('writes back what it read, a byte order mark included', async () => {
    const original = '\uFEFFgrüße\r\n\tend';
    GLib.file_set_contents(at('text'), original);

    const { text, etag } = await files.readFile(at('text'));
    equal(text, original);
    await files.writeFile(at('text'), text, etag);
    equal([...GLib.file_get_contents(at('text'))[1]], [...new TextEncoder().encode(original)]);
});

test('saves twice running, but not over a change made elsewhere', async () => {
    GLib.file_set_contents(at('shared'), 'one');
    const { etag } = await files.readFile(at('shared'));
    const first = await files.writeFile(at('shared'), 'two', etag);
    const second = await files.writeFile(at('shared'), 'three', first.etag);

    GLib.file_set_contents(at('shared'), 'theirs');
    equal(await files.writeFile(at('shared'), 'mine', second.etag), { conflict: true });
    equal((await files.readFile(at('shared'))).text, 'theirs');

    await files.writeFile(at('shared'), 'mine', null);
    equal((await files.readFile(at('shared'))).text, 'mine');
});

test('refuses binary files and directories', async () => {
    GLib.file_set_contents(at('latin1'), new Uint8Array([0x67, 0xfc]));
    GLib.file_set_contents(at('nul'), new Uint8Array([0x67, 0]));
    await rejects(files.readFile(at('latin1')), /Not a text file/);
    await rejects(files.readFile(at('nul')), /Not a text file/);
    await rejects(files.readFile(at('src')), /Not a regular file/);
});

test('detects indentation', () => {
    equal(detectIndent('a\n  b\n    c'), '  ');
    equal(detectIndent('a\n\tb'), '\t');
    equal(detectIndent('/*\n * a\n */'), '    ');
});

test('indents and unindents lines', () => {
    equal(indentAt('a\n    b', 7), '    ');
    equal(indentAt('a\n    b', 4), '  ');
    equal(indentLines('a\n\n  b', '  '), '  a\n\n    b');
    equal(unindentLines('    a\n b\n\tc\nd', '  '), '  a\nb\nc\nd');
});

test('highlights code, and escapes it', () => {
    equal(highlight('if (a1 < 2) // <b>', languageOf('x.js')),
        '<span class="keyword">if</span> (a1 &lt; <span class="number">2</span>) <span class="comment">// &lt;b&gt;</span>');
    equal(highlight('"<img>" \'a', languageOf('x.rs')), '<span class="string">"&lt;img&gt;"</span> \'a');
    equal(highlight('<a> & if', languageOf('notes')), '&lt;a&gt; &amp; if');
    equal(highlight('<p>it\'s</p>', languageOf('x.html')),
        '<span class="keyword">&lt;p</span><span class="keyword">&gt;</span>it\'s<span class="keyword">&lt;/p</span><span class="keyword">&gt;</span>');
});

function removeTree(file) {
    if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY) {
        for (const info of file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)) {
            removeTree(file.get_child(info.get_name()));
        }
    }
    file.delete(null);
}

print(`TAP version 13\n1..${tests.length}`);
let failed = 0;
for (const [i, { name, fn }] of tests.entries()) {
    try {
        await fn();
        print(`ok ${i + 1} - ${name}`);
    }
    catch (e) {
        failed++;
        print(`not ok ${i + 1} - ${name}\n  # ${e}`);
    }
}

removeTree(Gio.File.new_for_path(directory));
System.exit(failed ? 1 : 0);
