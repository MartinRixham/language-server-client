#!/usr/bin/env bats

load '../src/greeter'

@test "greets by name" {
  [ "$(greet Ada)" = 'Hello, Ada' ]
}
