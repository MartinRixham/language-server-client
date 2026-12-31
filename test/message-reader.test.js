import { encodeMessage, MessageReader } from '../src/launcher/message-reader.js';

describe('reading messages', () => {
    const messages = [{ id: 1, result: 'ü\r\n\r\n' }, { method: 'x' }];
    const bytes = new Uint8Array(messages.flatMap((message) => [...encodeMessage(message)]));

    it('finds them however they are cut up', () => {
        for (const size of [1, 7, 30, bytes.length]) {
            const reader = new MessageReader();
            const found = [];

            for (let at = 0; at < bytes.length; at += size) {
                found.push(...reader.read(bytes.slice(at, at + size)));
            }

            expect(found).toEqual(messages);
        }
    });

    it('takes other headers, in any case', () => {
        const text = 'Content-Type: x\r\ncontent-length: 2\r\n\r\n{}';
        expect(new MessageReader().read(new TextEncoder().encode(text))).toEqual([{}]);
    });

    it('fails if there is no length', () => {
        expect(() => new MessageReader().read(new TextEncoder().encode('Hello\r\n\r\n'))).toThrow();
    });
});
