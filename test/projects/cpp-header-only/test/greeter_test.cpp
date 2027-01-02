#include "greeter/greeter.hpp"

int main() {
    return greeter::greet("Ada") == 11 ? 0 : 1;
}
