import { linesInView, linesToDraw } from '../src/frontend/visible-lines.js';

it('finds the lines in view', () => {
    const view = { clientHeight: 100, scrollHeight: 1000 };
    expect(linesInView({ ...view, scrollTop: 0 }, 50)).toEqual([0, 6]);
    expect(linesInView({ ...view, scrollTop: 210 }, 50)).toEqual([9, 17]);
    expect(linesInView({ ...view, scrollTop: 900 }, 50)).toEqual([44, 50]);
});

it('finds every line in view of a text that does not fill its element, and none if it is hidden', () => {
    expect(linesInView({ scrollTop: 0, clientHeight: 100, scrollHeight: 100 }, 2)).toEqual([0, 2]);
    expect(linesInView({ scrollTop: 0, clientHeight: 0, scrollHeight: 0 }, 2)).toEqual([0, 0]);
});

it('draws as many lines again on either side', () => {
    expect(linesToDraw([20, 30], 100)).toEqual([10, 40]);
    expect(linesToDraw([0, 6], 100)).toEqual([0, 12]);
    expect(linesToDraw([95, 100], 100)).toEqual([90, 100]);
});
