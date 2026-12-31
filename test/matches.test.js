import './fake-frontend.js';
import { closeOnEscape, mark, note, split } from '../src/frontend/matches.js';

describe('marking matches', () => {
    it('marks each, whatever its case, and escapes the rest', () => {
        expect(mark('<a> A&b', 'a')).toBe('&lt;<mark>a</mark>&gt; <mark>A</mark>&amp;b');
    });

    it('takes the text as it is, and not as a pattern', () => {
        expect(mark('a.b-c axb', 'a.b-c')).toBe('<mark>a.b-c</mark> axb');
        expect(mark('f(x)[0]/{$}|\\^*+?', '(x)[0]/{$}|\\^*+?')).toContain('f<mark>');
    });
});

it('a path is split into its directory and name', () => {
    expect(split('src/lib/a.js')).toEqual({ directory: 'src/lib', name: 'a.js' });
    expect(split('a.js')).toEqual({ directory: '', name: 'a.js' });
});

it('a note escapes its text', () => {
    expect(note('a <b>')).toBe('<p class="matches-note">a &lt;b&gt;</p>');
});

it('only Escape closes', () => {
    let closed = 0;
    let prevented = 0;
    const press = (key) => closeOnEscape({ key, preventDefault: () => { prevented++; } }, () => { closed++; });

    press('a');
    expect([closed, prevented]).toEqual([0, 0]);

    press('Escape');
    expect([closed, prevented]).toEqual([1, 1]);
});
