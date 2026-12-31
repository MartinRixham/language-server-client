import { detectIndent, indentAt, indentLines, unindentLines } from '../src/frontend/indent.js';

it('detects indentation', () => {
    expect(detectIndent('a\n  b\n    c')).toBe('  ');
    expect(detectIndent('a\n\tb')).toBe('\t');
    expect(detectIndent('/*\n * a\n */')).toBe('    ');
});

it('indents and unindents lines', () => {
    expect(indentAt('a\n    b', 7)).toBe('    ');
    expect(indentAt('a\n    b', 4)).toBe('  ');
    expect(indentLines('a\n\n  b', '  ')).toBe('  a\n\n    b');
    expect(unindentLines('    a\n b\n\tc\nd', '  ')).toBe('  a\nb\nc\nd');
});
