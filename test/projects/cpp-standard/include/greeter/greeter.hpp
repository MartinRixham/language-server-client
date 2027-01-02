#pragma once

#include <greeter/named.hpp>

namespace greeter {

const char* greet(const Named auto& person) {
  return person.name;
}

}
