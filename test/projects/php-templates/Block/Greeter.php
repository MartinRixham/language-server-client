<?php declare(strict_types=1);

namespace Example\Greeter\Block;

class Greeter
{
    public function greet(string $name): string
    {
        return "Hello, $name";
    }
}
