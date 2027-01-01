import { Tip } from '../src/frontend/tip.js';

describe('the tip for what is under the pointer', () => {
    const area = { left: 60, right: 90, top: 100, bottom: 120 };
    let element;
    let tip;
    let asked;
    let answer;
    let symbol;
    let problem;

    // Lets what was asked for arrive.
    const settle = async () => {
        for (let i = 0; i < 5; i++) {
            await null;
        }
    };

    const rest = async (x, y, buttons = 0) => {
        tip.pointAt({ clientX: x, clientY: y, buttons }, element);
        jasmine.clock().tick(1000);
        await settle();
    };

    beforeEach(() => {
        jasmine.clock().install();
        asked = 0;
        answer = async () => 'int';
        symbol = { area };
        problem = null;
        element = {
            hidden: true, style: {}, offsetWidth: 50, offsetHeight: 30,
            parentElement: { getBoundingClientRect: () => ({ left: 10, top: 20, width: 90, height: 200 }) },
        };
        tip = new Tip(() => ({
            problems: problem ? [{ message: 'a < b', severity: 'warning' }] : [], symbol, areas: [problem?.area, symbol?.area].filter(Boolean),
        }), () => {
            asked++;

            return answer();
        }, (type) => `<b>${type}</b>`);
    });

    afterEach(() => jasmine.clock().uninstall());

    it('is above the symbol, within what it is in, once the pointer rests', async () => {
        tip.pointAt({ clientX: 70, clientY: 110, buttons: 0 }, element);
        await settle();
        expect(asked).toBe(0);
        await rest(70, 110);
        expect([element.hidden, element.innerHTML]).toEqual([false, '<pre class="declaration"><b>int</b></pre>']);
        expect(element.style).toEqual({ maxHeight: '30px', left: '40px', top: '46px' });
    });

    it('is below if there is no room above', async () => {
        symbol = { area: { ...area, top: 30, bottom: 50 } };
        await rest(70, 40);
        expect(element.style.top).toBe('34px');
    });

    it('stays while the pointer is on the symbol, and then goes', async () => {
        await rest(70, 110);
        await rest(80, 110);
        expect([asked, element.hidden]).toEqual([1, false]);
        symbol = null;
        await rest(95, 110);
        expect([asked, element.hidden]).toEqual([1, true]);
    });

    it('is not shown if the pointer has gone before the type comes, or there is none', async () => {
        let resolve;
        answer = () => new Promise((found) => { resolve = found; });
        await rest(70, 110);
        tip.hide();
        resolve('int');
        await settle();
        expect(element.hidden).toBe(true);

        answer = async () => null;
        await rest(70, 110);
        expect([asked, element.hidden]).toEqual([2, true]);
    });

    it('has what is wrong at once, and then the type above it', async () => {
        let resolve;
        answer = () => new Promise((found) => { resolve = found; });
        problem = { area };
        await rest(70, 110);
        const message = '<div class="problem" data-severity="warning">a &lt; b</div>';
        expect([element.hidden, element.innerHTML]).toEqual([false, message]);
        resolve('int');
        await settle();
        expect(element.innerHTML).toBe(`<pre class="declaration"><b>int</b></pre>${message}`);
    });

    it('stays for what is wrong, and looks for a symbol further along in it', async () => {
        problem = { area };
        symbol = null;
        await rest(65, 110);
        expect([asked, element.hidden]).toEqual([0, false]);
        symbol = { area: { ...area, left: 75 } };
        tip.pointAt({ clientX: 80, clientY: 110, buttons: 0 }, element);
        expect(element.hidden).toBe(false);
        await rest(80, 110);
        expect(asked).toBe(1);
        // It is no longer on the symbol.
        tip.pointAt({ clientX: 65, clientY: 110, buttons: 0 }, element);
        expect(element.hidden).toBe(true);
    });

    it('is no higher than there is room for', async () => {
        element.offsetHeight = 500;
        await rest(70, 110);
        expect([element.style.top, element.style.maxHeight]).toEqual(['104px', '96px']);
    });

    it('is not shown while selecting', async () => {
        await rest(70, 110, 1);
        expect(asked).toBe(0);
    });
});
