import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { filesMentioning, nameAt, placesOf, withDeclared, withLinked } from '../src/launcher/mentions.js';
import { removeTree } from './remove-tree.js';

const at = (path, line, column) => ({ path, start: { line, column }, end: { line, column: column + 3 } });

describe('where a name is mentioned', () => {
    it('is by the name that a cursor is in, or beside', () => {
        const text = 'a\r\n  $été.x;';
        expect([2, 4, 6].map((column) => nameAt(text, 1, column))).toEqual(['$été', '$été', '$été']);
        expect(nameAt(text, 1, 7)).toBe('x');
        expect(nameAt(text, 1, 0)).toBeNull();
        expect(nameAt(text, 9, 0)).toBeNull();
    });

    it('is where it is whole', () => {
        expect(placesOf('foo food\n foo.foo', 'foo').map(({ start }) => [start.line, start.column]))
            .toEqual([[0, 0], [1, 1], [1, 5]]);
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

            // Those with no extension are only there by their text.
            GLib.file_set_contents(`${folder}/in/run`, '#!/bin/sh\nfoo');
            GLib.file_set_contents(`${folder}/NOTES`, 'foo');
            expect((await filesMentioning(folder, 'foo', ['sh'], /^#!/)).map(({ path }) => path)).toEqual([`${folder}/in/run`]);
        }
        finally {
            removeTree(Gio.File.new_for_path(folder));
        }
    });

    it('is a usage if it leads to the same definition, even by way of another', async () => {
        const defined = at('/a.js', 0, 0);
        const required = at('/b.js', 0, 0);
        const used = at('/b.js', 1, 0);
        const other = at('/c.js', 1, 0);
        const definitions = new Map([[required, [defined]], [used, [required]], [other, [at('/c.js', 0, 0)]]]);

        const find = (asked, usages) => withLinked(asked, usages, [defined, required, used, other],
            async (mention) => definitions.get(mention) ?? []);

        expect(await find(defined, [defined])).toEqual([defined, required, used]);
        // From where it is used, too.
        expect(await find(used, [required, used])).toEqual([required, used, defined]);
    });

    it('is a usage if it is of what declares the types of the same thing', async () => {
        const js = { path: '/a.js', text: 'export function foo() {}' };
        const ts = { path: '/a.d.ts', text: '// foo\nexport function foo(): void;' };
        const [inJs, inTs, used] = [at('/a.js', 0, 16), at('/a.d.ts', 1, 16), at('/b.js', 0, 0)];
        const findUsages = async (path) => (path === '/a.js' ? [inJs] : [inTs, used]);

        expect(await withDeclared([inJs], 'foo', [js, ts], findUsages)).toEqual([inJs, inTs, used]);
        expect(await withDeclared([inTs, used], 'foo', [js, ts], findUsages)).toEqual([inTs, used, inJs]);
        // Not if it is only by the same name, or there is no other.
        expect(await withDeclared([at('/a.js', 0, 0)], 'foo', [js, ts], findUsages)).toHaveSize(1);
        expect(await withDeclared([inJs], 'foo', [js], findUsages)).toEqual([inJs]);
    });
});
