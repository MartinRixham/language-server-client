import './fake-frontend.js';
import { FakeElement } from './fake-element.js';
import { SidebarEdge } from '../src/frontend/sidebar-edge.js';

describe('the edge of the side bar', () => {
    let originalApp;
    let savedWidth;
    let saves;
    let edge;
    let handle;
    let workspace;

    const fire = (name, event = {}) => {
        edge.handle().events[name]({ button: 0, preventDefault() { }, ...event }, handle);
        edge.handle().update(handle);
    };

    const drag = (from, to) => {
        fire('pointerdown', { clientX: from });
        fire('pointermove', { clientX: to });
        fire('lostpointercapture');
    };

    beforeEach(() => {
        originalApp = globalThis.app;
        savedWidth = null;
        saves = [];
        globalThis.app = {
            api: {
                call: async (name, width) => {
                    if (name === 'sidebarWidth') return savedWidth;

                    saves.push(width);
                },
            },
        };

        edge = new SidebarEdge();
        workspace = new FakeElement();
        workspace.clientWidth = 1000;
        workspace.querySelector = () => ({ getBoundingClientRect: () => ({ width: edge.width ?? 250 }) });
        handle = new FakeElement();
        handle.closest = () => workspace;
        handle.setPointerCapture = () => { };
    });

    afterEach(() => { globalThis.app = originalApp; });

    it('follows the pointer from where it was taken hold of, and is saved once', () => {
        fire('pointerdown', { clientX: 253 });
        fire('pointermove', { clientX: 300 });
        fire('pointermove', { clientX: 353 });
        expect(workspace.properties['--sidebar-width']).toBe('350px');
        expect(saves).toEqual([]);

        fire('lostpointercapture');
        fire('pointermove', { clientX: 500 });
        expect(edge.width).toBe(350);
        expect(saves).toEqual([350]);
    });

    it('leaves room for the side bar and the editor', () => {
        drag(250, 10);
        expect(edge.width).toBe(160);
        drag(160, 990);
        expect(edge.width).toBe(800);
    });

    it('is not saved by a click', () => {
        fire('pointerdown', { clientX: 250 });
        fire('lostpointercapture');
        expect(saves).toEqual([]);
    });

    it('moves with the arrow keys', () => {
        fire('keydown', { key: 'ArrowRight' });
        expect(edge.width).toBe(260);
        fire('keydown', { key: 'ArrowLeft' });
        fire('keydown', { key: 'ArrowLeft' });
        expect(edge.width).toBe(240);
        expect(saves).toEqual([260, 250, 240]);
        expect(handle.attributes['aria-valuenow']).toBe('240');
    });

    it('goes back to where it was last time', async () => {
        savedWidth = 400;
        await edge.restore();
        edge.handle().update(handle);
        expect(workspace.properties['--sidebar-width']).toBe('400px');
    });
});
