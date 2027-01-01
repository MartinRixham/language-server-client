// What the window shows when something else changes the folder: another editor, a
// build, or git in a terminal. It keeps the focus throughout, but for one test, so
// nothing but the change itself can have the app look again.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { removeTree } from '../remove-tree.js';
import { expectWithin, TestWindow } from './app-window.js';

// How soon a change must show, in milliseconds. Git alone takes some of it.
const IMMEDIATELY = 1000;

describe('integration/external-changes', () => {
    const window = new TestWindow();
    let directory;

    const at = (name) => GLib.build_filenamev([directory, name]);

    const write = (name, text) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(at(name)), 0o700);
        GLib.file_set_contents(at(name), text);
    };

    const git = (...args) => {
        const process = Gio.Subprocess.new(
            ['git', '-C', directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
                '-c', 'commit.gpgsign=false', ...args],
            Gio.SubprocessFlags.STDOUT_SILENCE);
        process.wait_check(null);
    };

    // The names in the tree, from the top down.
    const names = () => window.evaluate(
        `[...document.querySelectorAll('.tree-row:not([hidden]) .name')].map((name) => name.textContent)`);

    // A file's status in the tree: '' if it has not changed, or null if it has no row.
    const statusOf = (name) => window.evaluate(`[...document.querySelectorAll('.tree-row')]
        .find((row) => row.querySelector('.name')?.textContent === '${name}')?.dataset.status ?? null`);

    const editorText = () => window.evaluate(`document.querySelector('.source')?.value`);

    // The marks beside the lines of the open file that differ from what is committed.
    const lineMarks = () => window.evaluate(`[...document.querySelectorAll('.line-status [data-status]')]
        .map((mark) => mark.dataset.status).filter(Boolean)`);

    const soon = (read, expected) => expectWithin(IMMEDIATELY, read, expected);

    beforeAll(() => window.open());

    afterAll(() => window.close());

    // Each test has a repository of its own, with nothing changed in it.
    beforeEach(async () => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
        write('src/inner.txt', 'inner\n');
        write('a.txt', 'one\ntwo\n');
        write('b.txt', 'b\n');
        git('init', '-q');
        git('add', '.');
        git('commit', '-qm', 'First');
        await window.openFolder(directory);
        expect(await names()).toEqual(['src', 'a.txt', 'b.txt']);
    });

    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    it('shows a new file once the window has the focus again', async () => {
        await window.setFocused(false);
        write('new.txt', '');
        await window.setFocused(true);
        await soon(names, ['src', 'a.txt', 'b.txt', 'new.txt']);
    });

    describe('in the file tree', () => {
        it('shows a new file', async () => {
            write('new.txt', '');
            await soon(names, ['src', 'a.txt', 'b.txt', 'new.txt']);
        });

        it('shows a new file in an open directory', async () => {
            await window.click('src');
            expect(await names()).toEqual(['src', 'inner.txt', 'a.txt', 'b.txt']);
            write('src/new.txt', '');
            await soon(names, ['src', 'inner.txt', 'new.txt', 'a.txt', 'b.txt']);
        });

        it('shows a new file in a new directory', async () => {
            write('lib/first.txt', '');
            await soon(names, ['lib', 'src', 'a.txt', 'b.txt']);
            await window.click('lib');
            write('lib/second.txt', '');
            await soon(names, ['lib', 'first.txt', 'second.txt', 'src', 'a.txt', 'b.txt']);
        });

        it('takes away a deleted file', async () => {
            GLib.unlink(at('b.txt'));
            await soon(names, ['src', 'a.txt']);
        });

        it('shows a renamed file by its new name', async () => {
            GLib.rename(at('b.txt'), at('c.txt'));
            await soon(names, ['src', 'a.txt', 'c.txt']);
        });

        it('marks a file that has changed', async () => {
            expect(await statusOf('a.txt')).toBe('');
            write('a.txt', 'one\n2\n');
            await soon(() => statusOf('a.txt'), 'modified');
        });

        it('marks a closed directory with a change inside it', async () => {
            expect(await statusOf('src')).toBe('');
            write('src/inner.txt', 'changed\n');
            await soon(() => statusOf('src'), 'modified');
        });
    });

    describe('in the open file', () => {
        beforeEach(async () => {
            await window.click('a.txt');
            expect(await editorText()).toBe('one\ntwo');
            expect(await lineMarks()).toEqual([]);
        });

        it('shows its new text', async () => {
            write('a.txt', 'one\n2\n');
            await soon(editorText, 'one\n2');
        });

        it('marks the lines that have changed', async () => {
            write('a.txt', 'one\n2\n');
            await soon(async () => (await lineMarks()).length, 1);
        });
    });

    // These leave the files themselves as they are.
    describe('when git changes only the repository', () => {
        beforeEach(async () => {
            write('a.txt', 'one\n2\n');
            await window.openFolder(directory);
            await window.click('a.txt');
            expect(await statusOf('a.txt')).toBe('modified');
            expect((await lineMarks()).length).toBe(1);
        });

        it('marks a staged file as staged', async () => {
            git('add', 'a.txt');
            await soon(() => statusOf('a.txt'), 'staged');
        });

        it('takes the marks off a committed file and its lines', async () => {
            git('commit', '-qam', 'Second');
            await soon(() => statusOf('a.txt'), '');
            await soon(lineMarks, []);
        });
    });
});
