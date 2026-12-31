import { colour } from '../src/frontend/grammar.js';

it('colours what a grammar captures, and escapes it', () => {
    expect(colour('a < f(1)', [
        { name: 'variable', start: 0, end: 1 },
        { name: 'variable', start: 4, end: 5 },
        { name: 'function.method', start: 4, end: 5 },
        { name: 'number', start: 6, end: 7 },
    ])).toBe('a &lt; <span class="function">f</span>(<span class="number">1</span>)');
});

it('draws a capture over the one it is in', () => {
    expect(colour('`a${b}c`', [
        { name: 'string', start: 0, end: 8 },
        { name: 'embedded', start: 2, end: 6 },
    ])).toBe('<span class="string">`a</span>${b}<span class="string">c`</span>');
});

it('colours only part of a text', () => {
    const captures = [{ name: 'string', start: 0, end: 5 }, { name: 'number', start: 6, end: 7 }, { name: 'comment', start: 8, end: 9 }];
    expect(colour('`a\nb` 1 #', captures, 3, 8)).toBe(
        '<span class="string">b`</span> <span class="number">1</span> ');
});
