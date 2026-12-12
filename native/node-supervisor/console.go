package main

import "slices"

// Windows console control events (GenerateConsoleCtrlEvent).
const (
	ctrlCEvent     = 0
	ctrlBreakEvent = 1
)

// ctrlEventFor picks the event that makes a child shut down cleanly. geth
// (Go) maps CTRL_BREAK to os.Interrupt. Nimbus installs its handler with
// signal(SIGINT), which on Windows receives CTRL_C only.
func ctrlEventFor(child string) uintptr {
	if child == childNimbus {
		return ctrlCEvent
	}
	return ctrlBreakEvent
}

// isOnlyConsoleClient reports whether the console holds geth and this helper
// and nothing else. A control event reaches every process on the console, so
// anything more (the app started from a terminal, a shell) must not get it.
func isOnlyConsoleClient(clients []uint32, gethPid, selfPid uint32) bool {
	return len(clients) == 2 &&
		slices.Contains(clients, gethPid) &&
		slices.Contains(clients, selfPid)
}
