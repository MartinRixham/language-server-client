import './fake-frontend.js';
import { FakeSnippetList } from './fake-snippet-list.js';
import { TextMatches } from '../src/frontend/text-matches.js';

describe('the matching code', () => {
    let originalApp;
    let searchText;
    let stops;
    let snippets;
    let matches;

    beforeEach(() => {
        originalApp = globalThis.app;
        searchText = async () => ({
            files: [{
                name: 'src/a.txt',
                snippets: [{
                    line: 4,
                    lines: ['one', 'of <two>', 'often'],
                    matches: [{ line: 5, column: 0 }, { line: 6, column: 0 }],
                }],
            }],
            more: false,
        });
        stops = 0;
        globalThis.app = {
            api: {
                call: async (name, ...args) => {
                    if (name === 'searchText') return searchText(...args);

                    if (name === 'stopSearch') {
                        stops++;
                    }

                    return null;
                },
            },
        };
        snippets = new FakeSnippetList();
        matches = new TextMatches(snippets);
    });

    afterEach(() => { globalThis.app = originalApp; });

    it('shows each snippet, with its matches marked and as long as the text', async () => {
        expect(await matches.find('/project', 'of')).toBe(true);
        expect(snippets.shown).toEqual({
            files: [{
                name: 'src/a.txt',
                snippets: [{
                    line: 4,
                    lines: ['one', 'of <two>', 'often'],
                    matches: [{ line: 5, column: 0, length: 2 }, { line: 6, column: 0, length: 2 }],
                }],
            }],
            folder: '/project',
            marks: ['one\n<mark>of</mark> &lt;two&gt;\n<mark>of</mark>ten'],
            more: false,
        });
    });

    it('says when there are more', async () => {
        const result = await searchText();
        searchText = async () => ({ ...result, more: true });
        await matches.find('/project', 'of');
        expect(snippets.shown.more).toBe('There are more matches than are shown');
    });

    it('leaves out what it found for text typed before', async () => {
        let finish;
        searchText = () => new Promise((resolve) => { finish = resolve; });
        const first = matches.find('/project', 'o');
        searchText = async () => ({ files: [], more: false });
        expect(await matches.find('/project', 'ox')).toBe(true);

        finish({ files: [{ name: 'old', snippets: [] }], more: false });
        expect(await first).toBe(false);
        expect(snippets.note).toBe('No matching code');
    });

    it('says why it failed', async () => {
        searchText = async () => { throw new Error('Git is not installed'); };
        expect(await matches.find('/project', 'o')).toBe(true);
        expect(snippets.note).toBe('Git is not installed');
    });

    it('stops only a search that is under way when it is cancelled', async () => {
        await matches.find('/project', 'of');
        matches.cancel();
        expect(stops).toBe(0);

        let finish;
        searchText = () => new Promise((resolve) => { finish = resolve; });
        const search = matches.find('/project', 'o');
        matches.cancel();
        expect(stops).toBe(1);

        finish(null);
        expect(await search).toBe(false);
    });
});
