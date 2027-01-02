from greeter_core import greet
from greeter_loud import shout


def test_shouts_a_greeting():
    assert shout("Ada") == greet("Ada").upper()
