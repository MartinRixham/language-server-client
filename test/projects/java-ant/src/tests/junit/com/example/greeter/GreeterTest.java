package com.example.greeter;

public class GreeterTest {
    public static void main(String[] args) {
        if (!new Greeter().greet("Ada").equals("Hello, Ada")) throw new AssertionError();
    }
}
