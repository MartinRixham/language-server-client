#include "db/greeting.h"

#include <stdio.h>

namespace greeter {

int greet(const char* name) {
    return printf("Hello, %s\n", name);
}

}
