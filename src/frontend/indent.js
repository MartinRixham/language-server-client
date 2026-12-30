const DEFAULT = '    ';

// One level of the text's indentation: a tab, or the fewest spaces (two or
// more, as one is likely a comment's) that any line starts with.
export function detectIndent(text) {
    let fewest = Infinity;

    for (const [, space] of text.matchAll(/^(\t| {2,})(?=\S)/gm)) {
        if (space === '\t') return '\t';
        fewest = Math.min(fewest, space.length);
    }

    return fewest <= 8 ? ' '.repeat(fewest) : DEFAULT;
}

// The indentation of the line that `position` is on, up to there.
export function indentAt(text, position) {
    const start = text.lastIndexOf('\n', position - 1) + 1;
    return text.slice(start, position).match(/^[ \t]*/)[0];
}

export function indentLines(lines, indent) {
    return lines.replace(/^(?=.)/gm, indent);
}

export function unindentLines(lines, indent) {
    const width = indent === '\t' ? 4 : indent.length;
    return lines.replace(new RegExp(`^(?:\\t| {1,${width}})`, 'gm'), '');
}
