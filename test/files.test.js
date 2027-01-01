import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { fileApi, isRepository } from '../src/launcher/files.js';
import { removeTree } from './remove-tree.js';

const directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
const at = (name) => GLib.build_filenamev([directory, name]);
const files = fileApi();
afterAll(() => removeTree(Gio.File.new_for_path(directory)));

it('lists directories first, by name, without .git', async () => {
    for (const name of ['src', '.git']) GLib.mkdir_with_parents(at(name), 0o700);
    for (const name of ['b10.js', 'b9.js', 'A.js']) GLib.file_set_contents(at(name), '');

    const entries = await files.listDirectory(directory);
    expect(entries.map(({ name }) => name)).toEqual(['src', 'A.js', 'b9.js', 'b10.js']);
    expect(entries[0]).toEqual({ name: 'src', path: at('src'), directory: true });
});

it('collapses directories that have only another in them', async () => {
    const top = at('chains');
    const inTop = (name) => GLib.build_filenamev([top, name]);
    for (const name of ['a/b/c', 'file/d', 'two/e', 'two/f', 'repo/.git', 'repo/g', 'loop', 'to/h']) {
        GLib.mkdir_with_parents(inTop(name), 0o700);
    }
    GLib.file_set_contents(inTop('a/b/c/x.txt'), '');
    GLib.file_set_contents(inTop('file/y.txt'), '');
    for (const [link, target] of [['loop/back', '.'], ['link', 'to']]) {
        Gio.File.new_for_path(inTop(link)).make_symbolic_link(target, null);
    }

    const listed = [];
    const entries = await fileApi((path) => listed.push(path)).listDirectory(top);
    expect(entries.map(({ name }) => name)).toEqual(['a/b/c', 'file', 'link', 'loop', 'repo', 'to/h', 'two']);
    expect(entries[0]).toEqual({ name: 'a/b/c', path: inTop('a/b/c'), directory: true, top: inTop('a') });
    expect(listed.sort()).toEqual([top, inTop('a'), inTop('a/b'), inTop('to')]);
});

it('writes back what it read, a byte order mark included', async () => {
    const original = '\uFEFFgrüße\r\n\tend';
    GLib.file_set_contents(at('text'), original);

    const { text, etag } = await files.readFile(at('text'));
    expect(text).toBe(original);
    await files.writeFile(at('text'), text, etag);
    expect([...GLib.file_get_contents(at('text'))[1]]).toEqual([...new TextEncoder().encode(original)]);
});

it('saves twice running, but not over a change made elsewhere', async () => {
    GLib.file_set_contents(at('shared'), 'one');
    const { etag } = await files.readFile(at('shared'));
    const first = await files.writeFile(at('shared'), 'two', etag);
    const second = await files.writeFile(at('shared'), 'three', first.etag);

    // The etag is the modification time, and two writes within one tick of the
    // kernel's clock can share that.
    GLib.usleep(20000);
    GLib.file_set_contents(at('shared'), 'theirs');
    expect(await files.writeFile(at('shared'), 'mine', second.etag)).toEqual({ conflict: true });
    expect((await files.readFile(at('shared'))).text).toBe('theirs');

    await files.writeFile(at('shared'), 'mine', null);
    expect((await files.readFile(at('shared'))).text).toBe('mine');
});

it('refuses binary files and directories', async () => {
    GLib.file_set_contents(at('latin1'), new Uint8Array([0x67, 0xfc]));
    GLib.file_set_contents(at('nul'), new Uint8Array([0x67, 0]));
    await expectAsync(files.readFile(at('latin1'))).toBeRejectedWithError(/Not a text file/);
    await expectAsync(files.readFile(at('nul'))).toBeRejectedWithError(/Not a text file/);
    await expectAsync(files.readFile(at('src'))).toBeRejectedWithError(/Not a regular file/);
});

it('knows a repository by its .git, be it a directory or a file', () => {
    for (const name of ['clone/.git', 'worktree', 'plain']) GLib.mkdir_with_parents(at(name), 0o700);
    GLib.file_set_contents(at('worktree/.git'), 'gitdir: elsewhere');

    expect(['clone', 'worktree', 'plain'].map((name) => isRepository(at(name)))).toEqual([true, true, false]);
});
