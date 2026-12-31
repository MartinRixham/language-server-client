import { escape } from './highlight.js';
import { difference } from './history.js';

// From the worst.
const SEVERITIES = ['error', 'warning', 'info'];

// The worst of these severities, or null if there are none.
export function worstOf(severities) {
    return SEVERITIES.find((severity) => severities.includes(severity)) ?? null;
}

// Problems as a language server gives them, with where they are in the text: from
// `start` to `end`, in place of a { line, column } for each. One that is between
// characters gets one of those beside it, to have something to show it on, unless
// its line is empty.
export function placeProblems(problems, text) {
    const starts = [0];

    for (let end; (end = text.indexOf('\n', starts.at(-1))) >= 0;) {
        starts.push(end + 1);
    }

    const indexOf = ({ line, column }) => {
        if (line >= starts.length) return text.length;

        const lineEnd = (starts[line + 1] ?? text.length + 1) - 1;

        return Math.min(starts[line] + column, lineEnd);
    };

    return problems.map((problem) => {
        let start = indexOf(problem.start);
        let end = Math.max(start, indexOf(problem.end));

        if (start === end) {
            if (end < text.length && text[end] !== '\n') {
                end++;
            }
            else if (start > 0 && text[start - 1] !== '\n') {
                start--;
            }
        }

        return { ...problem, start, end };
    });
}

// The problems where they are once `from` becomes `to`, without those in what is
// removed.
export function moveProblems(problems, from, to) {
    if (from === to || !problems.length) return problems;

    const { start, removed, inserted } = difference(from, to);
    const removedEnd = start + removed.length;
    const growth = inserted.length - removed.length;

    return problems.flatMap((problem) => {
        const movedStart = problem.start >= removedEnd ? problem.start + growth : Math.min(problem.start, start);
        // What is typed after a problem is not part of it.
        const movedEnd = problem.end <= start ? problem.end : Math.max(problem.end, removedEnd) + growth;
        const wasRemoved = problem.start >= start && problem.end <= removedEnd && removed;

        return wasRemoved ? [] : [{ ...problem, start: movedStart, end: Math.max(movedStart, movedEnd) }];
    });
}

// The text between `from` and `to` as HTML, with what has problems in a
// <span data-severity="error" data-problems="0 2">, for the worst of them, and
// the indices of them all.
export function problemsHtml(text, problems, from = 0, to = text.length) {
    const shown = problems
        .map(({ start, end, severity }, index) => ({ start, end, severity, index }))
        .filter(({ start, end }) => start < to && end >= from);

    const edges = new Set([from, to]);

    for (const { start, end } of shown) {
        edges.add(Math.max(start, from));
        edges.add(Math.min(end, to));
    }

    const mark = (code, found) => {
        const severity = worstOf(found.map((problem) => problem.severity));
        const indices = found.map(({ index }) => index).join(' ');

        return `<span data-severity="${severity}" data-problems="${indices}">${code}</span>`;
    };

    const places = [...edges].sort((a, b) => a - b);
    let html = '';

    places.forEach((start, i) => {
        // On an empty line, so a space there moves nothing.
        const empty = shown.filter((problem) => problem.start === start && problem.end === start
            && (start === 0 || text[start - 1] === '\n') && (start === text.length || text[start] === '\n'));

        if (empty.length) {
            html += mark(' ', empty);
        }

        const end = places[i + 1];
        if (end === undefined) return;

        const code = escape(text.slice(start, end));
        const found = shown.filter((problem) => problem.start <= start && problem.end >= end);
        html += found.length ? mark(code, found) : code;
    });

    return html;
}
