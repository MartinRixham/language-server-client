import { typeIn } from '../src/launcher/hover.js';

const block = (code, language = 'rust') => `\`\`\`${language}\n${code}\n\`\`\``;
const markdown = (value) => ({ kind: 'markdown', value });

describe('the type in what a server says of a symbol', () => {
    it('is the code, without what is written about it', () => {
        expect(typeIn(markdown(`${block('fn a()\n    -> u8')}\n\n---\n\nDocs.\n\n${block('a();')}`))).toBe('fn a()\n    -> u8');
        expect(typeIn(markdown(`Docs.\n\n${block('<?php\nfunction a(): int;', 'php')}`))).toBe('function a(): int;');
    });

    it('has where it is declared, if that is just before', () => {
        expect(typeIn(markdown(`${block('a::b')}\n\n${block('fn c()')}\n\n---\n\nDocs.`))).toBe('a::b\nfn c()');
    });

    it('can be in the older forms', () => {
        expect(typeIn([{ language: 'java', value: 'int a' }, 'Docs.'])).toBe('int a');
        expect(typeIn(block('int a'))).toBe('int a');
    });

    it('is null if there is none', () => {
        expect(typeIn(undefined)).toBe(null);
        expect(typeIn([])).toBe(null);
        expect(typeIn(markdown('Sets the color.'))).toBe(null);
        expect(typeIn({ kind: 'plaintext', value: 'Sets the color.' })).toBe(null);
        expect(typeIn(markdown(`Function: **a**\n\n${block('Docs', 'txt')}`))).toBe(null);
    });
});
