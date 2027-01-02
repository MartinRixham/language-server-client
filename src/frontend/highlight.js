// Colours source code well enough to read, by its comments, strings, numbers
// and keywords. It knows no language's grammar: see grammar.js for those that
// have one.

const words = (list) => new Set(list.split(' '));

const DOUBLE = String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`;
const SINGLE = String.raw`'(?:\\[\s\S]|[^'\\\n])*'?`;
const BACKTICK = '`(?:\\\\[\\s\\S]|[^`\\\\])*`?';
const TRIPLE = String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)`;
const CHARACTER = String.raw`'(?:\\[^\n]{1,10}?|[^'\\\n])'`;   // and not a Rust lifetime

const SLASHES = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`;
const HASH = String.raw`(?<![\w$\{])#[^\n]*`;

function language(comment, string, keywords = '') {
    const pattern = [
        comment && `(?<comment>${comment})`,
        `(?<string>${string})`,
        String.raw`(?<word>[\p{L}_$][\p{L}\p{N}_$]*)`,
        String.raw`(?<number>\d[\w.]*)`,
    ].filter(Boolean).join('|');
    return { pattern: new RegExp(pattern, 'gu'), keywords: words(keywords) };
}

const javascript = language(SLASHES, [DOUBLE, SINGLE, BACKTICK].join('|'),
    'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface let namespace new null of private protected public readonly return set static super switch this throw true try type typeof undefined var void while with yield');

const c = language(SLASHES, [DOUBLE, CHARACTER].join('|'),
    'abstract auto bool boolean break byte case catch char class const constexpr continue default delete do double else enum explicit extends extern false final finally float for friend goto if implements import inline instanceof int interface internal long namespace new null nullptr operator override package private protected public readonly register return sealed short signed sizeof static string struct super switch template this throw throws true try typedef typename union unsigned using var virtual void volatile while');

const go = language(SLASHES, [DOUBLE, CHARACTER, BACKTICK].join('|'),
    'break case chan const continue default defer else fallthrough false for func go goto if import interface iota map nil package range return select struct switch true type var');

const rust = language(SLASHES, [DOUBLE, CHARACTER].join('|'),
    'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while');

const python = language(HASH, [TRIPLE, DOUBLE, SINGLE].join('|'),
    'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield');

const shell = language(HASH, [DOUBLE, SINGLE].join('|'),
    'break case continue do done elif else esac exit export fi for function if in local return then until while');

const ruby = language(HASH, [DOUBLE, SINGLE].join('|'),
    'and begin break case class def do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield');

const config = language(HASH, [TRIPLE, DOUBLE, SINGLE].join('|'), 'true false null yes no on off');

const json = language('', DOUBLE, 'true false null');

const css = language(String.raw`\/\*[\s\S]*?(?:\*\/|$)`, [DOUBLE, SINGLE].join('|'));

// Quotes count only in a tag, and not in the text between tags.
const markup = {
    pattern: /(?<comment><!--[\s\S]*?(?:-->|$))|(?<keyword><[/!?]?[\w:.-]+|[/?]?>)|(?<string>(?<==\s*)(?:"[^"]*"|'[^']*'))/gu,
    keywords: new Set(),
};

const LANGUAGES = new Map([
    ['js mjs cjs jsx ts mts cts tsx', javascript],
    ['c h cc cpp cxx hh hpp hxx java cs vala kt', c],
    ['go', go],
    ['rs', rust],
    ['py pyi', python],
    ['sh bash zsh', shell],
    ['rb', ruby],
    ['yaml yml clangd clang-format clang-tidy toml cargo.lock poetry.lock uv.lock', config],
    ['ini conf cfg wrap desktop editorconfig gitmodules service timer socket properties', config],
    ['json jsonc jsonl webmanifest geojson code-workspace', json],
    ['css', css],
    ['html htm xhtml xml svg ui xsd xsl xslt csproj props targets plist', markup],
    ['build', python],     // meson.build
].flatMap(([extensions, definition]) => extensions.split(' ').map((extension) => [extension, definition])));

// What a map has for a file of this name, by the whole of it or else by its extension, or
// null. An extension such as .lock is not enough to tell.
export function findByName(map, name) {
    const lower = name.toLowerCase();
    return map.get(lower) ?? map.get(lower.slice(lower.lastIndexOf('.') + 1)) ?? null;
}

// The language of a file of this name, or null for plain text.
export function languageOf(name) {
    return findByName(LANGUAGES, name);
}

// What to take a file to be called, to know its language. Commands in shell mostly have no
// extension, and say what runs them.
export function nameByText(name, text) {
    return !name.includes('.') && /^#!.*\b(ba|da|k)?sh\b/.test(text.split('\n', 1)[0]) ? 'sh' : name;
}

export function escape(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function kindOf({ comment, string, keyword, number, word }, keywords) {
    if (comment !== undefined) return 'comment';
    if (string !== undefined) return 'string';
    if (number !== undefined) return 'number';
    if (keyword !== undefined || keywords.has(word)) return 'keyword';
    return null;
}

// The text as HTML, with what is coloured in <span class="comment"> and so on.
// Only what is between `from` and `to` is returned, though what comes before
// can decide its colours.
export function highlight(text, definition, from = 0, to = text.length) {
    if (!definition) return escape(text.slice(from, to));

    let html = '';
    let end = from;

    for (const match of text.matchAll(definition.pattern)) {
        if (match.index >= to) break;

        const matchEnd = Math.min(match.index + match[0].length, to);
        if (matchEnd <= from) continue;

        const kind = kindOf(match.groups, definition.keywords);
        if (kind) {
            const start = Math.max(match.index, from);
            html += `${escape(text.slice(end, start))}<span class="${kind}">${escape(text.slice(start, matchEnd))}</span>`;
            end = matchEnd;
        }
    }

    return html + escape(text.slice(end, to));
}
