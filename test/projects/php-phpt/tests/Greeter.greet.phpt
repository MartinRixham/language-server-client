<?php declare(strict_types=1);

/**
 * Test: Example\Greeter
 */

use Example\Greeter;

require __DIR__ . '/../src/Greeter.php';

assert(Greeter::greet('Ada') === 'Hello, Ada');
