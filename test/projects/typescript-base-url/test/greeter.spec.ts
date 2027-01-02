import { expect, it } from 'vitest';
import { greet } from 'src/greeter';

it('greets by name', () => {
  expect(greet('Ada')).toBe('Hello, Ada');
});
