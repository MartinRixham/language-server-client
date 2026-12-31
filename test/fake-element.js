export class FakeElement {

    textContent = '';

    focused = false;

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

    querySelector(selector) {
        return this.#children.get(selector) ?? null;
    }

    focus() {
        this.focused = true;
    }
}
