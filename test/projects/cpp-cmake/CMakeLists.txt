cmake_minimum_required(VERSION 3.15)
project(greeter CXX)

add_library(greeter src/greeter.cc)
target_include_directories(greeter PUBLIC include)

enable_testing()
add_subdirectory(test)
