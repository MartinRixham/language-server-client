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
    let opened;
    let errors;
    let tree;

    beforeEach(async () => {
        originalApp = globalThis.app;
        listDirectory = async (path) => directories[path];
        globalThis.app = { api: { call: (name, path) => listDirectory(path) } };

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

    it('marks files whose directory is opened later', async () => {
        const [src] = tree.treeRows;
        tree.select('/project/src/app.js');
        tree.setModified('/project/src/app.js', true);
        await click(src);

        expect(src.children.map((row) => row.selected)).toEqual([false, true]);
        expect(src.children.map((row) => row.modified)).toEqual([false, true]);
    });
});
