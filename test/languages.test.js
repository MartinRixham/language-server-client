// Runs the real grammars, from where meson builds them, over a little of each
// language. A query that does not suit its grammar would throw here.

import GLib from 'gi://GLib';

import { createHighlighter, grammarOf } from '../src/frontend/grammar.js';
import { languageOf } from '../src/frontend/highlight.js';

const FRONTEND = GLib.filename_from_uri(GLib.uri_resolve_relative(import.meta.url, '../src/frontend', GLib.UriFlags.NONE))[0];

const read = (file) => GLib.file_get_contents(`${FRONTEND}/${file}`)[1];

const highlighters = new Map();

function create(grammar) {
    // GJS has no fetch, and does not finish WebAssembly's own promises.
    return createHighlighter(new WebAssembly.Instance(new WebAssembly.Module(read(grammar.parser))),
        grammar.queries.map((file) => new TextDecoder().decode(read(file))));
}

function highlight(name, text, ...range) {
    const grammar = grammarOf(name);
    if (!highlighters.has(grammar)) {
        highlighters.set(grammar, create(grammar));
    }
    return highlighters.get(grammar)(text, ...range);
}

// The coloured parts of the text, as 'kind:text'.
function parts(html) {
    return [...html.matchAll(/<span class="(\w+)">([^<]*)<\/span>/g)].map(([, kind, text]) => `${kind}:${text}`);
}

