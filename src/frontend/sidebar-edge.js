import { Binding } from './lib/datum/Datum.js';

// The least that the side bar, and the editor beside it, can be narrowed to.
// The style sheet has the same limits, for when the window is made smaller.
const MIN_WIDTH = 160;
const MIN_EDITOR_WIDTH = 200;

// How far an arrow key moves the edge.
const STEP = 10;

// The edge between the side bar and the editor, which the user can drag, or
// move with the arrow keys, to make the side bar wider or narrower.
export class SidebarEdge {

    // In pixels, or null for the style sheet's own.
    width = null;

    // Where in the edge the pointer took hold of it, or null if it has not.
    #grip = null;

    // The width when it did.
    #widthBefore = null;

    // Gives the side bar the width it had last time.
    async restore() {
        const width = await app.api.call('sidebarWidth');

        // Unless the user was quicker.
        if (width && this.width === null) {
            this.width = width;
        }
    }

    handle = new Binding({
        update(element) {
            if (this.width !== null) {
                element.closest('.workspace').style.setProperty('--sidebar-width', `${this.width}px`);
            }
        },
        events: {
            // Or the editor would lose the focus to the edge.
            mousedown(event) { event.preventDefault(); },
            pointerdown(event, element) {
                if (event.button !== 0) return;

                element.setPointerCapture(event.pointerId);
                this.#grip = event.clientX - this.#shownWidth(element);
                this.#widthBefore = this.width;
            },
            pointermove(event, element) {
                if (this.#grip !== null) {
                    this.#resize(event.clientX - this.#grip, element);
                }
            },
            // However the drag ends.
            lostpointercapture() {
                this.#grip = null;

                if (this.width !== this.#widthBefore) {
                    this.#save();
                }
            },
            focus(_, element) { this.#describe(element); },
            keydown(event, element) {
                if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

                event.preventDefault();
                this.#resize(this.#shownWidth(element) + (event.key === 'ArrowLeft' ? -STEP : STEP), element);
                this.#describe(element);
                this.#save();
            },
        },
    });

    // Which differs from `width` if the window has no room for that.
    #shownWidth(element) {
        return element.closest('.workspace').querySelector('.sidebar').getBoundingClientRect().width;
    }

    #maxWidth(element) {
        return Math.max(MIN_WIDTH, element.closest('.workspace').clientWidth - MIN_EDITOR_WIDTH);
    }

    #resize(width, element) {
        this.width = Math.round(Math.min(Math.max(width, MIN_WIDTH), this.#maxWidth(element)));
    }

    // Tells screen readers where the edge is.
    #describe(element) {
        element.setAttribute('aria-valuemin', MIN_WIDTH);
        element.setAttribute('aria-valuemax', this.#maxWidth(element));
        element.setAttribute('aria-valuenow', Math.round(this.#shownWidth(element)));
    }

    #save() {
        app.api.call('saveSidebarWidth', this.width);
    }
}
