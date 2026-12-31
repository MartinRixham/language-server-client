import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { usageSnippets } from '../src/launcher/usages.js';
import { removeTree } from './remove-tree.js';

describe('the code around usages', () => {
    let directory;

    const usage = (path, line, column, length = 3) => ({
        path, start: { line, column }, end: { line, column: column + length },
    });

    const find = (usages, texts, folder = '/project') => usageSnippets(usages, folder, (path) => texts[path]);

    beforeEach(() => { directory = GLib.dir_make_tmp('lsc-test-XXXXXX'); });

    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    it('is in order, joined where it meets, with every usage once', async () => {
        const path = '/project/src/a.js';
        const text = '1\n2\nfoo foo\r\n4\n5\n6\nfoo\n8\n9\n10\n11\n12\nfoo';
        const usages = [usage(path, 12, 0), usage(path, 2, 4), usage(path, 2, 0), usage(path, 6, 0), usage(path, 2, 0)];
        const { files, more } = await find(usages, { [path]: text });

        expect(more).toBe(false);
        expect(files).toEqual([{
            name: 'src/a.js',
            snippets: [
                {
                    line: 1,
                    lines: ['1', '2', 'foo foo', '4', '5', '6', 'foo', '8', '9'],
                    matches: [
                        { line: 3, column: 0, length: 3, shownAt: 0 },
                        { line: 3, column: 4, length: 3, shownAt: 4 },
                        { line: 7, column: 0, length: 3, shownAt: 0 },
                    ],
                },
                { line: 11, lines: ['11', '12', 'foo'], matches: [{ line: 13, column: 0, length: 3, shownAt: 0 }] },
            ],
        }]);
    });

    it('keeps the lines whole where two usages are beside each other', async () => {
        const { files } = await find([usage('/project/a', 0, 0), usage('/project/a', 1, 0)], { '/project/a': 'foo\nfoo\nx' });
        expect(files[0].snippets.map(({ line, lines }) => [line, lines])).toEqual([[1, ['foo', 'foo', 'x']]]);
    });

    it('is read from disk if the file is not open, and left out if it is gone', async () => {
        const path = `${directory}/a`;
        GLib.file_set_contents(path, 'ü foo');
        spyOn(globalThis, 'logError');
        const { files } = await find([usage(path, 0, 2), usage(`${directory}/gone`, 0, 0), usage(path, 9, 0)], {}, directory);
        expect(files.map(({ name }) => name)).toEqual(['a']);
        expect(files[0].snippets[0].lines).toEqual(['ü foo']);
    });

    it('has the whole path of a file outside the folder', async () => {
        const { files } = await find([usage('/projects/a', 0, 0)], { '/projects/a': 'foo' });
        expect(files[0].name).toBe('/projects/a');
    });

    it('cuts a long line to what is around the usage', async () => {
        const text = `${'-'.repeat(5000)}foo${'-'.repeat(5000)}`;
        const { files } = await find([usage('/project/a', 0, 5000)], { '/project/a': text });
        const { lines: [line], matches: [{ column, shownAt }] } = files[0].snippets[0];
        expect(line.length).toBe(300);
        expect(column).toBe(5000);
        expect(line.slice(shownAt, shownAt + 3)).toBe('foo');
    });

    it('stops at a number of usages', async () => {
        const usages = Array.from({ length: 301 }, (_, i) => usage('/project/a', i, 0));
        const { files, more } = await find(usages, { '/project/a': 'foo\n'.repeat(301) });
        expect(files[0].snippets[0].matches.length).toBe(300);
        expect(more).toBe(true);
    });
});
