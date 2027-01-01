// What the window does with a file that is opened: colours it, by a grammar that the
// page has to load, and offers a language server that has to be downloaded.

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

    it('offers a language server in a bar below the code', async () => {
        // It is under way until the user answers, so there is no waiting for it.
        window.evaluate(`[...document.querySelectorAll('.tree-row')]
            .find((row) => row.querySelector('.name')?.textContent === 'a.scss').click()`);
        const offer = () => window.evaluate(`(() => {
            const bar = document.querySelector('.server-offer');
            const { bottom, height } = bar.getBoundingClientRect();
            const page = document.querySelector('.page:not([hidden])').getBoundingClientRect();

            return bar.hidden ? null : [bar.querySelector('.text').textContent, bottom === innerHeight,
                height > 0 && page.bottom === innerHeight - height];
        })()`);
        await expectWithin(SOON, offer,
            ['Install the CSS language server to find problems and definitions?', true, true]);
        await window.evaluate(`[...document.querySelectorAll('.server-offer button')]
            .find((button) => button.textContent.trim() === 'Install').click()`);
        await expectWithin(SOON, offer, null);
        await expectWithin(SOON, async () => agreed, [true]);
        await expectWithin(SOON, async () => (await coloured()).includes('property:color'), true);
    });
});
