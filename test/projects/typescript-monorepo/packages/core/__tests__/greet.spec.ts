import { greet } from '../src';

test('greets by name', () => {
  expect(greet('Ada')).toBe('Hello, Ada');
});
