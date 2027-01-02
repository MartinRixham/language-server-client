#include <greeter/greeter.hpp>

struct Person {
  const char* name;
};

int main() {
  return greeter::greet(Person{.name = "Ada"}) == nullptr;
}
