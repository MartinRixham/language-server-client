import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { projectIn } from '../src/launcher/project.js';
import { removeTree } from './remove-tree.js';

describe('what to tell a server of a folder', () => {
    const project = { names: ['made.json', 'build/made.json'], patterns: ['*.c'], options: (paths) => paths.toSorted() };
    let folder;

    const write = (name) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${name}`), 0o700);
        GLib.file_set_contents(`${folder}/${name}`, 'x\n');
    };

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        write('a ü.c');
        write('in/b.c');
        write('in/c.txt');
    });

    afterEach(() => removeTree(Gio.File.new_for_path(folder)));

    it('is of the files that match', async () => {
        expect(await projectIn(folder, project)).toEqual({ options: [`${folder}/a ü.c`, `${folder}/in/b.c`] });
    });

    for (const name of ['made.json', 'build/made.json', 'in/made.json', 'in/build/made.json']) {
        it(`is nothing if there is ${name}`, async () => {
            write(name);
            expect(await projectIn(folder, project)).toEqual({});
        });
    }

    it('is what is found, if there is something that says', async () => {
        const found = async (path) => ({ path });
        expect((await projectIn(folder, { ...project, found })).options).toHaveSize(2);
        write('in/made.json');
        expect(await projectIn(folder, { ...project, found })).toEqual({ options: { path: folder } });
        expect(await projectIn(`${folder}/in`, { ...project, found })).toEqual({ options: { path: `${folder}/in` } });
    });

    it('is nothing if a directory above says, or no file matches, or there is no need', async () => {
        expect(await projectIn(folder, { ...project, patterns: ['*.d'] })).toEqual({});
        expect(await projectIn(folder)).toEqual({});
        write('made.json');
        expect(await projectIn(`${folder}/in`, project)).toEqual({});
    });
});
