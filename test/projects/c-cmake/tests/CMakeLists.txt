add_executable(greeter_tests greeter_tests.c)
target_link_libraries(greeter_tests greeter)
add_test(NAME greeter_tests COMMAND greeter_tests)
