// Which lines of a text are in view in an element that scrolls, as [first, end],
// where `end` is after the last. It may count one too many on either side, as
// for the element's padding. They are found by how far it has scrolled, as
// lines are not quite as high as their style has them.
export function linesInView({ scrollTop, clientHeight, scrollHeight }, count) {
    // It is not shown.
    if (!scrollHeight) return [0, 0];

    const first = Math.floor(scrollTop / scrollHeight * count) - 1;
    const end = Math.ceil((scrollTop + clientHeight) / scrollHeight * count) + 1;

    return [clamp(first, count), clamp(end, count)];
}

// Those to draw for them: as many again on either side, so that scrolling a
// little needs no more.
export function linesToDraw([first, end], count) {
    const more = end - first;

    return [clamp(first - more, count), clamp(end + more, count)];
}

function clamp(line, count) {
    return Math.min(Math.max(line, 0), count);
}
