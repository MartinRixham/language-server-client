add_executable(greeter-test greeter-test.cc)
target_link_libraries(greeter-test greeter)
add_test(NAME greeter-test COMMAND greeter-test)
