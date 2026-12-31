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
            api: { call: (name, path) => (name === 'gitStatus' ? gitStatus(path) : listDirectory(path)) },
        };

        opened = [];
        errors = [];
        tree = new FileTree((path, name) => opened.push([path, name]), (error) => errors.push(error));
        await tree.openFolder({ path: '/project', name: 'project' });
    });

    afterEach(() => {
        globalThis.app = originalApp;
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
        await tree.refreshStatus();
        expect([src.status, readme.status]).toEqual(['modified', null]);

        await click(src);
        expect(src.children.map((row) => row.status)).toEqual([null, 'modified']);

        gitStatus = async () => [];
        await tree.refreshStatus();
        expect([src.status, src.children[1].status]).toEqual([null, null]);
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
        listDirectory = () => new Promise((resolve) => { finish.rows = resolve; });
        gitStatus = () => new Promise((resolve) => { finish.status = resolve; });
        src.row().click();
        tree.refreshStatus();
        answer();
        await settle();
        expect(src.children[0].status).toBe('modified');
    });

    it('looks once more if asked while git is running', async () => {
        const finish = [];
        gitStatus = () => new Promise((resolve) => { finish.push(resolve); });
        const refreshed = tree.refreshStatus();
        tree.refreshStatus();
        tree.refreshStatus();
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
        tree.refreshStatus();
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
        await tree.refreshStatus();
        expect(errors).toEqual([]);

        gitStatus = async () => [{ path: '/project/README.md', status: 'modified' }];
        await tree.refreshStatus();
        expect(tree.treeRows[1].status).toBe('modified');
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
});
