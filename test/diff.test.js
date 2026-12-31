import { diffLines } from '../src/frontend/diff.js';

const diff = (from, to) => diffLines([...from], [...to]).map((change) => [change.from, change.to]);

// Makes the changes, which must give `to`.
const apply = (from, to) => {
    const result = [...from];

    for (const change of diffLines([...from], [...to]).reverse()) {
        result.splice(change.from[0], change.from[1] - change.from[0], ...to.slice(...change.to));
    }

    return result.join('');
};

it('finds the lines that were added, removed and replaced', () => {
    expect(diff('abc', 'abc')).toEqual([]);
    expect(diff('', 'ab')).toEqual([[[0, 0], [0, 2]]]);
    expect(diff('ab', '')).toEqual([[[0, 2], [0, 0]]]);
    expect(diff('abcdefg', 'aXcdfgY')).toEqual([[[1, 2], [1, 2]], [[4, 5], [4, 4]], [[7, 7], [6, 7]]]);
});

it('chooses the last of the places where a change could be', () => {
    expect(diff('a}b}c', 'X}b}}c')).toEqual([[[0, 1], [0, 1]], [[4, 4], [4, 5]]]);
});

it('makes one text into the other, whatever they are', () => {
    let seed = 1;
    const random = (below) => {
        seed = seed * 48271 % 2147483647;

        return seed % below;
    };
    const text = () => Array.from({ length: random(12) }, () => 'abc'[random(3)]).join('');

    for (let i = 0; i < 2000; i++) {
        const [from, to] = [text(), text()];
        expect(apply(from, to)).toBe(to);
    }
});

it('replaces all that is between the ends of texts with too little in common', () => {
    const lines = (name) => ['first', ...Array.from({ length: 2000 }, (_, i) => `${name}${i}`), 'last'];
    expect(diffLines(lines('a'), lines('b'))).toEqual([{ from: [1, 2001], to: [1, 2001] }]);
});
