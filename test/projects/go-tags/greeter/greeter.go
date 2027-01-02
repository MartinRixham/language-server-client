// Package greeter greets people.
package greeter

// Greet greets someone by name.
func Greet(name string) string {
	return greet(name)
}

func greet(name string) string {
	return "Hello, " + name
}
