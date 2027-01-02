// Colours source code by its syntax, with Tree-sitter. Meson builds its parsers, which
// are not in the repository, so there may be none to load.

import { escape, findByName } from './highlight.js';
import { difference } from './history.js';
import { Syntax } from './syntax.js';

// A grammar's own queries, and those here to add to them.
const theirs = (language, file = 'highlights') => `tree-sitter/${language}/queries/${file}.scm`;
const ours = (language) => `queries/${language}.scm`;

// By file extension, or a file's whole name: a parser, and queries of which the later patterns win.
const GRAMMARS = new Map([
    ['js mjs cjs jsx', 'javascript',
        [theirs('javascript'), theirs('javascript', 'highlights-jsx'), ours('javascript')]],
    ['ts mts cts', 'typescript',
        [theirs('typescript'), theirs('javascript'), ours('javascript')]],
    ['tsx', 'tsx',
        [theirs('typescript'), theirs('javascript'), theirs('javascript', 'highlights-jsx'), ours('javascript')]],
    ['c', 'c', [theirs('c'), ours('c')]],
    // A .h may be either, and C++'s grammar reads most C.
    ['cc cpp cxx h hh hpp hxx ipp inl tpp', 'cpp', [theirs('c'), theirs('cpp'), ours('c'), ours('cpp')]],
    ['java', 'java', [theirs('java'), ours('java')]],
    ['scala sc sbt', 'scala', [theirs('scala')]],
    ['cs', 'c_sharp', [theirs('c-sharp'), ours('c-sharp')]],
    ['kt kts', 'kotlin', [ours('kotlin')]],
    ['go', 'go', [theirs('go'), ours('go')]],
    ['rs', 'rust', [theirs('rust'), ours('rust')]],
    ['py pyi', 'python', [theirs('python'), ours('python')]],
    ['sh bash zsh bats', 'bash', [theirs('bash')]],
    ['rb rake gemspec ru gemfile rakefile', 'ruby', [theirs('ruby'), ours('ruby')]],
    ['php module phtml phpt', 'php', [ours('php')]],
    ['lua', 'lua', [ours('lua')]],
    // These are mostly the whole of a file's name.
    ['makefile gnumakefile mk', 'make', [ours('make')]],
    ['dockerfile containerfile', 'dockerfile', [ours('dockerfile')]],
    ['yaml yml clangd clang-format clang-tidy', 'yaml', [theirs('yaml')]],
    ['toml cargo.lock poetry.lock uv.lock', 'toml', [theirs('toml'), ours('toml')]],
    // A .conf could be anything, and this grammar fails on a .desktop's Name[de].
    ['ini cfg wrap editorconfig gitmodules service timer socket properties', 'ini', [ours('ini')]],
    ['json jsonc jsonl webmanifest geojson code-workspace', 'json', [theirs('json'), ours('json')]],
    ['css', 'css', [theirs('css'), ours('css')]],
    ['scss', 'scss', [ours('scss')]],
    ['html htm', 'html', [theirs('html'), ours('html')]],
    ['xml xhtml svg ui xsd xsl xslt csproj props targets plist', 'xml', [ours('xml')]],
    ['md markdown', 'markdown', [ours('markdown')]],
    ['diff patch', 'diff', [ours('diff')]],
].flatMap(([extensions, parser, queries]) => {
    const grammar = { parser: `tree-sitter/parsers/${parser}.wasm`, queries };
    return extensions.split(' ').map((extension) => [extension, grammar]);
}));

// The files of the grammar for a file of this name, if there is one.
export function grammarOf(name) {
    return findByName(GRAMMARS, name);
}

// The class for each of the queries' names, or for the part before its first
// dot. The rest are not coloured, and leave any colour from another pattern for
// the same code, except for 'embedded', which is code inside a string.
const KINDS = new Map(Object.entries({
    'comment': 'comment',
    'string': 'string',
    'number': 'number',
    'constant': 'number',
    'constant.builtin': 'keyword',
    'boolean': 'keyword',
    'keyword': 'keyword',
    'tag': 'keyword',
    'function': 'function',
    'constructor': 'type',
    'type': 'type',
    'escape': 'string',
    'embedded': '',
    'property': 'property',
    'attribute': 'property',
    'added': 'added',
    'removed': 'removed',
}));

function kindOf(name) {
    return KINDS.get(name) ?? KINDS.get(name.split('.')[0]) ?? null;
}

// The text between `from` and `to` as HTML, coloured by `captures`, each a
// { name, start, end }, with one inside another after it. That is drawn over the
// other, even in no colour.
export function colour(text, captures, from = 0, to = text.length) {
    const kinds = new Array(to - from).fill(null);
    let last = null;
    for (const capture of captures) {
        const { name, start, end } = capture;
        const kind = kindOf(name);
        if (kind !== null || start !== last?.start || end !== last.end) {
            // A negative index would count from the end.
            kinds.fill(kind, Math.max(start - from, 0), Math.max(end - from, 0));
        }
        last = capture;
    }

    let html = '';
    for (let start = 0, end; start < kinds.length; start = end) {
        const kind = kinds[start];
        end = start + 1;
        while (end < kinds.length && kinds[end] === kind) end++;

        const code = escape(text.slice(from + start, from + end));
        html += kind ? `<span class="${kind}">${code}</span>` : code;
    }
    return html;
}

// Where an index into the text is, as Tree-sitter has it.
function pointAt(text, index) {
    let row = 0;
    let start = 0;

    for (let end; (end = text.indexOf('\n', start)) >= 0 && end < index; start = end + 1) {
        row++;
    }

    return { index, row, column: index - start };
}

// What to tell a tree of the change from one text to another.
function editBetween(from, to) {
    const { start, removed, inserted } = difference(from, to);
    const oldEnd = start + removed.length;
    const newEnd = start + inserted.length;

    return { start: pointAt(from, start), oldEnd: pointAt(from, oldEnd), newEnd: pointAt(to, newEnd) };
}

// A function from text to HTML, for an instance of a language's module, which is for
// this alone, and the text of its queries. It takes where in the text to start and end,
// too, to return only that part.
export function createHighlighter(instance, queries) {
    // Some patterns are for names that are not local variables, which this cannot tell,
    // and would take for any name.
    const syntax = new Syntax(instance, queries.join('\n'), (without) => without.includes('local'));

    // The last text, as parsing the next is quick if little of it has changed. Null if
    // there is none, or it could not be parsed.
    let parsed = null;

    function parse(text) {
        if (text === parsed) return;

        const edit = parsed === null ? null : editBetween(parsed, text);
        parsed = null;
        syntax.parse(text, edit);
        parsed = text;
    }

    return (text, from = 0, to = text.length) => {
        parse(text);

        return colour(text, syntax.captures(from, to), from, to);
    };
}

async function load({ parser, queries }) {
    const [wasm, ...sources] = await Promise.all([
        fetch(parser).then((response) => response.arrayBuffer()),
        ...queries.map((query) => fetch(query).then((response) => response.text())),
    ]);
    const { instance } = await WebAssembly.instantiate(wasm);

    return createHighlighter(instance, sources);
}

const loaded = new Map();

// A function from text to HTML for a file of this name, or null if there is no
// grammar for it. Each grammar is loaded once, when it is first needed.
export async function loadHighlighter(name) {
    const grammar = grammarOf(name);
    if (!grammar) return null;

    if (!loaded.has(grammar)) {
        loaded.set(grammar, load(grammar).catch((error) => {
            console.warn(`No Tree-sitter grammar for ${name}: ${error}`);
            return null;
        }));
    }
    return loaded.get(grammar);
}
