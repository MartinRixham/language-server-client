// How a query is run, with the grammar of JSON, which meson builds.

import GLib from 'gi://GLib';

import { Syntax } from '../src/frontend/syntax.js';

const PARSER = GLib.filename_from_uri(GLib.uri_resolve_relative(import.meta.url,
    '../src/frontend/tree-sitter/parsers/json.wasm', GLib.UriFlags.NONE))[0];

const module = new WebAssembly.Module(GLib.file_get_contents(PARSER)[1]);

describe('a query of a text', () => {
    const syntaxOf = (query, skips) => new Syntax(new WebAssembly.Instance(module), query, skips);

    function found(query, text, skips) {
        const syntax = syntaxOf(query, skips);
        syntax.parse(text);

        return syntax.captures(0, text.length).map(({ name, start, end }) => `${name}:${text.slice(start, end)}`);
    }

    it('finds what it captures, in characters', () => {
        const syntax = syntaxOf('(number) @n (string) @s');
        syntax.parse('["é😀", 1]');
        expect(syntax.captures(0, 10)).toEqual([{ name: 's', start: 1, end: 6 }, { name: 'n', start: 8, end: 9 }]);
        expect(syntax.captures(7, 10)).toEqual([{ name: 'n', start: 8, end: 9 }]);
    });

    it('keeps what its predicates are for', () => {
        const numbers = (predicate) => found(`((number) @n ${predicate})`, '[1, 2, 30]');
        expect(numbers('(#eq? @n "2")')).toEqual(['n:2']);
        expect(numbers('(#not-eq? @n "2")')).toEqual(['n:1', 'n:30']);
        expect(numbers('(#match? @n "^.$")')).toEqual(['n:1', 'n:2']);
        expect(numbers('(#not-match? @n "^.$")')).toEqual(['n:30']);
        expect(numbers('(#any-of? @n "1" "30")')).toEqual(['n:1', 'n:30']);
        expect(numbers('(#not-any-of? @n "1" "30")')).toEqual(['n:2']);
        expect(numbers('(#match? @n "^.$") (#not-eq? @n "1")')).toEqual(['n:2']);
        // It says nothing of whether to keep them.
        expect(numbers('(#set! a "b")')).toEqual(['n:1', 'n:2', 'n:30']);
    });

    it('can compare two of its captures', () => {
        const pairs = (predicate) => found(`(pair key: (_) @k value: (_) @v (${predicate} @k @v))`, '{"a": "a", "b": "c"}');
        expect(pairs('#eq?')).toEqual(['k:"a"', 'v:"a"']);
        expect(pairs('#not-eq?')).toEqual(['k:"b"', 'v:"c"']);
    });

    it('can leave out patterns that are only for what has no property', () => {
        const query = '((number) @n (#is-not? local)) (string) @s';
        expect(found(query, '[1, "a"]')).toEqual(['n:1', 's:"a"']);
        expect(found(query, '[1, "a"]', (without) => without.includes('local'))).toEqual(['s:"a"']);
    });

    it('has room for any number of captures, in one match or many', () => {
        const text = JSON.stringify(Array.from({ length: 5000 }, (_, i) => i));
        expect(found('(number) @n', text).length).toBe(5000);
        expect(found('(array (number)* @n)', text).length).toBe(5000);
    });

    it('can be used for one text after another, without more and more memory', () => {
        const instance = new WebAssembly.Instance(module);
        const syntax = new Syntax(instance, '(number) @n');
        const text = JSON.stringify(Array.from({ length: 2000 }, (_, i) => i));
        const parse = () => {
            syntax.parse(text);
            syntax.captures(0, text.length);
        };

        parse();
        parse();
        const size = instance.exports.memory.buffer.byteLength;
        for (let i = 0; i < 50; i++) parse();
        expect(instance.exports.memory.buffer.byteLength).toBe(size);
    });

    it('says what is wrong with it', () => {
        expect(() => syntaxOf('(number) @n\n(nothing) @s')).toThrowError('The query has a wrong node at: nothing) @s');
        expect(() => syntaxOf('((number) @n (#eq? "a" "b"))')).toThrowError('#eq? has the wrong arguments');
    });
});
