cmake_minimum_required(VERSION 3.20)
project(greeter CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_executable(greeter_test test/greeter_test.cpp)
target_include_directories(greeter_test PRIVATE include)
