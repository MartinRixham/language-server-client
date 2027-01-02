use greeter::greet;

#[test]
fn greets_from_outside() {
    assert_eq!(greet("Ada"), "Hello, Ada");
}
