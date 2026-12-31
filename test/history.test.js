import { History } from '../src/frontend/history.js';

describe('the history', () => {
    let history;
    let text;
    let selection;

    const change = (to, before, after, kind) => {
        history.record(text, to, before, after, kind);
        text = to;
    };

    const apply = (step) => {
        if (!step) return false;

        text = text.slice(0, step.start) + step.text + text.slice(step.end);
        ({ selection } = step);
        return true;
    };

    const undo = () => apply(history.undo());

    const redo = () => apply(history.redo());

    beforeEach(() => {
        history = new History();
        text = 'abc';
        selection = null;
    });

    it('undoes and redoes each change, with its selection', () => {
        change('aXc', [1, 2], [2, 2]);
        change('aX', [3, 3], [2, 2]);

        undo();
        expect([text, selection]).toEqual(['aXc', [3, 3]]);
        undo();
        expect([text, selection]).toEqual(['abc', [1, 2]]);
        expect(undo()).toBe(false);

        redo();
        expect([text, selection]).toEqual(['aXc', [2, 2]]);
        redo();
        expect([text, selection]).toEqual(['aX', [2, 2]]);
        expect(redo()).toBe(false);
    });

    it('forgets what was undone at another change', () => {
        change('abcd', [3, 3], [4, 4]);
        undo();
        change('abce', [3, 3], [4, 4]);
        expect(redo()).toBe(false);
        undo();
        expect(text).toBe('abc');
    });

    it('joins changes of a kind', () => {
        change('abcd', [3, 3], [4, 4], 'typing');
        change('abcde', [4, 4], [5, 5], 'typing');
        undo();
        expect([text, selection]).toEqual(['abc', [3, 3]]);
        redo();
        expect([text, selection]).toEqual(['abcde', [5, 5]]);
    });

    it('joins deletions, either way', () => {
        change('ab', [3, 3], [2, 2], 'back');
        change('a', [2, 2], [1, 1], 'back');
        undo();
        expect(text).toBe('abc');

        change('bc', [0, 0], [0, 0], 'forward');
        change('c', [0, 0], [0, 0], 'forward');
        undo();
        expect(text).toBe('abc');
    });

    it('does not join changes of other kinds, or elsewhere, or after a step has ended', () => {
        change('abcd', [3, 3], [4, 4], 'typing');
        change('abc', [4, 4], [3, 3], 'back');
        change('Xabc', [0, 0], [1, 1], 'back');
        history.endStep();
        change('XYabc', [1, 1], [2, 2], 'back');

        for (const expected of ['Xabc', 'abc', 'abcd', 'abc']) {
            undo();
            expect(text).toBe(expected);
        }
    });

    it('does not join a change to one before an undo', () => {
        change('abcd', [3, 3], [4, 4], 'typing');
        history.endStep();
        change('abcde', [4, 4], [5, 5], 'typing');
        undo();
        change('abcdf', [4, 4], [5, 5], 'typing');
        undo();
        expect(text).toBe('abcd');
    });

    it('drops changes that change nothing, or cancel out', () => {
        change('abc', [3, 3], [3, 3]);
        change('abcd', [3, 3], [4, 4], 'composition');
        change('abc', [4, 4], [3, 3], 'composition');
        expect(undo()).toBe(false);

        change('abcd', [3, 3], [4, 4], 'typing');
        history.endStep();
        change('abcde', [4, 4], [5, 5], 'composition');
        change('abcd', [5, 5], [4, 4], 'composition');
        change('abcdf', [4, 4], [5, 5], 'composition');
        undo();
        expect(text).toBe('abcd');
    });
});
