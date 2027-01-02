<?php

namespace Drupal\greeter\Controller;

class GreeterController {

  public function page(): array {
    return ['#markup' => greet('Ada')];
  }

}
