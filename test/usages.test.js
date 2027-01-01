import './fake-frontend.js';
import { FakeSnippetList } from './fake-snippet-list.js';
import { markMatches, Usages } from '../src/frontend/usages.js';

describe('the usages', () => {
    let snippets;
    let usages;

    const result = (more = false) => ({
        files: [{
            name: 'src/a.js',
            snippets: [{
                line: 4,
                lines: ['x', 'a<b; a'],
                matches: [{ line: 5, column: 0, length: 1, shownAt: 0 }, { line: 5, column: 5, length: 1, shownAt: 5 }],
            }],
        }],
        more,
    });

    beforeEach(() => {
        snippets = new FakeSnippetList();
        usages = new Usages(snippets);
    });

    it('are marked where the server says, not by their text', () => {
        expect(markMatches(result().files[0].snippets[0])).toBe('x\n<mark>a</mark>&lt;b; <mark>a</mark>');
    });

    it('show once they are found', async () => {
        const finding = usages.find('a', '/project', async () => result(true));
        expect(usages.title).toBe('Usages of a');
        expect(usages.shown).toBe(true);
        expect(snippets.note).toBe('Finding usages…');

        await finding;
        expect(snippets.shown).toEqual({
            files: result().files,
            folder: '/project',
            marks: ['x\n<mark>a</mark>&lt;b; <mark>a</mark>'],
            more: 'There are more usages than are shown',
        });
    });

    it('have the focus only while they are shown', async () => {
        usages.focus();
        expect(snippets.focuses).toBe(0);

        await usages.find('a', '/project', async () => result());
        expect(snippets.focuses).toBe(1);

        usages.close();
        usages.focus();
        expect(snippets.focuses).toBe(1);
    });

    it('can show what was found already, rather than what is still being found', async () => {
        let finish;
        const finding = usages.find('a', '/project', () => new Promise((resolve) => { finish = resolve; }));
        usages.show('Definitions of a', result(), '/project');
        finish({ files: [], more: false });
        await finding;
        expect(usages.title).toBe('Definitions of a');
        expect(usages.shown).toBe(true);
        expect(snippets.shown.files).toEqual(result().files);
    });

    it('say if there are none, or why they could not be found', async () => {
        await usages.find('a', '/project', async () => ({ files: [], more: false }));
        expect(snippets.note).toBe('No usages found');

        await usages.find('a', '/project', async () => { throw new Error('It has gone'); });
        expect(snippets.note).toBe('It has gone');
    });

    it('leave out what was found for a symbol before, or after closing', async () => {
        let finish;
        const first = usages.find('a', '/project', () => new Promise((resolve) => { finish = resolve; }));
        await usages.find('b', '/project', async () => ({ files: [], more: false }));
        finish(result());
        await first;
        expect(snippets.note).toBe('No usages found');

        const last = usages.find('a', '/project', async () => result());
        usages.close();
        await last;
        expect(usages.shown).toBe(false);
        expect(snippets.shown).toBe(null);
    });
});
