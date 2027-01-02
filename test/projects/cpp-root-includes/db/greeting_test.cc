#include "db/greeting.h"

int main() {
    return greeter::greet("Ada") == 11 ? 0 : 1;
}
