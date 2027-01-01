import './fake-frontend.js';
import { FakeElement } from './fake-element.js';
import { FileTree } from '../src/frontend/file-tree.js';

const file = (path) => ({ name: path.split('/').pop(), path, directory: false });
const directory = (path) => ({ ...file(path), directory: true });

const directories = {
    '/project': [directory('/project/src'), file('/project/README.md')],
    '/project/src': [directory('/project/src/html'), file('/project/src/app.js')],
    '/project/src/html': [file('/project/src/html/index.html')],
};

// Lets everything that is not waiting for a held listing finish.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const paths = (rows) => rows.map((row) => row.path);

const click = async (row) => {
    row.row().click();
    await settle();
};

describe('the file tree', () => {
    let originalApp;
    let listDirectory;
    let gitStatus;
    let opened;
    let errors;
    let tree;

    beforeEach(async () => {
        originalApp = globalThis.app;
        listDirectory = async (path) => directories[path];
        gitStatus = async () => [];
        globalThis.app = {
            api: { call: (name, path, files) => (name === 'gitStatus' ? gitStatus(path, files) : listDirectory(path)) },
        };

        opened = [];
        errors = [];
        tree = new FileTree((path, name) => opened.push([path, name]), (error) => errors.push(error));
        await tree.openFolder({ path: '/project', name: 'project' });
    });

    afterEach(() => {
        globalThis.app = originalApp;
    });

    describe('when a file is saved', () => {
        const README = '/project/README.md';
        let asked;
        let listed;

        // Has git give these entries for the whole folder, and for files alone.
        const give = (all, some) => {
            gitStatus = async (_, files) => {
                asked.push(files);

                return files ? some : all;
            };
        };

        const statuses = () => tree.treeRows.map((row) => row.status);

        beforeEach(async () => {
            asked = [];
            listed = 0;
            give([{ path: '/project/src/app.js', status: 'modified' }], [{ path: README, status: 'modified' }]);
            await tree.refresh();
            asked = [];
            listDirectory = async (path) => {
                listed++;

                return directories[path];
            };
        });

        it('looks at that file alone, and keeps the status of others', async () => {
            await tree.refreshFile(README);
            expect(asked).toEqual([[README]]);
            expect(listed).toBe(0);
            expect(statuses()).toEqual(['modified', 'modified']);
        });

        it('looks at everything if git says nothing of the file, as in a submodule', async () => {
            give([], []);
            await tree.refreshFile(README);
            expect(asked).toEqual([[README], undefined]);
            expect(statuses()).toEqual([null, null]);
        });

        it('looks at everything if the file has no row, or is one of git\'s own', async () => {
            await tree.refreshFile('/project/new');
            expect(asked).toEqual([undefined]);
            await tree.refreshFile('/project/.gitignore');
            expect(asked).toEqual([undefined, undefined]);
        });

        it('looks at everything if git fails', async () => {
            gitStatus = async (_, files) => {
                if (files) throw new Error('beyond a symbolic link');

                return [{ path: README, status: 'staged' }];
            };
            await tree.refreshFile(README);
            expect(statuses()).toEqual([null, 'staged']);
        });
    });

    it('has the folder\'s rows at the top, with directories closed', () => {
        expect(paths(tree.treeRows)).toEqual(['/project/src', '/project/README.md']);
        expect(tree.treeRows[0].expanded).toBe(false);
        expect(tree.treeRows[0].children.length).toBe(0);
    });

    it('puts a directory\'s rows inside it, one level deeper', async () => {
        const [src] = tree.treeRows;
        await click(src);
        await click(src.children[0]);

        expect(tree.treeRows.length).toBe(2);
        expect(src.expanded).toBe(true);
        expect(paths(src.children)).toEqual(['/project/src/html', '/project/src/app.js']);
        expect(src.children[0].depth).toBe(1);
        expect(paths(src.children[0].children)).toEqual(['/project/src/html/index.html']);
        expect(src.children[0].children[0].depth).toBe(2);
    });

    it('empties a directory that is closed, and those in it stay closed', async () => {
        const [src] = tree.treeRows;
        await click(src);
        await click(src.children[0]);
        await click(src);
        expect(src.expanded).toBe(false);
        expect(src.children.length).toBe(0);

        await click(src);
        expect(src.children.length).toBe(2);
        expect(src.children[0].expanded).toBe(false);
    });

    it('opens a file that is clicked, however deep', async () => {
        const [src, readme] = tree.treeRows;
        await click(src);
        await click(readme);
        await click(src.children[1]);

        expect(opened).toEqual([['/project/README.md', 'README.md'], ['/project/src/app.js', 'app.js']]);
    });

    it('leaves a directory empty if it is closed while it loads', async () => {
        const [src] = tree.treeRows;
        let finish;
        listDirectory = () => new Promise((resolve) => { finish = resolve; });

        await click(src);
        await click(src);
        finish(directories['/project/src']);
        await settle();

        expect(src.expanded).toBe(false);
        expect(src.children.length).toBe(0);
    });

    it('fills a directory once if it is closed and opened again while it loads', async () => {
        const [src] = tree.treeRows;
        const finish = [];
        listDirectory = () => new Promise((resolve) => { finish.push(resolve); });

        await click(src);
        await click(src);
        await click(src);
        expect(finish.length).toBe(2);
        finish.forEach((resolve) => resolve(directories['/project/src']));
        await settle();

        expect(src.expanded).toBe(true);
        expect(src.children.length).toBe(2);
    });

    it('closes a directory that cannot be read, and reports why', async () => {
        const [src] = tree.treeRows;
        const error = new Error('Permission denied');
        listDirectory = async () => { throw error; };
        await click(src);

        expect(src.expanded).toBe(false);
        expect(errors).toEqual([error]);
    });

    it('marks the selected and modified files, however deep', async () => {
        const [src, readme] = tree.treeRows;
        await click(src);
        const app = src.children[1];

        tree.select(readme.path);
        tree.select(app.path);
        tree.setModified(app.path, true);
        expect([readme.selected, app.selected]).toEqual([false, true]);
        expect([readme.modified, app.modified]).toEqual([false, true]);

        tree.setModified(app.path, false);
        expect(app.modified).toBe(false);
    });

    it('opens the directories that the selected file is in', async () => {
        const [src] = tree.treeRows;
        await tree.select('/project/src/html/index.html');

        expect([src.expanded, src.children[0].expanded]).toEqual([true, true]);
        expect(src.children[0].children[0].selected).toBe(true);

        await click(src);
        await tree.select('/project/src/app.js');
        expect(src.children.map((row) => row.selected)).toEqual([false, true]);
        expect(src.children[0].expanded).toBe(false);
    });

    it('waits for a directory that is already loading to show the selected file', async () => {
        const [src] = tree.treeRows;
        const finish = [];
        listDirectory = () => new Promise((resolve) => { finish.push(resolve); });
        await click(src);
        const selected = tree.select('/project/src/html/index.html');
        await settle();
        expect(finish.length).toBe(1);

        listDirectory = async (path) => directories[path];
        finish[0](directories['/project/src']);
        await selected;
        expect(src.children[0].children[0].selected).toBe(true);
    });

    it('opens no more directories once another file is selected', async () => {
        const [src, readme] = tree.treeRows;
        const selected = tree.select('/project/src/html/index.html');
        await tree.select(readme.path);
        await selected;

        expect(src.children[0].expanded).toBe(false);
        expect(readme.selected).toBe(true);
    });

    it('opens nothing for a file that is not in the folder', async () => {
        await tree.select('/project/src2/app.js');
        await tree.select(null);
        expect(tree.treeRows[0].expanded).toBe(false);
    });

    it('marks files whose directory is opened again', async () => {
        const [src] = tree.treeRows;
        await tree.select('/project/src/app.js');
        tree.setModified('/project/src/app.js', true);
        await click(src);
        await click(src);

        expect(src.children.map((row) => row.selected)).toEqual([false, true]);
        expect(src.children.map((row) => row.modified)).toEqual([false, true]);
    });

    it('shows the Git status of rows, and of those loaded later', async () => {
        const [src, readme] = tree.treeRows;
        gitStatus = async () => [{ path: '/project/src/app.js', status: 'modified' }];
        await tree.refresh();
        expect([src.status, readme.status]).toEqual(['modified', null]);

        await click(src);
        expect(src.children.map((row) => row.status)).toEqual([null, 'modified']);

        gitStatus = async () => [];
        await tree.refresh();
        expect([src.status, src.children[1].status]).toEqual([null, null]);
    });

    it('shows the worst problem in files, and in the directories they are in', async () => {
        const [src, readme] = tree.treeRows;
        const problems = (rows) => rows.map((row) => row.problem);
        tree.setProblem('/project/src/html/index.html', 'warning');
        expect(problems([src, readme])).toEqual(['warning', null]);
        tree.setProblem('/project/src/app.js', 'error');
        expect(problems([src, readme])).toEqual(['error', null]);

        await click(src);
        expect(problems(src.children)).toEqual(['warning', 'error']);

        tree.setProblem('/project/src/app.js', null);
        expect(problems([src, ...src.children])).toEqual(['warning', 'warning', null]);

        await tree.openFolder({ path: '/project', name: 'project' });
        expect(problems(tree.treeRows)).toEqual([null, null]);
    });

    it('shows the Git status if it arrives together with the rows', async () => {
        const finish = {};
        listDirectory = () => new Promise((resolve) => { finish.rows = resolve; });
        gitStatus = () => new Promise((resolve) => { finish.status = resolve; });
        const answer = () => {
            finish.rows([file('/project/src/app.js')]);
            finish.status([{ path: '/project/src/app.js', status: 'modified' }]);
        };

        const opened = tree.openFolder({ path: '/project/src', name: 'src' });
        answer();
        await opened;
        await settle();
        expect(tree.treeRows[0].status).toBe('modified');

        listDirectory = async (path) => directories[path];
        gitStatus = async () => [];
        await tree.openFolder({ path: '/project', name: 'project' });
        await settle();
        const [src] = tree.treeRows;
        listDirectory = (path) => (path === '/project/src'
            ? new Promise((resolve) => { finish.rows = resolve; }) : directories[path]);
        gitStatus = () => new Promise((resolve) => { finish.status = resolve; });
        src.row().click();
        tree.refresh();
        answer();
        await settle();
        expect(src.children[0].status).toBe('modified');
    });

    it('looks once more if asked while git is running', async () => {
        const finish = [];
        gitStatus = () => new Promise((resolve) => { finish.push(resolve); });
        const refreshed = tree.refresh();
        tree.refresh();
        tree.refresh();
        expect(finish.length).toBe(1);

        finish[0]([]);
        await settle();
        expect(finish.length).toBe(2);
        finish[1]([{ path: '/project/README.md', status: 'added' }]);
        await refreshed;
        expect(finish.length).toBe(2);
        expect(tree.treeRows[1].status).toBe('added');
    });

    it('ignores the status of a folder that is no longer open', async () => {
        const finish = [];
        gitStatus = () => new Promise((resolve) => { finish.push(resolve); });
        tree.refresh();
        directories['/other'] = [file('/project/README.md')];
        await tree.openFolder({ path: '/other', name: 'other' });

        finish[0]([{ path: '/project/README.md', status: 'modified' }]);
        await settle();
        expect(tree.treeRows[0].status).toBe(null);
        expect(finish.length).toBe(2);
        finish[1]([]);
    });

    it('keeps working after git fails', async () => {
        gitStatus = async () => { throw new Error('index file corrupt'); };
        await tree.refresh();
        expect(errors).toEqual([]);

        gitStatus = async () => [{ path: '/project/README.md', status: 'modified' }];
        await tree.refresh();
        expect(tree.treeRows[1].status).toBe('modified');
    });

    describe('when files come and go', () => {
        let listing;

        beforeEach(async () => {
            await click(tree.treeRows[0]);
            listing = { ...directories };
            listDirectory = async (path) => {
                if (!listing[path]) {
                    throw new Error('No such directory');
                }

                return listing[path];
            };
        });

        it('adds new files in their place, in open directories too, and keeps the other rows', async () => {
            const [src, readme] = tree.treeRows;
            const app = src.children[1];
            listing['/project'] = [directory('/project/src'), file('/project/a.txt'), file('/project/README.md')];
            listing['/project/src'] = [...directories['/project/src'], file('/project/src/new.js')];
            gitStatus = async () => [{ path: '/project/src/new.js', status: 'untracked' }];
            await tree.refresh();

            expect(paths(tree.treeRows)).toEqual(['/project/src', '/project/a.txt', '/project/README.md']);
            expect(tree.treeRows[0]).toBe(src);
            expect(tree.treeRows[2]).toBe(readme);
            expect(paths(src.children)).toEqual(['/project/src/html', '/project/src/app.js', '/project/src/new.js']);
            expect(src.children[1]).toBe(app);
            expect(src.children[2].status).toBe('untracked');
            expect(src.children[2].depth).toBe(1);
        });

        it('removes what is gone, and moves the tab stop from it', async () => {
            await tree.select('/project/src/app.js');
            listing['/project'] = [file('/project/README.md')];
            delete listing['/project/src'];
            await tree.refresh();
            expect(paths(tree.treeRows)).toEqual(['/project/README.md']);
            expect(tree.treeRows[0].tabStop).toBe(true);
            expect(errors).toEqual([]);
        });

        it('replaces a directory that has become a file', async () => {
            listing['/project'] = [file('/project/README.md'), file('/project/src')];
            await tree.refresh();
            expect(tree.treeRows.map((row) => !!row.children)).toEqual([false, false]);
        });

        it('adds the first file to an empty folder', async () => {
            listing['/empty'] = [];
            await tree.openFolder({ path: '/empty', name: 'empty' });
            await settle();
            listing['/empty'] = [file('/empty/a.txt')];
            await tree.refresh();
            expect(paths(tree.treeRows)).toEqual(['/empty/a.txt']);
            expect(tree.treeRows[0].tabStop).toBe(true);
        });

        describe('in directories that share a row', () => {
            const shared = { ...directory('/project/a/b'), name: 'a/b', top: '/project/a' };
            const inner = directory('/project/a/b/c');

            beforeEach(async () => {
                listing['/project'] = [shared];
                listing['/project/a/b'] = [inner, file('/project/a/b/x.txt')];
                listing['/project/a/b/c'] = [file('/project/a/b/c/y.txt')];
                await tree.refresh();
            });

            it('leaves open what was, when the row splits and joins again', async () => {
                await tree.select('/project/a/b/c/y.txt');

                listing['/project'] = [directory('/project/a')];
                listing['/project/a'] = [directory('/project/a/b'), file('/project/a/new.txt')];
                await tree.refresh();
                const [a] = tree.treeRows;
                expect(paths(a.children)).toEqual(['/project/a/b', '/project/a/new.txt']);
                expect(a.children[0].children[0].children[0].selected).toBe(true);

                listing['/project'] = [shared];
                await tree.refresh();
                expect(tree.treeRows.map((row) => row.name)).toEqual(['a/b']);
                expect(tree.treeRows[0].children[0].children[0].selected).toBe(true);
            });

            it('leaves closed what was', async () => {
                listing['/project'] = [directory('/project/a')];
                await tree.refresh();
                expect(tree.treeRows[0].expanded).toBe(false);
            });

            it('shows that a file was deleted from the outer one', async () => {
                gitStatus = async () => [{ path: '/project/a/gone.txt', status: 'deleted' }];
                await tree.refresh();
                tree.changesFilter.activate();
                expect(tree.treeRows.map((row) => [row.status, row.hidden])).toEqual([['modified', false]]);
            });
        });

        it('leaves a directory empty that is closed while it is read again', async () => {
            const [src] = tree.treeRows;
            let finish;
            listDirectory = async (path) => (path === '/project/src'
                ? new Promise((resolve) => { finish = resolve; }) : listing[path]);
            const refreshed = tree.refresh();
            await settle();
            await click(src);
            finish(directories['/project/src']);
            await refreshed;
            expect(src.children.length).toBe(0);
        });

        it('shows a new file when showing only what has changed', async () => {
            tree.changesFilter.activate();
            listing['/project'] = [...directories['/project'], file('/project/z.txt')];
            gitStatus = async () => [{ path: '/project/z.txt', status: 'untracked' }];
            await tree.refresh();
            expect(paths(tree.treeRows.filter((row) => !row.hidden))).toEqual(['/project/z.txt']);
        });
    });

    describe('showing only what has changed', () => {
        const shown = (rows = tree.treeRows) => rows.filter((row) => !row.hidden)
            .flatMap((row) => [row.path, ...shown(row.children ?? [])]);

        const html = ['/project/src', '/project/src/html', '/project/src/html/index.html'];

        const toggle = async () => {
            tree.changesFilter.activate();
            await settle();
        };

        beforeEach(async () => {
            gitStatus = async () => [{ path: '/project/src/html/index.html', status: 'modified' }];
            await tree.refresh();
        });

        it('hides the rest, and leaves directories closed until the user opens them', async () => {
            await toggle();
            expect(shown()).toEqual(['/project/src']);

            await click(tree.treeRows[0]);
            expect(shown()).toEqual(html.slice(0, 2));

            await click(tree.treeRows[0].children[0]);
            expect(shown()).toEqual(html);

            await toggle();
            expect(shown()).toEqual([...html, '/project/src/app.js', '/project/README.md']);
        });

        it('leaves out ignored files, but not untracked directories', async () => {
            gitStatus = async () => [
                { path: '/project/src', status: 'untracked' },
                { path: '/project/README.md', status: 'ignored' },
            ];
            await tree.refresh();
            await toggle();
            expect(shown()).toEqual(['/project/src']);
        });

        it('follows Git, and leaves directories open or closed', async () => {
            await toggle();

            gitStatus = async () => [{ path: '/project/README.md', status: 'modified' }];
            await tree.refresh();
            expect(shown()).toEqual(['/project/README.md']);

            gitStatus = async () => [{ path: '/project/src/app.js', status: 'modified' }];
            await tree.refresh();
            await settle();
            expect(shown()).toEqual(['/project/src']);

            await click(tree.treeRows[0]);
            await tree.refresh();
            expect(shown()).toEqual(['/project/src', '/project/src/app.js']);
        });

        it('shows files with unsaved changes, until git has looked at them once saved', async () => {
            gitStatus = async () => [];
            await tree.refresh();
            await click(tree.treeRows[0]);
            await toggle();
            expect(shown()).toEqual([]);

            tree.setModified('/project/src/app.js', true);
            await settle();
            expect(shown()).toEqual(['/project/src', '/project/src/app.js']);

            tree.setModified('/project/src/app.js', false);
            expect(shown()).toEqual(['/project/src', '/project/src/app.js']);
            await settle();
            expect(shown()).toEqual([]);
        });

        it('stays on for another folder', async () => {
            await toggle();
            await tree.openFolder({ path: '/project/src', name: 'src' });
            await settle();
            expect(shown()).toEqual(['/project/src/html']);
        });

        it('keeps the tab stop at a row that is shown', async () => {
            await tree.select('/project/README.md');
            await toggle();
            expect(tree.treeRows.map((row) => row.tabStop)).toEqual([true, false]);

            await tree.select('/project/README.md');
            expect(tree.treeRows.map((row) => row.tabStop)).toEqual([true, false]);
        });
    });

    describe('with the keyboard', () => {
        let elements;

        // Draws the row, as the page would.
        const draw = async (row) => {
            const element = new FakeElement();
            element.focus = () => {
                elements.forEach((other) => { other.focused = false; });
                element.focused = true;
                tree.tree().events.focusin({ target: element });
            };
            elements.set(row, element);
            await row.row().init(element);
        };

        const focused = () => [...elements.keys()].find((row) => elements.get(row).focused)?.path;

        const tabStops = () => [...elements.keys()].filter((row) => row.tabStop).map((row) => row.path);

        const press = async (key, more = {}) => {
            const target = [...elements.values()].find((element) => element.focused);
            let prevented = false;
            tree.tree().events.keydown({ key, target, preventDefault: () => { prevented = true; }, ...more });
            await settle();

            return prevented;
        };

        beforeEach(async () => {
            elements = new Map();
            // Drawing a row loads its icons.
            const { call } = app.api;
            app.api.call = async (name, path) => (name === 'icon' ? path : call(name, path));
            await Promise.all(tree.treeRows.map(draw));
        });

        it('starts at the first row, and has one tab stop', () => {
            expect(tabStops()).toEqual(['/project/src']);
            tree.treeRows[1].focus();
            expect(tabStops()).toEqual(['/project/README.md']);
        });

        it('moves up and down, into open directories, and stops at the ends', async () => {
            const [src] = tree.treeRows;
            src.focus();
            expect(await press('ArrowUp')).toBe(true);
            expect(focused()).toBe('/project/src');

            await press('Enter');
            await Promise.all(src.children.map(draw));
            const visited = [];
            for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) {
                await press(key);
                visited.push(focused());
            }

            expect(visited).toEqual(['/project/src/html', '/project/src/app.js',
                '/project/README.md', '/project/README.md', '/project/src/app.js']);
        });

        it('passes over rows that are hidden', async () => {
            gitStatus = async () => [{ path: '/project/README.md', status: 'modified' }];
            await tree.refresh();
            tree.changesFilter.activate();
            tree.treeRows[1].focus();
            await press('ArrowUp');
            expect(focused()).toBe('/project/README.md');
        });

        it('opens and closes a directory with Enter, but not while it is held', async () => {
            const [src] = tree.treeRows;
            src.focus();
            await press('Enter');
            expect(src.expanded).toBe(true);
            await press('Enter', { repeat: true });
            expect(src.expanded).toBe(true);
            await press('Enter');
            expect(src.expanded).toBe(false);
            expect(focused()).toBe('/project/src');
        });

        it('opens a file with Enter, which goes no further', async () => {
            tree.treeRows[1].focus();
            expect(await press('Enter')).toBe(true);
            expect(opened).toEqual([['/project/README.md', 'README.md']]);
        });

        it('leaves other keys, and shortcuts, alone', async () => {
            tree.treeRows[0].focus();
            expect(await press('a')).toBe(false);
            expect(await press('ArrowDown', { altKey: true })).toBe(false);
            expect(focused()).toBe('/project/src');
        });

        it('gets the focus at the selected file', async () => {
            await tree.select('/project/README.md');
            expect(tabStops()).toEqual(['/project/README.md']);
        });
    });

    describe('its context menu', () => {
        let listeners;
        let messages;
        let reverted;

        const openOn = async (row) => {
            const element = new FakeElement();
            element.closest = () => element;
            await row.row().init(element);
            tree.tree().events.contextmenu({
                target: element, clientX: 10.4, clientY: 20, preventDefault() { },
            });
        };

        beforeEach(async () => {
            messages = [];
            reverted = [];
            // The rows ask for their icons through the same API.
            listDirectory = async (path) => directories[path] ?? path;
            globalThis.document = {
                documentElement: {
                    dataset: {}, style: { getPropertyValue: () => '' }, classList: { contains: () => false },
                },
            };
            window.webkit = { messageHandlers: { appPopup: { postMessage: (message) => messages.push(message) } } };
            // The menu listens only once, for as long as the page is there.
            listeners = window.popupListeners ??= [];
            window.addEventListener = (_, listener) => listeners.push(listener);

            gitStatus = async () => [
                { path: '/project/src/app.js', status: 'modified' },
                { path: '/project/README.md', status: 'untracked' },
            ];
            tree = new FileTree(() => { }, () => { }, (...args) => reverted.push(args));
            await tree.openFolder({ path: '/project', name: 'project' });
            await settle();
        });

        afterEach(() => {
            delete globalThis.document;
            delete window.webkit;
            delete window.addEventListener;
        });

        it('reverts a file or directory that has changed', async () => {
            const [src] = tree.treeRows;
            await click(src);

            for (const row of [src, src.children[1]]) {
                await openOn(row);
                const { id, type, anchor, data, arrow } = messages.at(-1);
                expect([type, anchor.x, anchor.y]).toEqual(['open', 10, 20]);
                expect(arrow).toBe(false);
                expect(data.sections).toEqual([['Revert Changes…']]);
                listeners.forEach((listener) => listener({ detail: { id, type: 'activate', value: [0, 0] } }));
            }

            expect(reverted).toEqual([['/project/src', 'src'], ['/project/src/app.js', 'app.js']]);
        });

        it('does not open where there is nothing to revert', async () => {
            const [src, readme] = tree.treeRows;
            await click(src);
            await openOn(readme);
            await openOn(src.children[0]);
            expect(messages).toEqual([]);
        });
    });
});
