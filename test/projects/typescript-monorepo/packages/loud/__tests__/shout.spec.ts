import { greet } from '@greeters/core';
import { shout } from '../src';

test('shouts a greeting', () => {
  expect(shout(greet('Ada'))).toBe('HELLO, ADA!');
});
