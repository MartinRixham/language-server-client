<?php declare(strict_types=1);

namespace Greeter;

use PHPUnit\Framework\TestCase;

class GreeterTest extends TestCase
{
    public function testGreetsByName(): void
    {
        $greeter = new Greeter();
        $this->assertSame('Hello, Ada', $greeter->greet('Ada'));
    }
}
