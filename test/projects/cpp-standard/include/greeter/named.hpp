#pragma once

namespace greeter {

template <typename T>
concept Named = requires(T value) { value.name; };

}
