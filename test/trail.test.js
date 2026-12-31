import { Trail } from '../src/frontend/trail.js';

describe('the trail of files viewed', () => {
    let trail;

    beforeEach(() => {
        trail = new Trail();
    });

    it('goes nowhere at first, or from the only file', () => {
        expect([trail.canGoBack, trail.canGoForward]).toEqual([false, false]);
        trail.visit('a');
        expect([trail.canGoBack, trail.canGoForward]).toEqual([false, false]);
        expect([trail.back(), trail.forward()]).toEqual([null, null]);
    });

    it('goes back and forward in the order of the visits', () => {
        ['a', 'b', 'a', 'c'].forEach((file) => trail.visit(file));
        expect([trail.back(), trail.back(), trail.back(), trail.back()]).toEqual(['a', 'b', 'a', null]);
        expect([trail.forward(), trail.forward(), trail.forward(), trail.forward()]).toEqual(['b', 'a', 'c', null]);
    });

    it('forgets the files gone back from once another is visited', () => {
        ['a', 'b', 'c'].forEach((file) => trail.visit(file));
        trail.back();
        trail.back();
        trail.visit('d');
        expect(trail.canGoForward).toBe(false);
        expect(trail.back()).toBe('a');
    });

    it('takes no notice of a visit to the file being viewed', () => {
        ['a', 'b'].forEach((file) => trail.visit(file));
        trail.back();
        trail.visit('a');
        expect(trail.canGoBack).toBe(false);
        expect(trail.forward()).toBe('b');
    });

    it('can be cleared', () => {
        ['a', 'b', 'c'].forEach((file) => trail.visit(file));
        trail.back();
        trail.clear();
        expect([trail.canGoBack, trail.canGoForward]).toEqual([false, false]);
    });
});
