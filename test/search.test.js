import './fake-frontend.js';
import { Search } from '../src/frontend/search.js';

describe('the search', () => {
    let originalApp;
    let api;
    let calls;
    let header;
    let fileTree;
    let editor;
    let layout;
    let opened;
    let opens;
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
        fileTree = {};
        editor = { focused: 0, focus() { this.focused++; } };
        opened = [];
        opens = true;
        layout = { sidebar: fileTree, main: editor };
        const showEditor = () => Object.assign(layout, { sidebar: fileTree, main: editor });
        search = new Search(header, layout, async () => { }, async (...args) => {
            opened.push(args);

            return opens;
        }, showEditor);
    });

    afterEach(() => { globalThis.app = originalApp; });

    it('does nothing without a folder', async () => {
        await search.open(null);
        expect(header.searching).toBeUndefined();
        expect(search.isOpen).toBe(false);
    });

    it('takes the place of the editor only while there is text', async () => {
        await search.open('/project');
        expect(header.searching).toBe(true);
        expectShown(fileTree, editor);

        await search.search('a');
        expectShown(search.fileMatches, search.textMatches);

        await search.search('');
        expectShown(fileTree, editor);
        expect(search.isOpen).toBe(true);
    });

    it('shows the editor when it is closed, and keeps the text', async () => {
        await search.open('/project');
        await search.search('a');
        search.close();
        expectShown(fileTree, editor);
        expect(header.searching).toBe(false);
        expect(editor.focused).toBe(1);

        await search.open('/project');
        expectShown(search.fileMatches, search.textMatches);
    });

    it('waits for changes to be saved before it searches', async () => {
        let finish;
        search = new Search(header, layout, () => new Promise((resolve) => { finish = resolve; }),
            async () => true, () => { });
        const opening = search.open('/project');
        await settle();
        expect(header.searching).toBe(true);
        expect(calls).toEqual([]);

        finish();
        await opening;
        expect(calls).toContain('listFiles');
    });

    it('does not go back to usages if they were shown', async () => {
        layout.main = {};
        await search.open('/project');
        await search.search('a');
        search.close();
        expectShown(fileTree, editor);
        expect(editor.focused).toBe(1);
    });

    it('opens a file at the match that is chosen', async () => {
        await search.open('/project');
        await search.search('of');
        await clickFirst(search.textMatches.snippets);
        expect(opened).toEqual([['/project/a.txt', 'a.txt', { line: 4, column: 4, length: 2 }]]);
        expectShown(fileTree, editor);
    });

    it('opens a file by its name', async () => {
        await search.open('/project');
        await settle();
        await search.search('b.t');
        await clickFirst(search.fileMatches);
        expect(opened).toEqual([['/project/src/b.txt', 'b.txt', undefined]]);
        expect(search.isOpen).toBe(false);
    });

    it('stays if the file could not be opened', async () => {
        opens = false;
        await search.open('/project');
        await search.search('of');
        await clickFirst(search.textMatches.snippets);
        expectShown(search.fileMatches, search.textMatches);
    });

    it('stops a search under way when it is closed', async () => {
        await search.open('/project');
        api.searchText = () => new Promise(() => { });
        search.search('o');
        search.close();
        expect(calls.filter((name) => name === 'stopSearch').length).toBe(1);
        expectShown(fileTree, editor);
    });
});
