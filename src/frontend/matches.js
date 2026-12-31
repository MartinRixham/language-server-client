// What the matching files and the matching code have in common.

import { escape } from './highlight.js';

// Finds the text, whatever its case.
function finder(text) {
    return new RegExp(text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), 'giu');
}

// The source as HTML, with each match of the text in a <mark>.
export function mark(source, text) {
    let html = '';
    let end = 0;

    for (const { 0: match, index } of source.matchAll(finder(text))) {
        html += `${escape(source.slice(end, index))}<mark>${escape(match)}</mark>`;
        end = index + match.length;
    }

    return html + escape(source.slice(end));
}

// A path's directory, which is empty at the top of the folder, and name.
export function split(path) {
    const slash = path.lastIndexOf('/');

    return { directory: path.slice(0, Math.max(slash, 0)), name: path.slice(slash + 1) };
}

export function note(text) {
    return `<p class="matches-note">${escape(text)}</p>`;
}

export function closeOnEscape(event, close) {
    if (event.key === 'Escape') {
        event.preventDefault();
        close();
    }
}