const SAMPLES = [
    ['a.js', 'class A { #b = `x${this.#b}`; c() { return f(1); } } // é😀',
        ['keyword:class', 'type:A', 'property:#b', 'string:`x', 'keyword:this', 'function:f', 'number:1', 'comment:// é😀']],
    ['a.jsx', 'let a = <p id="b">c</p>;', ['keyword:p', 'property:id', 'string:"b"']],
    ['a.ts', 'interface A { b: string } const c = (d: A): number => f(d);',
        ['keyword:interface', 'type:A', 'property:b', 'type:string', 'function:c', 'function:f']],
    ['a.tsx', 'const a: B = <p id="b">c</p>;', ['type:B', 'keyword:p', 'property:id']],
    ['a.c', '#include <a.h>\nint f(char *s) { return s->n + \'c\' + MAX + (s == NULL); }',
        ['keyword:#include', 'type:int', 'function:f', 'property:n', 'string:\'c\'', 'number:MAX', 'keyword:NULL']],
    ['a.h', 'class A { int f() { return this->g(nullptr); } };',
        ['keyword:class', 'type:A', 'function:f', 'keyword:this', 'function:g', 'keyword:nullptr']],
    ['a.java', 'class A { int f(String s) { return this.g("a", 1); } }',
        ['keyword:class', 'type:A', 'type:int', 'function:f', 'type:String', 'keyword:this', 'function:g', 'string:"a"']],
    ['a.cs', 'class A { int F() { return G($"a{b}c", null); } }',
        ['keyword:class', 'type:A', 'function:F', 'function:G', 'keyword:null']],
    ['a.kt', '@B class A(val b: Int) { fun f() = b.g("x${c}", null, 1) }',
        ['keyword:class', 'type:A', 'property:b', 'type:Int', 'keyword:fun', 'function:f', 'function:g', 'keyword:null', 'number:1']],
    ['a.go', 'package a\nfunc (t T) f() { t.g(h("a"), t.n, nil) }',
        ['keyword:package', 'keyword:func', 'type:T', 'function:f', 'function:g', 'function:h', 'string:"a"', 'property:n', 'keyword:nil']],
    ['a.rs', 'fn f(&self) -> u8 { self.g(MAX, 1, "a", x!()) }',
        ['keyword:fn', 'function:f', 'keyword:self', 'type:u8', 'function:g', 'number:MAX', 'number:1', 'string:"a"']],
    ['a.py', 'def f(a):\n    return a.g(f"x{b}", None, 1) # c',
        ['keyword:def', 'function:f', 'function:g', 'keyword:None', 'number:1', 'comment:# c']],
    ['a.sh', 'if true; then echo "$HOME" -n; fi # c',
        ['keyword:if', 'function:echo', 'property:HOME', 'number:-n', 'comment:# c']],
    ['a.rb', 'def f(a)\n  b = a\n  a.g(:c, @d, nil, "e")\nend',
        ['keyword:def', 'function:f', 'function:g', 'string::c', 'property:@d', 'keyword:nil', 'string:"e"', 'keyword:end']],
    ['a.yaml', 'a: b\nc: 1\nd: true # e', ['property:a', 'string:b', 'number:1', 'keyword:true', 'comment:# e']],
    ['a.toml', '[a]\nb = "c"\nd.e = 1\nf = true', ['type:a', 'property:b', 'string:"c"', 'property:e', 'number:1', 'keyword:true']],
    ['a.ini', '; c\n[a]\nb = d\n', ['type:a', 'property:b']],
    ['a.json', '{ "a": ["b", 1, null] }', ['property:"a"', 'string:"b"', 'number:1', 'keyword:null']],
    ['a.css', 'p.a { width: 10px; } /* b */', ['keyword:p', 'property:a', 'property:width', 'number:10px', 'comment:/* b */']],
    ['a.html', '<!DOCTYPE html><p id="a">it\'s</p><!-- b -->', ['keyword:p', 'property:id', 'comment:&lt;!-- b --&gt;']],
    ['a.xml', '<?xml version="1.0"?><a b="c">d &amp; <e/></a>',
        ['keyword:xml', 'keyword:a', 'property:b', 'string:"c"', 'number:&amp;amp;', 'keyword:e']],
    ['a.md', '# é😀 b\n\nc *d*\n\n- e\n\n> f\n\n```js\ng();\n```\n\n[h]: i "j"\n',
        ['keyword:#', 'keyword:é😀 b', 'number:- ', 'comment:&gt; ', 'type:js', 'property:[h]', 'string:i', 'string:"j"']],
    ['a.wrap', '[a]\nb = c\n', ['type:a', 'property:b']],
    ['.editorconfig', 'a = true\n\n[*.{js,css}]\nb = 4\n', ['property:a', 'type:*.{js,css}', 'property:b']],
    ['.gitmodules', '[submodule "a"]\n\tpath = a\n', ['type:submodule "a"', 'property:path']],
    ['a.diff', 'diff --git a/b b/b\n--- a/b\n+++ b/b\n@@ -1,2 +1,2 @@\n c\n-d\n+e\n',
        ['keyword:diff --git a/b b/b', 'removed:--- a/b', 'added:+++ b/b', 'type:@@ -1,2 +1,2 @@', 'removed:-d', 'added:+e']],
    ['Dockerfile', '# a\nFROM b:1 AS c\nENV D="e"\nCOPY --from=c /f /f\nEXPOSE 80\n',
        ['comment:# a', 'keyword:FROM', 'type:b', 'number::1', 'type:c', 'property:D', 'string:"e"', 'property:--from=c', 'number:80']],
    ['Makefile', '# a\nB := $(wildcard *.c)\n.PHONY: d\nd: $(B)\n\techo $@\nifdef E\nendif\n',
        ['comment:# a', 'property:B', 'function:wildcard', 'keyword:.PHONY', 'function:d', 'property:$@', 'keyword:ifdef', 'keyword:endif']],
    ['a.lua', 'local a = { b = nil }\nfunction a.f() return self:g("c", 1, a.d) end -- e',
        ['keyword:local', 'property:b', 'keyword:nil', 'function:f', 'keyword:self', 'function:g', 'string:"c"', 'number:1', 'property:d', 'comment:-- e']],
    ['a.php', '<p>a</p>\n<?php class A extends B { function f(?C $c) { return $this->g(\'d\', null, 1, $c->e); } } // h',
        ['keyword:&lt;?php', 'keyword:class', 'type:A', 'type:B', 'function:f', 'type:C', 'keyword:$this', 'function:g', 'string:\'d\'', 'keyword:null', 'number:1', 'property:e', 'comment:// h']],
    ['a.scss', '$a: 1px; // b\n.c { &:hover { color: $a; } @include f($a); d: "e"; }',
        ['number:1px', 'comment:// b', 'property:c', 'keyword:&amp;', 'property:color', 'keyword:@include', 'function:f', 'string:"e"']],
    ['.clang-format', '---\nA: B\nC: 4\n...\n', ['property:A', 'string:B', 'number:4']],
    ['Cargo.lock', '# a\nb = 4\n\n[[c]]\nd = [\n "e",\n]\n', ['comment:# a', 'property:b', 'number:4', 'type:c', 'property:d', 'string:"e"']],
    ['a.service', '[A]\nB=c d\nB=\nE="F=g"\n', ['type:A', 'property:B', 'string:c d', 'property:E', 'string:"F=g"']],
    ['a.properties', '#A\nb.c=d\ne=\nf=g\n', ['property:b.c', 'string:d', 'property:e', 'property:f', 'string:g']],
    ['a.jsonl', '{"a": 1}\n{"b": null}\n', ['property:"a"', 'number:1', 'property:"b"', 'keyword:null']],
    ['a.xhtml', '<?xml version="1.0"?>\n<!DOCTYPE html PUBLIC "a" "b">\n<html c="d"><br/></html>',
        ['keyword:DOCTYPE', 'keyword:html', 'property:c', 'string:"d"', 'keyword:br']],
];

