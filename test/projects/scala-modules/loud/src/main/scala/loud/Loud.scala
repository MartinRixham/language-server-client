package loud

import greeter.Greeter

object Loud {
  def shout(name: String): String = Greeter.greet(name).toUpperCase
}
