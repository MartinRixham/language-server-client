#!/bin/sh

. ../greeter.sh

[ "$(greet Ada)" = 'Hello, Ada' ] || exit 1
