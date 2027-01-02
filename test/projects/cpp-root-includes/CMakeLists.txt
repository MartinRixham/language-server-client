cmake_minimum_required(VERSION 3.15)
project(greeter CXX)

include_directories("${PROJECT_SOURCE_DIR}/include" "${PROJECT_SOURCE_DIR}")

add_library(greeter db/greeting.cc)

enable_testing()
add_executable(greeting_test db/greeting_test.cc)
target_link_libraries(greeting_test greeter)
add_test(NAME greeting_test COMMAND greeting_test)
