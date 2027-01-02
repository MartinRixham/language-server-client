import { highlight, languageOf, nameByText } from '../src/frontend/highlight.js';

it('highlights code, and escapes it', () => {
    expect(highlight('if (a1 < 2) // <b>', languageOf('x.js'))).toBe(
        '<span class="keyword">if</span> (a1 &lt; <span class="number">2</span>) <span class="comment">// &lt;b&gt;</span>');
    expect(highlight('"<img>" \'a', languageOf('x.rs'))).toBe(
        '<span class="string">"&lt;img&gt;"</span> \'a');
    expect(highlight('<a> & if', languageOf('notes'))).toBe('&lt;a&gt; &amp; if');
    expect(highlight('<p>it\'s</p>', languageOf('x.html'))).toBe(
        '<span class="keyword">&lt;p</span><span class="keyword">&gt;</span>it\'s<span class="keyword">&lt;/p</span><span class="keyword">&gt;</span>');
});

it('highlights part of a text as it is in the whole', () => {
    const javascript = languageOf('x.js');
    expect(highlight('/* a\nb */ if (1)\nif', javascript, 5, 16)).toBe(
        '<span class="comment">b */</span> <span class="keyword">if</span> (<span class="number">1</span>)');
    expect(highlight('`a\nb`', javascript, 0, 3)).toBe('<span class="string">`a\n</span>');
    expect(highlight('<a>\n<b>', null, 4, 7)).toBe('&lt;b&gt;');
});

it('knows a command in shell by what it says runs it, if it has no extension', () => {
    expect(nameByText('install', '#!/usr/bin/env bash\n')).toBe('sh');
    expect(nameByText('install', '#!/usr/bin/env python\n')).toBe('install');
    expect(nameByText('a.txt', '#!/bin/sh\n')).toBe('a.txt');
});
