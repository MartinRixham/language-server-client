import test from 'ava';
import { greet } from '../source/index.js';

test('greets by name', (t) => {
  t.is(greet('Ada'), 'Hello, Ada');
});
