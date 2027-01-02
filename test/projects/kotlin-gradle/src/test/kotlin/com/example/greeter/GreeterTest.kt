package com.example.greeter

import kotlin.test.Test
import kotlin.test.assertEquals

class GreeterTest {
    @Test
    fun namesAreGreeted() {
        assertEquals("Hello, Ada", Greeter().greet("Ada"))
    }
}
