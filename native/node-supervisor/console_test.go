package main

import "testing"

func TestNimbusMapsToCtrlCEvent(t *testing.T) {
	// Nimbus installs its handler with signal(SIGINT): CTRL_C only.
	if got := ctrlEventFor(childNimbus); got != ctrlCEvent {
		t.Errorf("got %d, want CTRL_C_EVENT", got)
	}
}

func TestGethMapsToCtrlBreakEvent(t *testing.T) {
	if got := ctrlEventFor(childGeth); got != ctrlBreakEvent {
		t.Errorf("got %d, want CTRL_BREAK_EVENT", got)
	}
}

func TestIsOnlyConsoleClient(t *testing.T) {
	const geth, self = 100, 200
	cases := []struct {
		name    string
		clients []uint32
		want    bool
	}{
		{"geth and helper", []uint32{geth, self}, true},
		{"either order", []uint32{self, geth}, true},
		{"helper alone", []uint32{self}, false},
		{"another process too", []uint32{geth, self, 300}, false},
		{"another process instead of geth", []uint32{300, self}, false},
	}
	for _, c := range cases {
		if got := isOnlyConsoleClient(c.clients, geth, self); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}
