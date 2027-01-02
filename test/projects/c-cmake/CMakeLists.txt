cmake_minimum_required(VERSION 3.15)
project(greeter C)

add_library(greeter greeter.c)
target_include_directories(greeter PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})

enable_testing()
add_subdirectory(tests)
