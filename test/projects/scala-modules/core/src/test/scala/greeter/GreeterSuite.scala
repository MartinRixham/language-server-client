package greeter

class GreeterSuite extends munit.FunSuite {
  test("names are greeted") {
    assertEquals(Greeter.greet("Ada"), "Hello, Ada")
  }
}
