#![cfg(feature = "full")]

use greeter::greet;

#[test]
fn greets_by_name() {
    assert_eq!(greet("Ada"), "Hello, Ada");
}
