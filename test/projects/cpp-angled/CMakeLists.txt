cmake_minimum_required(VERSION 3.20)
project(greeter CXX)

add_library(greeter greeter/text/Greeter.cpp)
target_include_directories(greeter PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})

add_executable(greeter_test greeter/text/test/GreeterTest.cpp)
target_link_libraries(greeter_test greeter)
