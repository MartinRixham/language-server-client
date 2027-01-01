// What the window does with a file that is opened: colours it, by a grammar that the
// page has to load, and asks the user of a language server that has to be downloaded.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { removeTree } from '../remove-tree.js';
import { expectWithin, TestWindow } from './app-window.js';

const SOON = 5000;

describe('integration/open-file', () => {
    const agreed = [];
    const window = new TestWindow(async (server, folder, get) => {
        await get();
        return null;
    }, async () => null, { get: async (server, { agrees }) => { agreed.push(await agrees()); } });
    let directory;

    beforeAll(async () => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
        GLib.file_set_contents(`${directory}/a.scss`, '$a: 1px;\n.c { color: $a; }\n');
        GLib.file_set_contents(`${directory}/a.ini`, '[a]\nb = c\n');
        await window.open();
        await window.openFolder(directory);
    });

    afterAll(() => {
        window.close();
        removeTree(Gio.File.new_for_path(directory));
    });

    const coloured = () => window.evaluate(`[...document.querySelectorAll('pre span[class], code span[class]')]
        .map((span) => span.className + ':' + span.textContent)`);

    it('colours it by its grammar', async () => {
        await window.click('a.ini');
        await expectWithin(SOON, async () => (await coloured()).includes('property:b'), true);
    });

    it('asks before a language server is downloaded', async () => {
        // It is under way until the user answers, so there is no waiting for it.
        window.evaluate(`[...document.querySelectorAll('.tree-row')]
            .find((row) => row.querySelector('.name')?.textContent === 'a.scss').click()`);
        await expectWithin(SOON, async () => window.question, 'Download Language Servers?');
        window.answer('_Download');
        await expectWithin(SOON, async () => agreed, [true]);
        await expectWithin(SOON, async () => (await coloured()).includes('property:color'), true);
    });
});
