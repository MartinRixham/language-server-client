#include <stdio.h>

namespace greeter {

template <typename Name>
int greet(Name name) {
    return printf("Hello, %s\n", name);
}

}
