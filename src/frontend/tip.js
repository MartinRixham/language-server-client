import { escape } from './highlight.js';

// How long the pointer must rest for before the tip is shown.
const REST_TIME = 400;

// Between what the tip is for and the tip.
const GAP = 4;

// Shows the type of the symbol where the pointer rests, which may come later, and what is
// wrong there. It is above them, if there is room.
export class Tip {

    #lookAt;

    #findType;

    #toHtml;

    #element = null;

    #timer = null;

    // Where in the window the tip stays as it is, or null if there is none.
    #area = null;

    // Whether it is for a symbol, which then takes up all of that.
    #hasSymbol = false;

    // How many times it was hidden. What was asked for before then is not shown.
    #hidden = 0;

    // lookAt(x, y) gives what is at a point in the window: { problems, symbol, areas },
    // with a { message, severity } for each thing wrong there, the symbol or null, and the rectangle that each of the
    // two takes up, the symbol's last, if it is there. findType(symbol) gives a promise
    // of its type, or of null, and toHtml(type) what to show for that.
    constructor(lookAt, findType, toHtml) {
        this.#lookAt = lookAt;
        this.#findType = findType;
        this.#toHtml = toHtml;
    }

    // The pointer has moved to there, and `element` is to be the tip.
    pointAt({ clientX: x, clientY: y, buttons }, element) {
        if (this.#area && contains(this.#area, x, y)) {
            if (this.#hasSymbol) return;

            // There may be a symbol further along in what is wrong.
            clearTimeout(this.#timer);
        }
        else {
            this.hide();
        }

        this.#element = element;

        // Otherwise it is selecting.
        if (!buttons) {
            this.#timer = setTimeout(() => this.#show(x, y), REST_TIME);
        }
    }

    hide() {
        clearTimeout(this.#timer);
        this.#hidden++;
        this.#area = null;

        if (this.#element) {
            this.#element.hidden = true;
        }
    }

    async #show(x, y) {
        const { problems, symbol, areas } = this.#lookAt(x, y);
        if (!areas.length) return;

        const hidden = this.#hidden;
        const html = problems.map(({ message, severity }) =>
            `<div class="problem" data-severity="${severity}">${escape(message)}</div>`).join('');
        this.#area = areas.reduce(overlapOf);
        this.#hasSymbol = !!symbol;

        if (html) {
            this.#showHtml(html, areas.at(-1));
        }

        const type = symbol && await this.#findType(symbol);

        if (type && hidden === this.#hidden) {
            this.#showHtml(`<pre class="declaration">${this.#toHtml(type)}</pre>${html}`, areas.at(-1));
        }
    }

    #showHtml(html, area) {
        this.#element.innerHTML = html;
        this.#element.hidden = false;
        this.#place(area);
    }

    // Below if there is no room above, unless there is even less there.
    #place(area) {
        const { style, parentElement } = this.#element;
        style.maxHeight = '';
        const { offsetWidth, offsetHeight } = this.#element;
        const around = parentElement.getBoundingClientRect();
        const left = Math.min(area.left - around.left, around.width - offsetWidth);
        const above = area.top - around.top - GAP;
        const below = around.height - (area.bottom - around.top) - GAP;
        const isAbove = offsetHeight <= above || above >= below;
        const height = Math.min(offsetHeight, isAbove ? above : below);

        style.maxHeight = `${height}px`;
        style.left = `${Math.max(0, left)}px`;
        style.top = `${isAbove ? above - height : area.bottom - around.top + GAP}px`;
    }
}

// Whether a point is in a rectangle.
export function contains({ left, right, top, bottom }, x, y) {
    return x >= left && x < right && y >= top && y < bottom;
}

function overlapOf(a, b) {
    return {
        left: Math.max(a.left, b.left),
        right: Math.min(a.right, b.right),
        top: Math.max(a.top, b.top),
        bottom: Math.min(a.bottom, b.bottom),
    };
}
