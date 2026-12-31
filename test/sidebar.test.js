import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { sidebarApi } from '../src/launcher/sidebar.js';
import { removeTree } from './remove-tree.js';

describe('the width of the side bar', () => {
    let directory;

    beforeEach(() => { directory = GLib.dir_make_tmp('lsc-test-XXXXXX'); });
    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    it('is null until it is saved', () => {
        expect(sidebarApi('app', directory).sidebarWidth()).toBeNull();
    });

    it('is kept between runs', () => {
        sidebarApi('app', directory).saveSidebarWidth(320);
        expect(sidebarApi('app', directory).sidebarWidth()).toBe(320);
    });
});
