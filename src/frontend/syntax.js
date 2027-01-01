// Finds what a query captures in a text, with Tree-sitter, which is in WebAssembly with
// the grammar: see parser/binding.c.

const ERRORS = [null, 'syntax', 'node', 'field', 'capture', 'structure', 'language'];

// Of the steps of a predicate.
const CAPTURE = 1;
const STRING = 2;

// How many numbers to make room for at first, for what is captured.
const ROOM = 4096;

const NUMBER = 4;

// Whether a match is to be kept, by the name of the predicate that says so. Each takes
// the texts of a capture, of which there can be many or none, and the values to compare
// them with, and is true of a match if it is of all of them.
const TESTS = {
    'eq?': (text, [value]) => text === value,
    'match?': (text, [pattern]) => pattern.test(text),
    'any-of?': (text, values) => values.includes(text),
};

// The function of a match's captures that a predicate is, or null if it is not one that
// says whether to keep the match. Its steps are { capture } or { value }.
function testOf([{ value: operator }, subject, ...rest]) {
    const isNegative = operator.startsWith('not-');
    const name = isNegative ? operator.slice('not-'.length) : operator;
    if (!Object.hasOwn(TESTS, name)) return null;

    const test = TESTS[name];
    const isOther = rest[0]?.capture !== undefined;

    if (subject?.capture === undefined || (isOther && name !== 'eq?')) {
        throw new Error(`#${operator} has the wrong arguments`);
    }

    const values = rest.map(({ value }) => (name === 'match?' ? new RegExp(value) : value));
    const textsOf = (id, captures) => captures.filter((capture) => capture.id === id).map(({ text }) => text());

    return (captures) => {
        const texts = textsOf(subject.capture, captures);

        if (isOther) {
            const others = textsOf(rest[0].capture, captures);
            return texts.every((text) => others.some((other) => (text === other) !== isNegative));
        }

        // As Tree-sitter's own has it, for a capture that is not in the match.
        if (!texts.length && name !== 'eq?') return isNegative;

        return texts.every((text) => test(text, values) !== isNegative);
    };
}

export class Syntax {

    #wasm;

    #text = '';

    #names;

    // By pattern, what testOf gives.
    #tests;

    #room = ROOM;

    #output;

    // Takes an instance of a grammar's module, which is to be used for nothing else, and
    // the text of a query. `skips` says if a pattern is to be left out, from the names
    // of the properties that it is only for captures without.
    constructor({ exports }, query, skips = () => false) {
        this.#wasm = exports;
        this.#setQuery(query);
        this.#output = this.#allocate(this.#room * NUMBER);

        const strings = this.#all(exports.string_count(), exports.string_value);
        this.#names = this.#all(exports.capture_count(), exports.capture_name);
        this.#tests = Array.from({ length: exports.pattern_count() }, (_, pattern) => {
            const predicates = this.#predicatesOf(pattern, strings);
            const without = predicates.filter(([{ value }]) => value === 'is-not?').map(([, { value }]) => value);

            if (without.length && skips(without)) {
                exports.disable_pattern(pattern);
            }

            return predicates.map(testOf).filter((test) => test);
        });
    }

    // Parses a text. If it is the last one but for an `edit`, that is quick, if little
    // is not the same.
    parse(text, edit = null) {
        const wasm = this.#wasm;

        if (edit) {
            const { start, oldEnd, newEnd } = edit;
            wasm.edit(...[start, oldEnd, newEnd].flatMap(({ index, row, column }) => [index, row, column]));
        }
        else {
            wasm.forget();
        }

        const address = this.#allocate(text.length * 2);

        try {
            const units = new Uint16Array(wasm.memory.buffer, address, text.length);

            for (let i = 0; i < text.length; i++) {
                units[i] = text.charCodeAt(i);
            }

            if (!wasm.parse(address, text.length)) {
                throw new Error('The text could not be parsed');
            }
        }
        finally {
            wasm.release(address);
        }

        this.#text = text;
    }

    // What the query captures between two places in the text, in order, as
    // [{ name, start, end }].
    captures(from, to) {
        const wasm = this.#wasm;
        const found = [];
        wasm.start_captures(from, to);

        for (;;) {
            const count = wasm.next_captures(this.#output, this.#room);

            if (count) {
                this.#read(this.#numbers(this.#output, count), found);
                continue;
            }

            const [needed] = this.#numbers(wasm.results(), 1);
            if (!needed) return found;

            wasm.release(this.#output);
            this.#room = needed;
            this.#output = this.#allocate(needed * NUMBER);
        }
    }

    // Adds what next_captures wrote, but for what a predicate is against.
    #read(numbers, found) {
        for (let at = 0; at < numbers.length;) {
            const [pattern, index, count] = numbers.subarray(at, at + 3);
            const first = at + 3;
            at = first + count * 3;
            const captureAt = (each) => {
                const [id, start, end] = numbers.subarray(first + each * 3, first + each * 3 + 3);
                return { id, start, end, text: () => this.#text.slice(start, end) };
            };
            const tests = this.#tests[pattern];

            if (tests.length) {
                const captures = Array.from({ length: count }, (_, each) => captureAt(each));
                if (!tests.every((test) => test(captures))) continue;
            }

            const { id, start, end } = captureAt(index);
            found.push({ name: this.#names[id], start, end });
        }
    }

    #setQuery(query) {
        const source = new TextEncoder().encode(query);
        const address = this.#allocate(source.length);
        new Uint8Array(this.#wasm.memory.buffer).set(source, address);
        const isRight = this.#wasm.set_query(address, source.length);
        this.#wasm.release(address);

        if (!isRight) {
            const [offset, error] = this.#numbers(this.#wasm.results(), 2);
            const line = new TextDecoder().decode(source.slice(offset)).split('\n')[0];
            throw new Error(`The query has a wrong ${ERRORS[error]} at: ${line}`);
        }
    }

    // The predicates of a pattern, as testOf takes them.
    #predicatesOf(pattern, strings) {
        const address = this.#wasm.predicates(pattern);
        const [count] = this.#numbers(this.#wasm.results(), 1);
        const numbers = this.#numbers(address, count * 2);
        const predicates = [];
        let steps = [];

        for (let at = 0; at < numbers.length; at += 2) {
            const [type, id] = numbers.subarray(at, at + 2);

            if (type === CAPTURE) {
                steps.push({ capture: id });
            }
            else if (type === STRING) {
                steps.push({ value: strings[id] });
            }
            else {
                predicates.push(steps);
                steps = [];
            }
        }

        return predicates;
    }

    // The text of each of `count` names.
    #all(count, addressOf) {
        return Array.from({ length: count }, (_, id) => {
            const address = addressOf(id);
            const [length] = this.#numbers(this.#wasm.results(), 1);

            return new TextDecoder().decode(new Uint8Array(this.#wasm.memory.buffer).slice(address, address + length));
        });
    }

    // These are a copy, as what is there moves if there has to be more memory.
    #numbers(address, count) {
        return new Uint32Array(this.#wasm.memory.buffer, address, count).slice();
    }

    #allocate(size) {
        const address = this.#wasm.allocate(size);

        if (!address) {
            throw new Error('There is not enough memory');
        }

        return address;
    }
}
