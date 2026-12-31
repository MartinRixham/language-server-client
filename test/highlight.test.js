import { highlight, languageOf } from '../src/frontend/highlight.js';

it('highlights code, and escapes it', () => {
    expect(highlight('if (a1 < 2) // <b>', languageOf('x.js'))).toBe(
        '<span class="keyword">if</span> (a1 &lt; <span class="number">2</span>) <span class="comment">// &lt;b&gt;</span>');
    expect(highlight('"<img>" \'a', languageOf('x.rs'))).toBe(
        '<span class="string">"&lt;img&gt;"</span> \'a');
    expect(highlight('<a> & if', languageOf('notes'))).toBe('&lt;a&gt; &amp; if');
    expect(highlight('<p>it\'s</p>', languageOf('x.html'))).toBe(
        '<span class="keyword">&lt;p</span><span class="keyword">&gt;</span>it\'s<span class="keyword">&lt;/p</span><span class="keyword">&gt;</span>');
});
