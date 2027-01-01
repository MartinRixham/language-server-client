import { Trail } from '../src/frontend/trail.js';

describe('the trail of files viewed', () => {
    let trail;

    const back = () => trail.back()?.file ?? null;
    const forward = () => trail.forward()?.file ?? null;

    beforeEach(() => {
        trail = new Trail();
    });

    it('goes nowhere at first, or from the only file', () => {
        expect([trail.canGoBack, trail.canGoForward]).toEqual([false, false]);
        trail.visit('a');
        expect([trail.canGoBack, trail.canGoForward]).toEqual([false, false]);
        expect([back(), forward()]).toEqual([null, null]);
    });

    it('goes back and forward in the order of the visits', () => {
        ['a', 'b', 'a', 'c'].forEach((file) => trail.visit(file));
        expect([back(), back(), back(), back()]).toEqual(['a', 'b', 'a', null]);
        expect([forward(), forward(), forward(), forward()]).toEqual(['b', 'a', 'c', null]);
    });

    it('forgets the files gone back from once another is visited', () => {
        ['a', 'b', 'c'].forEach((file) => trail.visit(file));
        trail.back();
        trail.back();
        trail.visit('d');
        expect(trail.canGoForward).toBe(false);
        expect(back()).toBe('a');
    });

    it('takes no notice of a visit to the file being viewed', () => {
        ['a', 'b'].forEach((file) => trail.visit(file));
        trail.back();
        trail.visit('a');
        expect(trail.canGoBack).toBe(false);
        expect(forward()).toBe('b');
    });

    it('has a step for each jump in a file', () => {
        trail.visit('a');
        trail.leave({ selection: [3, 5], scroll: [0, 20] });
        trail.visit('a', true);
        trail.leave({ selection: [90, 91], scroll: [0, 400] });
        expect(trail.back()).toEqual({ file: 'a', place: { selection: [3, 5], scroll: [0, 20] } });
        expect(trail.forward()).toEqual({ file: 'a', place: { selection: [90, 91], scroll: [0, 400] } });
    });

    it('keeps its places at the same code as the text changes', () => {
        const placeAfter = (from, to) => {
            trail.clear();
            trail.visit('a');
            trail.leave({ selection: [4, 7], scroll: [0, 20] });
            trail.visit('b');
            trail.edited('b', from, `${to} and more`);
            trail.edited('a', from, to);

            return trail.back().place;
        };

        expect(placeAfter('one two six', 'one two ten')).toEqual({ selection: [4, 7], scroll: [0, 20] });
        expect(placeAfter('one two six', 'a\none two six')).toEqual({ selection: [6, 9], scroll: null });
        expect(placeAfter('one two six', 'six')).toEqual({ selection: [0, 0], scroll: null });
    });

    it('can be cleared', () => {
        ['a', 'b', 'c'].forEach((file) => trail.visit(file));
        trail.back();
        trail.clear();
        expect([trail.canGoBack, trail.canGoForward]).toEqual([false, false]);
    });
});
