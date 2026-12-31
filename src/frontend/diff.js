// The most lines to find removed and added between two texts. Looking for more
// at every key press would be slow.
const MAX_EDITS = 1000;

// What to replace in the lines `from` to make them `to`, in order. Each is
// { from: [start, end], to: [start, end] }, either of which may be empty, but
// not both. If the two have too little in common, one replaces all that is
// between the lines they start and end with.
export function diffLines(from, to) {
    const shorter = Math.min(from.length, to.length);
    let start = 0;

    while (start < shorter && from[start] === to[start]) {
        start++;
    }

    let end = 0;

    while (end < shorter - start && from[from.length - 1 - end] === to[to.length - 1 - end]) {
        end++;
    }

    const pairs = commonLines(from.slice(start, from.length - end), to.slice(start, to.length - end))
        .map(([x, y]) => [x + start, y + start]);

    return slideDown(between(pairs, start, from.length - end, to.length - end), from, to);
}

// The changes that leave each pair of lines [from, to] as they are.
function between(pairs, start, fromEnd, toEnd) {
    const changes = [];
    let [x, y] = [start, start];

    for (const [nextX, nextY] of [...pairs, [fromEnd, toEnd]]) {
        if (nextX > x || nextY > y) {
            changes.push({ from: [x, nextX], to: [y, nextY] });
        }

        [x, y] = [nextX + 1, nextY + 1];
    }

    return changes;
}

// Pairs of the indices of lines that are the same in both, in order, as many as
// there can be: Myers' algorithm. None if there are too many others.
function commonLines(from, to) {
    // Nothing can be the same.
    if (!from.length || !to.length) return [];

    const most = Math.min(from.length + to.length, MAX_EDITS);

    // How far into `from` each diagonal, on which x - y is the same, has got.
    const middle = most + 1;
    const furthest = new Int32Array(2 * most + 3);

    // `furthest` as it was before each number of edits, from diagonal
    // -edits - 1.
    const trace = [];

    for (let edits = 0; edits <= most; edits++) {
        trace.push(furthest.slice(middle - edits - 1, middle + edits + 2));

        for (let diagonal = -edits; diagonal <= edits; diagonal += 2) {
            const previous = previousDiagonal(furthest, middle, diagonal, edits);
            let x = furthest[middle + previous] + (previous < diagonal ? 1 : 0);

            while (x < from.length && x - diagonal < to.length && from[x] === to[x - diagonal]) {
                x++;
            }

            furthest[middle + diagonal] = x;

            if (x >= from.length && x - diagonal >= to.length) {
                return retrace(trace, from.length, to.length);
            }
        }
    }

    return [];
}

// The diagonal to come from: the one above, by adding a line, or the one below,
// by removing one.
function previousDiagonal(furthest, middle, diagonal, edits) {
    const adds = diagonal === -edits
        || (diagonal !== edits && furthest[middle + diagonal - 1] < furthest[middle + diagonal + 1]);

    return adds ? diagonal + 1 : diagonal - 1;
}

function retrace(trace, x, y) {
    const pairs = [];

    for (let edits = trace.length - 1; edits >= 0; edits--) {
        const previous = previousDiagonal(trace[edits], edits + 1, x - y, edits);
        const previousX = trace[edits][edits + 1 + previous];
        const previousY = previousX - previous;

        while (x > previousX && y > previousY) {
            pairs.push([--x, --y]);
        }

        [x, y] = [previousX, previousY];
    }

    return pairs.reverse();
}

// Where the same lines could be added or removed at one of several places, as
// when they are blank, chooses the last.
function slideDown(changes, from, to) {
    for (let i = changes.length - 1; i >= 0; i--) {
        const change = changes[i];
        const adds = change.from[0] === change.from[1];
        const removes = change.to[0] === change.to[1];
        if (!adds && !removes) continue;

        const lines = adds ? to : from;
        const range = adds ? change.to : change.from;
        const limit = changes[i + 1]?.[adds ? 'to' : 'from'][0] ?? lines.length;

        while (range[1] < limit && lines[range[0]] === lines[range[1]]) {
            for (const side of [change.from, change.to]) {
                side[0]++;
                side[1]++;
            }
        }
    }

    return changes;
}
