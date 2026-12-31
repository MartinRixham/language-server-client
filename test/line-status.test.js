import { LineStatus, statusHtml } from '../src/frontend/line-status.js';

const statusOf = (text, versions) => {
    const { lines, removed } = new LineStatus({ conflicted: false, ...versions }).of(text);

    return [lines, Object.fromEntries(removed)];
};

it('tells lines that are staged from those that are not', () => {
    const versions = { head: 'a\nb\nc\nd\n', index: 'a\nB\nc\nd\n' };
    expect(statusOf('new\na\nB\nc\nD', versions)).toEqual([['modified', null, 'staged', null, 'modified'], {}]);
});

it('marks where lines are gone, staged or not', () => {
    const versions = { head: 'a\nb\nc\nd\ne\n', index: 'a\nc\nd\ne\n' };
    expect(statusOf('new\na\nc\nd', versions)).toEqual([['modified', null, null, null], { 2: 'staged', 4: 'modified' }]);
});

it('marks every line of a new file', () => {
    expect(statusOf('a\nb', { head: null, index: null })).toEqual([['untracked', 'untracked'], {}]);
    expect(statusOf('a\nb', { head: null, index: 'a\nb\n' })).toEqual([['staged', 'staged'], {}]);
});

it('marks conflicts until they are resolved', () => {
    const versions = { head: 'a\nours\n', index: 'a\nours\n', conflicted: true };
    expect(statusOf('a\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\nb', versions))
        .toEqual([[null, ...new Array(5).fill('conflicted'), 'modified'], {}]);
    expect(statusOf('a\ntheirs', versions)).toEqual([[null, 'modified'], {}]);
});

it('does not mind how lines end', () => {
    expect(statusOf('a\nb', { head: 'a\r\nb\r\n', index: 'a\nb' })).toEqual([[null, null], {}]);
    expect(statusOf('', { head: '', index: '' })).toEqual([[], {}]);
});

it('has a block for each run of lines, and for lines that are gone', () => {
    const status = { lines: [null, null, 'modified'], removed: new Map([[1, 'staged'], [3, 'modified']]) };
    expect(statusHtml(status)).toBe('<div data-status=""> </div><div data-removed="staged"></div>'
        + '<div data-status=""> </div><div data-status="modified"> </div><div data-removed="modified"></div>');
});
