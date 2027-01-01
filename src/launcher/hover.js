// A block of code in Markdown, with its language.
const CODE = /^(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*\n([\s\S]*?)\n?^\1[ \t]*$/gm;

// What a server may say that a block is in if it is not code.
const PROSE = ['txt', 'text', 'plaintext', 'man'];

// The type, or the whole declaration, in what a language server says of a symbol, or
// null if it has none. Servers give it as code, before or after what is written
// about the symbol, which is left out, as is any code after that. `contents` are in
// any of the protocol's forms: MarkupContent, or a MarkedString or more.
export function typeIn(contents) {
    const markdown = [contents ?? []].flat().map(markdownOf).join('\n\n');
    const found = [];
    let end = null;

    for (const { 0: block, 2: language, 3: code, index } of markdown.matchAll(CODE)) {
        if (PROSE.includes(language.toLowerCase())) continue;

        // Some give where it is declared in a block of its own, just before.
        if (end !== null && markdown.slice(end, index).trim()) break;

        // PHP's has this to be coloured.
        found.push(code.replace(/^<\?php\s+/, '').trim());
        end = index + block.length;
    }

    return found.filter(Boolean).join('\n') || null;
}

function markdownOf(content) {
    if (typeof content === 'string') return content;

    const { language, value } = content;

    return language === undefined ? value : `\`\`\`${language}\n${value}\n\`\`\``;
}
