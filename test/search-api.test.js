import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { searchApi } from '../src/launcher/search.js';
import { removeTree } from './remove-tree.js';

describe('searching a folder', () => {
    let directory;
    let api;

    const write = (name, contents) => {
        const path = GLib.build_filenamev([directory, name]);
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
        GLib.file_set_contents(path, contents);
    };

    beforeEach(() => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
        api = searchApi();
    });

    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    const git = (...args) => Gio.Subprocess.new(['git', '-C', directory, ...args],
        Gio.SubprocessFlags.STDOUT_SILENCE).wait(null);

    it('lists every file but the ignored, in a repository or not', async () => {
        write('.gitignore', 'out/\n');
        write('empty', '');
        write('src/ü.js', 'x');
        write('image', new Uint8Array([1, 0, 2]));
        write('out/made', 'x');
        const names = ['.gitignore', 'empty', 'image', 'src/ü.js'];
        expect((await api.listFiles(directory)).sort()).toEqual(names);

        git('init', '-q');
        expect((await api.listFiles(directory)).sort()).toEqual(names);
    });

    it('lists nothing in an empty folder', async () => {
        expect(await api.listFiles(directory)).toEqual([]);
    });

    it('gives the lines around each match, joined where they meet', async () => {
        write('a', '1\n2\n3\nü Foo\r\n5\nfoo\n7\n8\n9\n10\n11\n12\n-foo');
        expect(await api.searchText(directory, 'foo')).toEqual({
            files: [{
                name: 'a',
                snippets: [
                    {
                        line: 2,
                        lines: ['2', '3', 'ü Foo', '5', 'foo', '7', '8'],
                        matches: [{ line: 4, column: 2 }, { line: 6, column: 0 }],
                    },
                    { line: 11, lines: ['11', '12', '-foo'], matches: [{ line: 13, column: 1 }] },
                ],
            }],
            more: false,
        });
    });

    it('takes the text as it is, even like an option or a pattern', async () => {
        write('a', 'x --all .*');
        expect((await api.searchText(directory, '--all .*')).files.length).toBe(1);
        expect((await api.searchText(directory, 'x.*')).files).toEqual([]);
    });

    it('cuts a long line to what is around the match', async () => {
        write('a', `${'-'.repeat(5000)}foo${'-'.repeat(5000)}`);
        const { files: [{ snippets: [{ lines, matches }] }] } = await api.searchText(directory, 'foo');
        expect(lines[0].length).toBe(300);
        expect(lines[0]).toContain('foo');
        expect(matches).toEqual([{ line: 1, column: 5000 }]);
    });

    it('stops at a number of matches', async () => {
        write('a', 'foo\n'.repeat(1000));
        const { files, more } = await api.searchText(directory, 'foo');
        expect(files[0].snippets[0].matches.length).toBe(300);
        expect(more).toBe(true);
    });

    it('gives up a search when another starts', async () => {
        write('a', 'foo bar');
        const first = api.searchText(directory, 'foo');
        const second = api.searchText(directory, 'bar');
        expect(await first).toBeNull();
        expect((await second).files.length).toBe(1);
    });

    it('rejects if the folder is gone', async () => {
        await expectAsync(api.searchText(`${directory}/gone`, 'foo')).toBeRejected();
        await expectAsync(api.listFiles(`${directory}/gone`)).toBeRejected();
    });
});
