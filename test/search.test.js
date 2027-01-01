import './fake-frontend.js';
import { Search } from '../src/frontend/search.js';

describe('the search', () => {
    let originalApp;
    let api;
    let calls;
    let header;
    let workspace;
    let layout;
    let search;

    // Lets everything that is not waiting for a held call finish.
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    const expectShown = (sidebar, main) => {
        expect(layout.sidebar).toBe(sidebar);
        expect(layout.main).toBe(main);
    };

    const clickFirst = async (matches) => {
        const button = { dataset: { index: 0 } };
        matches.list().events.click({ target: { closest: () => button }, detail: 0 });
        await settle();
    };

    beforeEach(() => {
        originalApp = globalThis.app;
        calls = [];
        api = {
            icon: async () => '<svg/>',
            listFiles: async () => ['a.txt', 'src/b.txt'],
            searchText: async () => ({
                files: [{ name: 'a.txt', snippets: [{ line: 4, lines: ['all of it'], matches: [{ line: 4, column: 4 }] }] }],
                more: false,
            }),
            stopSearch: async () => { },
        };
        globalThis.app = {
            api: {
                call: async (name, ...args) => {
                    calls.push(name);

                    return api[name](...args);
                },
            },
        };
        header = {
            openSearch: () => { header.searching = true; },
            closeSearch: () => { header.searching = false; },
        };
        workspace = {
            fileTree: { path: '/project' },
            editor: {},
            opened: [],
            focused: 0,
            opens: true,
            flush: async () => { },
            focus: () => { workspace.focused++; },
            open: async (...args) => {
                workspace.opened.push(args);

                return workspace.opens;
            },
        };
        layout = { sidebar: workspace.fileTree, main: workspace.editor };
        workspace.layout = layout;
        search = new Search(workspace, header);
    });

    afterEach(() => { globalThis.app = originalApp; });

    it('does nothing without a folder', async () => {
        workspace.fileTree.path = null;
        await search.open();
        expect(header.searching).toBeUndefined();
        expect(search.isOpen).toBe(false);
    });

    it('takes the place of the workspace only while there is text', async () => {
        await search.open();
        expect(header.searching).toBe(true);
        expectShown(workspace.fileTree, workspace.editor);

        await search.search('a');
        expectShown(search.fileMatches, search.textMatches);

        await search.search('');
        expectShown(workspace.fileTree, workspace.editor);
        expect(search.isOpen).toBe(true);
    });

    it('puts the workspace back when it is closed, and keeps the text', async () => {
        await search.open();
        await search.search('a');
        search.close();
        expectShown(workspace.fileTree, workspace.editor);
        expect(header.searching).toBe(false);
        expect(workspace.focused).toBe(1);

        await search.open();
        expectShown(search.fileMatches, search.textMatches);
    });

    it('opens a file at the match that is chosen', async () => {
        await search.open();
        await search.search('of');
        await clickFirst(search.textMatches.snippets);
        expect(workspace.opened).toEqual([['/project/a.txt', 'a.txt', { line: 4, column: 4, length: 2 }]]);
        expectShown(workspace.fileTree, workspace.editor);
    });

    it('opens a file by its name', async () => {
        await search.open();
        await settle();
        await search.search('b.t');
        await clickFirst(search.fileMatches);
        expect(workspace.opened).toEqual([['/project/src/b.txt', 'b.txt', undefined]]);
        expect(search.isOpen).toBe(false);
    });

    it('stays if the file could not be opened', async () => {
        workspace.opens = false;
        await search.open();
        await search.search('of');
        await clickFirst(search.textMatches.snippets);
        expectShown(search.fileMatches, search.textMatches);
    });

    it('stops a search under way when it is closed', async () => {
        await search.open();
        api.searchText = () => new Promise(() => { });
        search.search('o');
        search.close();
        expect(calls.filter((name) => name === 'stopSearch').length).toBe(1);
        expectShown(workspace.fileTree, workspace.editor);
    });
});
