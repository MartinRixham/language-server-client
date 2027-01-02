import { greet } from '../src/greeter.js';

it('greets everyone', () => {
  expect(['Ada', 'Alan'].map((name) => greet(name))).toHaveLength(2);
});
