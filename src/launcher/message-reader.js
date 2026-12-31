const HEADER_END = [13, 10, 13, 10];

function indexOfHeaderEnd(bytes) {
    for (let at = bytes.indexOf(13); at >= 0; at = bytes.indexOf(13, at + 1)) {
        if (HEADER_END.every((byte, i) => bytes[at + i] === byte)) return at;
    }

    return -1;
}

function join(parts) {
    const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
    let at = 0;

    for (const part of parts) {
        joined.set(part, at);
        at += part.length;
    }

    return joined;
}

// A message as the Language Server Protocol frames it.
export function encodeMessage(message) {
    const body = new TextEncoder().encode(JSON.stringify(message));

    return join([new TextEncoder().encode(`Content-Length: ${body.length}\r\n\r\n`), body]);
}

// Finds the messages in what a language server writes, however it is cut up.
export class MessageReader {

    #parts = [];

    #length = 0;

    // How many bytes there must be before looking at them again, so that a long
    // message is joined only once.
    #needed = 0;

    // The messages that these bytes complete.
    read(bytes) {
        this.#parts.push(bytes);
        this.#length += bytes.length;
        if (this.#length < this.#needed) return [];

        const messages = [];
        let rest = join(this.#parts);
        this.#needed = 0;

        for (;;) {
            const headerEnd = indexOfHeaderEnd(rest);
            if (headerEnd < 0) break;

            const header = new TextDecoder().decode(rest.subarray(0, headerEnd));
            const length = header.match(/^content-length: *(\d+) *$/im);

            if (!length) {
                throw new Error('The language server sent a message without a length');
            }

            const start = headerEnd + HEADER_END.length;
            const end = start + Number(length[1]);

            if (rest.length < end) {
                this.#needed = end;
                break;
            }

            messages.push(JSON.parse(new TextDecoder().decode(rest.subarray(start, end))));
            rest = rest.subarray(end);
        }

        this.#parts = [rest];
        this.#length = rest.length;

        return messages;
    }
}
