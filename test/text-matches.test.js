import './fake-frontend.js';
import { TextMatches } from '../src/frontend/text-matches.js';

describe('the matching code', () => {
    let originalApp;
    let searchText;
    let stops;
    let opened;
    let closed;
    let matches;

    // Clicks the first snippet, whose lines are each 10 pixels high.
    const click = (event) => {
        const lines = { getBoundingClientRect: () => ({ top: 100, height: 30 }) };
        const button = { dataset: { index: 0 }, querySelector: () => lines };
        matches.snippets.list().events.click({ target: { closest: () => button }, ...event });
    };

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
        opened = [];
        closed = 0;
        matches = new TextMatches((...args) => opened.push(args), () => { closed++; });
    });

    afterEach(() => { globalThis.app = originalApp; });

    it('shows each snippet under its file, with line numbers and marks', async () => {
        expect(await matches.find('/project', 'of')).toBe(true);
        expect(matches.snippets.html).toContain('<h2>a.txt <span class="directory">src</span></h2>');
        expect(matches.snippets.html).toContain('<span class="numbers">4\n5\n6</span>');
        expect(matches.snippets.html).toContain('one\n<mark>of</mark> &lt;two&gt;\n<mark>of</mark>ten');
        expect(matches.snippets.html).not.toContain('more matches');
    });

    it('says when there are more', async () => {
        const result = await searchText();
        searchText = async () => ({ ...result, more: true });
        await matches.find('/project', 'of');
        expect(matches.snippets.html).toContain('There are more matches than are shown');
    });

    it('leaves out what it found for text typed before', async () => {
        let finish;
        searchText = () => new Promise((resolve) => { finish = resolve; });
        const first = matches.find('/project', 'o');
        searchText = async () => ({ files: [], more: false });
        expect(await matches.find('/project', 'ox')).toBe(true);

        finish({ files: [{ name: 'old', snippets: [] }], more: false });
        expect(await first).toBe(false);
        expect(matches.snippets.html).toContain('No matching code');
    });

    it('says why it failed', async () => {
        searchText = async () => { throw new Error('Git is not installed'); };
        expect(await matches.find('/project', 'o')).toBe(true);
        expect(matches.snippets.html).toContain('Git is not installed');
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

    it('opens at the first match without the pointer', async () => {
        await matches.find('/project', 'of');
        click({ detail: 0 });
        expect(opened).toEqual([['/project/src/a.txt', 'a.txt', { line: 5, column: 0, length: 2 }]]);
    });

    it('opens at the line that is clicked, and its match if it has one', async () => {
        await matches.find('/project', 'of');
        click({ detail: 1, clientY: 125 });
        click({ detail: 1, clientY: 105 });
        expect(opened.map(([, , place]) => place)).toEqual([
            { line: 6, column: 0, length: 2 },
            { line: 4, column: 0, length: 0 },
        ]);
    });

    it('closes on Escape', () => {
        matches.snippets.list().events.keydown({ key: 'Escape', preventDefault() { } });
        expect(closed).toBe(1);
    });
});
