import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { filesMentioning, nameAt } from '../src/launcher/mentions.js';
import { removeTree } from './remove-tree.js';

describe('where a name is mentioned', () => {
    it('is by the name that a cursor is in, or beside', () => {
        const text = 'a\r\n  $été.x;';
        expect([2, 4, 6].map((column) => nameAt(text, 1, column))).toEqual(['$été', '$été', '$été']);
        expect(nameAt(text, 1, 7)).toBe('x');
        expect(nameAt(text, 1, 0)).toBeNull();
        expect(nameAt(text, 9, 0)).toBeNull();
    });

    it('is in the files of a language, but not in packages, or what Git ignores', async () => {
        const folder = GLib.Dir.make_tmp('lsc-XXXXXX');

        try {
            for (const [name, text] of Object.entries({
                '.gitignore': 'out\n',
                'a.js': 'foo',
                'in/b.ts': 'let foo;',
                'c.js': 'food',
                'd.txt': 'foo',
                'out/e.js': 'foo',
                'node_modules/f/f.js': 'foo',
            })) {
                GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${name}`), 0o700);
                GLib.file_set_contents(`${folder}/${name}`, text);
            }

            const found = await filesMentioning(folder, 'foo', ['js', 'ts']);
            expect(found.toSorted((a, b) => (a.path < b.path ? -1 : 1))).toEqual([
                { path: `${folder}/a.js`, text: 'foo' },
                { path: `${folder}/in/b.ts`, text: 'let foo;' },
            ]);
        }
        finally {
            removeTree(Gio.File.new_for_path(folder));
        }
    });
});
