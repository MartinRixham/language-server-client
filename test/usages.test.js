import './fake-frontend.js';
import { markMatches, Usages } from '../src/frontend/usages.js';

describe('the usages', () => {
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

    beforeEach(() => { usages = new Usages(() => { }, () => { }); });

    it('are marked where the server says, not by their text', () => {
        expect(markMatches(result().files[0].snippets[0])).toBe('x\n<mark>a</mark>&lt;b; <mark>a</mark>');
    });

    it('show once they are found', async () => {
        const finding = usages.find('a', '/project', async () => result(true));
        expect(usages.title).toBe('Usages of a');
        expect(usages.shown).toBe(true);
        expect(usages.snippets.html).toContain('Finding usages…');

        await finding;
        expect(usages.snippets.html).toContain('<h2>a.js <span class="directory">src</span></h2>');
        expect(usages.snippets.html).toContain('There are more usages than are shown');
    });

    it('say if there are none, or why they could not be found', async () => {
        await usages.find('a', '/project', async () => ({ files: [], more: false }));
        expect(usages.snippets.html).toContain('No usages found');

        await usages.find('a', '/project', async () => { throw new Error('It has gone'); });
        expect(usages.snippets.html).toContain('It has gone');
    });

    it('leave out what was found for a symbol before, or after closing', async () => {
        let finish;
        const first = usages.find('a', '/project', () => new Promise((resolve) => { finish = resolve; }));
        await usages.find('b', '/project', async () => ({ files: [], more: false }));
        finish(result());
        await first;
        expect(usages.snippets.html).toContain('No usages found');

        const last = usages.find('a', '/project', async () => result());
        usages.close();
        await last;
        expect(usages.shown).toBe(false);
        expect(usages.snippets.html).not.toContain('a.js');
    });
});
