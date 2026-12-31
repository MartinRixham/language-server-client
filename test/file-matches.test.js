import './fake-frontend.js';
import { FileMatches, matchNames } from '../src/frontend/file-matches.js';

describe('matching names', () => {
    const paths = ['app/readme', 'src/my-app.js', 'src/App.css'];

    it('looks in the name alone, with those that start with the text first', () => {
        expect(matchNames(paths, 'app')).toEqual(['src/App.css', 'src/my-app.js']);
    });

    it('looks in the whole path for text with a slash', () => {
        expect(matchNames(paths, 'SRC/a')).toEqual(['src/App.css']);
    });
});

describe('the matching files', () => {
    let originalApp;
    let listFiles;
    let opened;
    let closed;
    let matches;

    beforeEach(() => {
        originalApp = globalThis.app;
        listFiles = async () => ['a.txt', 'src/b.txt'];
        globalThis.app = {
            // Icons are kept for the other tests, which want their names.
            api: { call: async (name, argument) => (name === 'listFiles' ? listFiles() : argument) },
        };
        opened = [];
        closed = 0;
        matches = new FileMatches((...args) => opened.push(args), () => { closed++; });
    });

    afterEach(() => { globalThis.app = originalApp; });

    it('shows each name with the match marked, and its directory', async () => {
        await matches.read('/project');
        matches.find('b');
        expect(matches.html).toContain('title="src/b.txt"');
        expect(matches.html).toContain('<span class="name"><mark>b</mark>.txt</span>');
        expect(matches.html).toContain('<span class="directory">src</span>');
        expect(matches.html).not.toContain('a.txt');
    });

    it('finds what was typed before the files were read', async () => {
        const read = matches.read('/project');
        matches.find('b');
        expect(matches.html).toBe('');

        await read;
        expect(matches.html).toContain('src/b.txt');
    });

    it('says when there are none', async () => {
        await matches.read('/project');
        matches.find('nothing');
        expect(matches.html).toContain('No matching files');
    });

    it('shows a number of them, and says how many more there are', async () => {
        listFiles = async () => Array.from({ length: 203 }, (_, i) => `file${i}`);
        await matches.read('/project');
        matches.find('file');
        expect(matches.html.match(/<button/g).length).toBe(200);
        expect(matches.html).toContain('3 more files match');
    });

    it('finds none if the files cannot be read', async () => {
        listFiles = async () => { throw new Error('gone'); };
        await matches.read('/project');
        matches.find('a');
        expect(matches.html).toContain('No matching files');
    });

    it('leaves out the files of a folder read before', async () => {
        let finish;
        listFiles = () => new Promise((resolve) => { finish = resolve; });
        const first = matches.read('/old');
        listFiles = async () => ['new.txt'];
        await matches.read('/project');
        finish(['old.txt']);
        await first;
        matches.find('txt');
        expect(matches.html).toContain('title="new.txt"');
        expect(matches.html).not.toContain('old.txt');
    });

    it('opens the one that is clicked, and nothing beside them', async () => {
        await matches.read('/project');
        matches.find('b');
        const { click } = matches.list().events;
        click({ target: { closest: () => null } });
        expect(opened).toEqual([]);

        click({ target: { closest: () => ({ dataset: { index: 0 } }) } });
        expect(opened).toEqual([['/project/src/b.txt', 'b.txt']]);
    });

    it('closes on Escape', () => {
        matches.list().events.keydown({ key: 'Escape', preventDefault() { } });
        expect(closed).toBe(1);
    });
});
