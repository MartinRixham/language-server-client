import './fake-frontend.js';
import { FakeElement } from './fake-element.js';
import { SnippetList } from '../src/frontend/snippet-list.js';

describe('the snippet list', () => {
    let opened;
    let closed;
    let snippets;

    const show = (name = 'src/a.txt', more = false) => snippets.showFiles([{
        name,
        snippets: [{
            line: 4,
            lines: ['one', 'of <two>', 'often'],
            matches: [{ line: 5, column: 0, length: 2 }, { line: 6, column: 0, length: 2 }],
        }],
    }], '/project', ({ line }) => `<mark>${line}</mark>`, more);

    // Clicks the first snippet, whose lines are each 10 pixels high.
    const click = (event) => {
        const lines = { getBoundingClientRect: () => ({ top: 100, height: 30 }) };
        const button = { dataset: { index: 0 }, querySelector: () => lines };
        snippets.list().events.click({ target: { closest: () => button }, ...event });
    };

    beforeEach(() => {
        opened = [];
        closed = 0;
        snippets = new SnippetList((...args) => opened.push(args), () => { closed++; });
    });

    it('shows each snippet under its file, with line numbers and marks', () => {
        show();
        expect(snippets.html).toContain('<h2>a.txt <span class="directory">src</span></h2>');
        expect(snippets.html).toContain('<span class="numbers">4\n5\n6</span>');
        expect(snippets.html).toContain('<span class="marks" aria-hidden="true"><mark>4</mark></span>');
        expect(snippets.html).not.toContain('matches-note');
    });

    it('says when there are more, after the snippets', () => {
        show('src/a.txt', 'There are <more>');
        expect(snippets.html).toMatch(/<\/button><p class="matches-note">There are &lt;more&gt;<\/p>$/);
    });

    it('takes the focus once it is on the page, and only if it was given', () => {
        const before = new FakeElement();
        snippets.list().init(before);
        expect(before.focused).toBe(false);

        before.isConnected = false;
        snippets.focus();
        const after = new FakeElement();
        snippets.list().init(after);
        expect(after.focused).toBe(true);
    });

    it('shows a note in place of the snippets', () => {
        show();
        snippets.showNote('None <found>');
        expect(snippets.html).toBe('<p class="matches-note">None &lt;found&gt;</p>');
    });

    it('opens at the first match without the pointer', () => {
        show();
        click({ detail: 0 });
        expect(opened).toEqual([['/project/src/a.txt', 'a.txt', { line: 5, column: 0, length: 2 }]]);
    });

    it('opens at the line that is clicked, and its match if it has one', () => {
        show();
        click({ detail: 1, clientY: 125 });
        click({ detail: 1, clientY: 105 });
        expect(opened.map(([, , place]) => place)).toEqual([
            { line: 6, column: 0, length: 2 },
            { line: 4, column: 0, length: 0 },
        ]);
    });

    it('opens a file that is outside the folder', () => {
        show('/usr/include/a.h');
        click({ detail: 0 });
        expect(opened[0].slice(0, 2)).toEqual(['/usr/include/a.h', 'a.h']);
    });

    it('closes on Escape', () => {
        snippets.list().events.keydown({ key: 'Escape', preventDefault() { } });
        expect(closed).toBe(1);
    });
});
