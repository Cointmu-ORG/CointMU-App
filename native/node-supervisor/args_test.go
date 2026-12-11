package main

import (
	"slices"
	"testing"
	"time"
)

func TestParseRun(t *testing.T) {
	got, err := parseArgs([]string{
		"run", "--grace-ms", "15000", "--ready-wait-ms", "300000", "--child", "geth",
		"--", `C:\a b\geth.exe`, "--datadir", `C:\d`,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.name != commandRun || got.grace != 15*time.Second ||
		got.readyWait != 5*time.Minute || got.child != childGeth ||
		!slices.Equal(got.argv, []string{`C:\a b\geth.exe`, "--datadir", `C:\d`}) {
		t.Errorf("got %+v", got)
	}
}

func TestParseRunNimbus(t *testing.T) {
	got, err := parseArgs([]string{
		"run", "--grace-ms", "15000", "--ready-wait-ms", "0", "--child", "nimbus",
		"--", `C:\n\nimbus_beacon_node.exe`, `--data-dir=C:\d`,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.child != childNimbus ||
		!slices.Equal(got.argv, []string{`C:\n\nimbus_beacon_node.exe`, `--data-dir=C:\d`}) {
		t.Errorf("got %+v", got)
	}
}

func TestParseInterrupt(t *testing.T) {
	got, err := parseArgs([]string{"interrupt", "4242"})
	if err != nil {
		t.Fatal(err)
	}
	if got.name != commandInterrupt || got.pid != 4242 {
		t.Errorf("got %+v", got)
	}
}

func TestInterruptParsesChildNimbus(t *testing.T) {
	got, err := parseArgs([]string{"interrupt", "--child", "nimbus", "4242"})
	if err != nil {
		t.Fatal(err)
	}
	if got.name != commandInterrupt || got.pid != 4242 || got.child != childNimbus {
		t.Errorf("got %+v", got)
	}
}

func TestInterruptDefaultsToGeth(t *testing.T) {
	got, err := parseArgs([]string{"interrupt", "4242"})
	if err != nil {
		t.Fatal(err)
	}
	if got.child != childGeth {
		t.Errorf("got child %q, want %q", got.child, childGeth)
	}
}

func TestParseRejects(t *testing.T) {
	cases := [][]string{
		nil,
		{"start"},
		{"interrupt"},
		{"interrupt", "0"},
		{"interrupt", "-1"},
		{"interrupt", "12", "13"},
		{"interrupt", "--child", "lighthouse", "12"},
		{"interrupt", "--child", "nimbus"},
		{"interrupt", "--kid", "nimbus", "12"},
		{"run", "--grace-ms", "15000", "--ready-wait-ms", "1", "--child", "geth", "--"},
		{"run", "--grace-ms", "15000", "--ready-wait-ms", "1", "--child", "geth", "geth.exe"},
		{"run", "--grace-ms", "soon", "--ready-wait-ms", "1", "--child", "geth", "--", "geth.exe"},
		{"run", "--grace-ms", "15000", "--ready-wait-ms", "soon", "--child", "geth", "--", "geth.exe"},
		{"run", "--grace-ms", "15000", "--ready-wait-ms", "1", "--child", "lighthouse", "--", "x.exe"},
		{"run", "--grace-ms", "15000", "--ready-wait-ms", "1", "--", "geth.exe"},
		{"run", "--grace-ms", "15000", "--ready-wait-ms", "1", "--", "geth.exe", "--a", "--b"},
		{"run", "--grace-ms", "15000", "--", "geth.exe"},
		{"run", "--", "geth.exe"},
	}
	for _, args := range cases {
		if _, err := parseArgs(args); err == nil {
			t.Errorf("%q: accepted", args)
		}
	}
}
