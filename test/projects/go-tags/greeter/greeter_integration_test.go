//go:build integration

package greeter

import "testing"

func TestNames(t *testing.T) {
	if got := greet("Ada"); got != "Hello, Ada" {
		t.Errorf("got %q", got)
	}
}
