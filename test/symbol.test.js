import { symbolAt } from '../src/frontend/symbol.js';

describe('the symbol at a selection', () => {
    const source = 'a = 1;\nfoo_1.$bär(x2, 42);';
    const at = (start, end = start, name = 'a.js') => symbolAt(source, start, end, name);

    it('is the name that the caret is in or beside', () => {
        const foo = { text: 'foo_1', line: 1, column: 0 };
        expect(at(7)).toEqual(foo);
        expect(at(9)).toEqual(foo);
        expect(at(12)).toEqual(foo);
        expect(at(13)).toEqual({ text: '$bär', line: 1, column: 6 });
        expect(at(0)).toEqual({ text: 'a', line: 0, column: 0 });
    });

    it('may be selected, in whole or in part, but with nothing else', () => {
        expect(at(7, 12).text).toBe('foo_1');
        expect(at(8, 10).text).toBe('foo_1');
        expect(at(7, 13)).toBe(null);
        expect(at(0, source.length)).toBe(null);
    });

    it('is not a number, or a space, or nothing', () => {
        expect(at(source.indexOf('42') + 1)).toBe(null);
        expect(at(3)).toBe(null);
        expect(at(source.length)).toBe(null);
        expect(symbolAt('\n\n', 0, 0, 'a.js')).toBe(null);
        expect(symbolAt('', 0, 0, 'a.js')).toBe(null);
    });

    it('has hyphens in it only in CSS', () => {
        expect(symbolAt('.a-b', 2, 2, 'a.scss').text).toBe('a-b');
        expect(symbolAt('.a-b', 2, 2, 'a.js').text).toBe('a');
    });
});
