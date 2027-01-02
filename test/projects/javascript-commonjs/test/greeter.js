'use strict';

const assert = require('node:assert');
const { test } = require('node:test');
const { greet } = require('../lib/greeter');

test('greets by name', () => {
  assert.strictEqual(greet('Ada'), 'Hello, Ada');
});
