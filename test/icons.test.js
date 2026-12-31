import './fake-frontend.js';
import { loadIcon } from '../src/frontend/icons.js';

describe('an icon', () => {
    let originalApp;
    let asked;
    let answer;

    beforeEach(() => {
        originalApp = globalThis.app;
        asked = [];
        answer = async (name) => `svg of ${name}`;
        globalThis.app = {
            api: {
                call: (_, name) => {
                    asked.push(name);

                    return answer(name);
                },
            },
        };
    });

    afterEach(() => {
        globalThis.app = originalApp;
    });

    it('is fetched once', async () => {
        expect(await Promise.all([loadIcon('one.svg'), loadIcon('one.svg'), loadIcon('two.svg')]))
            .toEqual(['svg of one.svg', 'svg of one.svg', 'svg of two.svg']);
        await loadIcon('one.svg');
        expect(asked).toEqual(['one.svg', 'two.svg']);
    });

    it('is fetched again if that failed', async () => {
        answer = async () => { throw new Error('No such file'); };
        await expectAsync(loadIcon('gone.svg')).toBeRejectedWithError('No such file');
        answer = async () => 'found';
        expect(await loadIcon('gone.svg')).toBe('found');
    });
});
