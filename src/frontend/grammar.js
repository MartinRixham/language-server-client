// Colours source code by its syntax, with Tree-sitter. Meson downloads its
// parsers, which are not in the repository, so there may be none to load.

import { escape } from './highlight.js';
import { difference } from './history.js';

// A grammar's own queries, and those here to add to them.
const theirs = (language, file = 'highlights') => `tree-sitter/${language}/queries/${file}.scm`;
const ours = (language) => `queries/${language}.scm`;

// By file extension: a parser, and queries of which the later patterns win.
const GRAMMARS = new Map([
    ['js mjs cjs jsx', 'javascript/tree-sitter-javascript.wasm',
        [theirs('javascript'), theirs('javascript', 'highlights-jsx'), ours('javascript')]],
    ['ts mts cts', 'typescript/tree-sitter-typescript.wasm',
        [theirs('typescript'), theirs('javascript'), ours('javascript')]],
    ['tsx', 'typescript/tree-sitter-tsx.wasm',
        [theirs('typescript'), theirs('javascript'), theirs('javascript', 'highlights-jsx'), ours('javascript')]],
    ['c', 'c/tree-sitter-c.wasm', [theirs('c'), ours('c')]],
    // A .h may be either, and C++'s grammar reads most C.
    ['cc cpp cxx h hh hpp hxx', 'cpp/tree-sitter-cpp.wasm', [theirs('c'), theirs('cpp'), ours('c'), ours('cpp')]],
    ['java', 'java/tree-sitter-java.wasm', [theirs('java'), ours('java')]],
    ['scala sc sbt', 'scala/tree-sitter-scala.wasm', [theirs('scala')]],
    ['cs', 'c-sharp/tree-sitter-c_sharp.wasm', [theirs('c-sharp'), ours('c-sharp')]],
    ['kt kts', 'kotlin/tree-sitter-kotlin.wasm', [ours('kotlin')]],
    ['go', 'go/tree-sitter-go.wasm', [theirs('go'), ours('go')]],
    ['rs', 'rust/tree-sitter-rust.wasm', [theirs('rust'), ours('rust')]],
    ['py pyi', 'python/tree-sitter-python.wasm', [theirs('python'), ours('python')]],
    ['sh bash zsh', 'bash/tree-sitter-bash.wasm', [theirs('bash')]],
    ['rb rake gemspec ru gemfile rakefile', 'ruby/tree-sitter-ruby.wasm', [theirs('ruby'), ours('ruby')]],
    ['php', 'php/tree-sitter-php.wasm', [ours('php')]],
    ['lua', 'lua/tree-sitter-lua.wasm', [ours('lua')]],
    // These are mostly the whole of a file's name.
    ['makefile gnumakefile mk', 'make/tree-sitter-make.wasm', [ours('make')]],
    ['dockerfile containerfile', 'dockerfile/tree-sitter-dockerfile.wasm', [ours('dockerfile')]],
    ['yaml yml', 'yaml/tree-sitter-yaml.wasm', [theirs('yaml')]],
    ['toml', 'toml/tree-sitter-toml.wasm', [theirs('toml'), ours('toml')]],
    // A .conf could be anything, and this grammar fails on a .desktop's Name[de].
    ['ini cfg wrap editorconfig gitmodules', 'ini/tree-sitter-ini.wasm', [ours('ini')]],
    ['json jsonc', 'json/tree-sitter-json.wasm', [theirs('json'), ours('json')]],
    ['css', 'css/tree-sitter-css.wasm', [theirs('css'), ours('css')]],
    ['scss', 'scss/tree-sitter-scss.wasm', [ours('scss')]],
    ['html htm', 'html/tree-sitter-html.wasm', [theirs('html'), ours('html')]],
    ['xml svg ui', 'xml/tree-sitter-xml.wasm', [ours('xml')]],
    ['md markdown', 'markdown/tree-sitter-markdown.wasm', [ours('markdown')]],
    ['diff patch', 'diff/tree-sitter-diff.wasm', [ours('diff')]],
].flatMap(([extensions, parser, queries]) => {
    const grammar = { parser: `tree-sitter/${parser}`, queries };
    return extensions.split(' ').map((extension) => [extension, grammar]);
}));

// The files of the grammar for a file of this name, if there is one.
export function grammarOf(name) {
    return GRAMMARS.get(name.slice(name.lastIndexOf('.') + 1).toLowerCase()) ?? null;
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

let runtime = null;

async function loadRuntime() {
    const module = await import('./tree-sitter/runtime/web-tree-sitter.js');
    await module.Parser.init();
    return module;
}

// Where an index into the text is, as Tree-sitter has it.
function pointAt(text, index) {
    let row = 0;
    let start = 0;

    for (let end; (end = text.indexOf('\n', start)) >= 0 && end < index; start = end + 1) {
        row++;
    }

    return { row, column: index - start };
}

// What to tell a tree of the change from one text to another.
function editBetween(from, to) {
    const { start, removed, inserted } = difference(from, to);
    const oldEnd = start + removed.length;
    const newEnd = start + inserted.length;

    return {
        startIndex: start,
        oldEndIndex: oldEnd,
        newEndIndex: newEnd,
        startPosition: pointAt(from, start),
        oldEndPosition: pointAt(from, oldEnd),
        newEndPosition: pointAt(to, newEnd),
    };
}

// A function from text to HTML, for a language and the text of its queries. It
// takes where in the text to start and end, too, to return only that part.
export function createHighlighter({ Parser, Query, Edit }, language, queries) {
    const query = new Query(language, queries.join('\n'));
    // Some patterns are for names that are not local variables, which the
    // runtime cannot tell, and would take for any name.
    query.refutedProperties.forEach((properties, pattern) => {
        if (properties && 'local' in properties) query.disablePattern(pattern);
    });

    const parser = new Parser();
    parser.setLanguage(language);

    // The last text and its tree, as parsing the next is quick if little of it
    // has changed.
    let parsed = '';
    let tree = null;

    function parse(text) {
        if (tree && text === parsed) return;

        const old = tree;
        tree = null;

        try {
            old?.edit(new Edit(editBetween(parsed, text)));
            tree = parser.parse(text, old);
            parsed = text;
        }
        finally {
            old?.delete();   // it is in WebAssembly's memory, which is not collected
        }
    }

    return (text, from = 0, to = text.length) => {
        parse(text);

        const captures = query.captures(tree.rootNode, { startIndex: from, endIndex: to });

        return colour(text, captures.map(({ name, node }) =>
            ({ name, start: node.startIndex, end: node.endIndex })), from, to);
    };
}

async function load({ parser, queries }) {
    const module = await (runtime ??= loadRuntime());
    const [wasm, ...sources] = await Promise.all([
        fetch(parser).then((response) => response.arrayBuffer()),
        ...queries.map((query) => fetch(query).then((response) => response.text())),
    ]);
    const language = await module.Language.load(new Uint8Array(wasm));
    return createHighlighter(module, language, sources);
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
