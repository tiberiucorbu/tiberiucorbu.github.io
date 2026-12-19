//go:build !(js && wasm)

package main

// Only so `go test` can build the package natively; the real entry point is main.go (js/wasm).
func main() {}
