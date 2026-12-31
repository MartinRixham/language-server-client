export class FakeElement {

    textContent = '';

    value = '';

    dataset = {};

    focused = false;

    isConnected = true;

    scrolledTo = 0;

    attributes = {};

    properties = {};

    style = {
        setProperty: (name, value) => { this.properties[name] = value; },
    };

    classes = new Set();

    classList = {
        toggle: (name, force) => {
            if (force) {
                this.classes.add(name);
            }
            else {
                this.classes.delete(name);
            }
        },
    };

    #html = '';

    #children = new Map();

    get innerHTML() {
        return this.#html;
    }

    set innerHTML(html) {
        this.#html = html;
        this.#children = new Map(
            [...html.matchAll(/class="([^"]+)"/g)].map(([, name]) => [`.${name}`, new FakeElement()]));
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
    }

    // Set by a test that needs any.
    querySelectorAll() {
        return [];
    }

    querySelector(selector) {
        return this.#children.get(selector) ?? null;
    }

    scrollTop = 0;

    clientHeight = 200;

    scrollHeight = 200;

    selectionStart = 0;

    selectionEnd = 0;

    setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
    }

    setRangeText(text, start, end) {
        this.value = this.value.slice(0, start) + text + this.value.slice(end);
    }

    scrollIntoView() {
        this.scrolledTo++;
    }

    select() {
        this.setSelectionRange(0, this.value.length);
    }

    blur() {
        this.focused = false;
    }

    focus() {
        this.focused = true;
    }
}
