import { moveProblems, placeProblems, problemsHtml } from '../src/frontend/problems.js';

const between = (startLine, startColumn, endLine, endColumn) => ({
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
});

const at = (start, end, severity = 'error') => ({ start, end, severity });

const range = ({ start, end }) => [start, end];

describe('placing problems', () => {
    const placed = (text, ...ranges) => placeProblems(ranges.map((where) => between(...where)), text).map(range);

    it('finds where they are in the text', () => {
        expect(placed('ab\ncde\nf', [0, 1, 0, 2], [1, 0, 2, 1])).toEqual([[1, 2], [3, 8]]);
    });

    it('gives one between characters something to show it on', () => {
        expect(placed('ab\n\nc', [0, 0, 0, 0], [0, 2, 0, 2], [1, 0, 1, 0])).toEqual([[0, 1], [1, 2], [3, 3]]);
    });

    it('keeps to the text, and to the line', () => {
        expect(placed('ab\nc', [0, 1, 0, 9], [1, 0, 2, 0], [5, 0, 6, 0])).toEqual([[1, 2], [3, 4], [3, 4]]);
        expect(placed('', [1, 0, 1, 0])).toEqual([[0, 0]]);
    });
});

describe('moving problems', () => {
    const moved = (from, to, ...problems) => moveProblems(problems, from, to).map(range);

    it('moves those after a change, and not those before', () => {
        expect(moved('ab cd ef', 'ab cXXd ef', at(0, 2), at(6, 8))).toEqual([[0, 2], [8, 10]]);
    });

    it('stretches one around a change, but not one beside it', () => {
        expect(moved('abcd', 'abXcd', at(0, 4), at(0, 2), at(2, 4))).toEqual([[0, 5], [0, 2], [3, 5]]);
    });

    it('drops those in what is removed, and cuts those partly in it', () => {
        expect(moved('abcdef', 'af', at(2, 4), at(0, 3), at(3, 6))).toEqual([[0, 1], [1, 2]]);
    });
});

describe('the HTML of problems', () => {
    it('marks each, with the worst of those that overlap', () => {
        expect(problemsHtml('a<cd', [at(0, 3, 'warning'), at(1, 2)])).toBe(
            '<span data-severity="warning" data-problems="0">a</span>'
            + '<span data-severity="error" data-problems="0 1">&lt;</span>'
            + '<span data-severity="warning" data-problems="0">c</span>d');
    });

    it('has only the part asked for', () => {
        expect(problemsHtml('ab\ncd\nef', [at(0, 8), at(0, 1)], 3, 6))
            .toBe('<span data-severity="error" data-problems="0">cd\n</span>');
        expect(problemsHtml('ab\ncd\nef', [at(0, 1), at(6, 8)], 3, 6)).toBe('cd\n');
    });

    it('marks an empty line, and only there', () => {
        const mark = '<span data-severity="error" data-problems="0"> </span>';
        expect(problemsHtml('a\n\nb', [at(2, 2)])).toBe(`a\n${mark}\nb`);
        expect(problemsHtml('ab\n', [at(1, 1)])).toBe('ab\n');
    });
});