for (const [name, text, expected] of SAMPLES) {
    it(`colours ${name} by its grammar`, () => {
        const html = highlight(name, text);
        const found = parts(html);
        for (const part of expected) {
            expect(found).toContain(part);
        }
        const unescaped = html.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        expect(unescaped).toBe(text);
    });
}

// Names of files that are in the language of another.
const SAME = {
    'a.yaml': ['a.yml', '.clangd', '.clang-format', '.clang-tidy'],
    'a.toml': ['Cargo.lock', 'poetry.lock', 'uv.lock'],
    'a.ini': ['a.service', 'a.timer', 'a.socket', 'a.properties'],
    'a.json': ['a.jsonl', 'a.webmanifest', 'a.geojson', 'a.code-workspace'],
    'a.xml': ['a.xhtml', 'a.xsd', 'a.xsl', 'a.xslt', 'a.csproj', 'a.props', 'a.targets', 'a.plist'],
};

for (const [name, others] of Object.entries(SAME)) {
    it(`knows ${others.join(', ')} to be as ${name}, with a grammar or without`, () => {
        for (const other of others) {
            expect(grammarOf(other)).withContext(other).toBe(grammarOf(name));
            expect(languageOf(other)).withContext(other).toBe(languageOf(name));
        }
        expect(grammarOf(name)).not.toBeNull();
        expect(languageOf(name)).not.toBeNull();
    });
}

it('does not take every .lock to be in one language', () => {
    expect(grammarOf('yarn.lock')).toBeNull();
    expect(languageOf('yarn.lock')).toBeNull();
});

it('does not colour a name as a function when it is a variable', () => {
    expect(highlight('a.rb', 'b = a')).toBe('b = a');
});

it('leaves code in a string in its own colours', () => {
    expect(highlight('a.cs', 'var a = $"a{b}c";')).toContain('</span>{b}<span');
    expect(highlight('a.kt', 'val a = "a${b}c"')).toContain('</span>${b}<span');
    expect(highlight('a.py', 'f"a{b}c"')).toContain('</span>{b}<span');
    expect(highlight('a.php', '<?php "a $b c";')).toContain('</span>$b<span');
});

it('colours a text that has changed as it would a new one', () => {
    const texts = ['let a = 1;\nf("é😀");\n', 'let a = 1;\n/* f("é😀");\n', 'let a = 1;\n/* f("é😀"); */\ng(2);\n', 'g(2);\n', ''];
    for (const text of texts) {
        expect(highlight('a.js', text)).toBe(create(grammarOf('a.js'))(text));
    }
});

it('colours part of a text as it is in the whole', () => {
    const text = 'f(1);\nlet a = `b\nc${d}\ne`;\ng(2);\n';
    const from = text.indexOf('c${');
    expect(highlight('a.js', text, from, text.indexOf('g('))).toBe(
        '<span class="string">c</span>${d}<span class="string">\ne`</span>;\n');
});
