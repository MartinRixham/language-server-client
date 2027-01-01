import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { folderApi } from '../src/launcher/folder.js';
import { removeTree } from './remove-tree.js';

describe('the folder api', () => {
    let directory;

    beforeEach(() => { directory = GLib.dir_make_tmp('lsc-test-XXXXXX'); });

    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    it('tells a folder from a file, and from nothing', () => {
        const path = GLib.build_filenamev([directory, 'a.txt']);
        GLib.file_set_contents(path, 'a');

        const api = folderApi('test');
        expect(api.folderAt(directory))
            .toEqual({ path: directory, name: GLib.path_get_basename(directory), repository: false });
        expect(api.folderAt(path)).toBeNull();
        expect(api.folderAt(`${path}.gone`)).toBeNull();
    });
});
