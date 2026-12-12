package main

import (
	"errors"
	"fmt"
	"strconv"
	"time"
)

const (
	commandRun       = "run"
	commandInterrupt = "interrupt"
)

// The children the supervisor runs; each has its own readiness rule
// (readiness.go).
const (
	childGeth   = "geth"
	childNimbus = "nimbus"
)

var errUsage = errors.New(
	"usage: node-supervisor run --grace-ms <ms> --ready-wait-ms <ms> --child geth|nimbus -- <binary> [args...]\n" +
		"       node-supervisor interrupt [--child geth|nimbus] <pid>")

// command is one parsed invocation: run a node client under supervision, or
// interrupt a geth that runs without a supervisor.
type command struct {
	name  string
	pid   uint32
	grace time.Duration
	// How long a stop waits for the child to become ready (see readiness.go).
	readyWait time.Duration
	// geth or nimbus: selects the readiness rule and the console event.
	child string
	// The child executable followed by its arguments.
	argv []string
}

func parseArgs(args []string) (command, error) {
	if len(args) == 0 {
		return command{}, errUsage
	}
	switch args[0] {
	case commandInterrupt:
		return parseInterrupt(args)
	case commandRun:
		return parseRun(args)
	}
	return command{}, errUsage
}

// parseInterrupt reads `interrupt [--child geth|nimbus] <pid>`; geth when
// --child is left out, as the app sent it before phase 10.
func parseInterrupt(args []string) (command, error) {
	child := childGeth
	if len(args) == 4 && args[1] == "--child" {
		child = args[2]
		args = []string{args[0], args[3]}
	}
	if len(args) != 2 {
		return command{}, errUsage
	}
	if child != childGeth && child != childNimbus {
		return command{}, fmt.Errorf("unknown child %q", child)
	}
	pid, err := strconv.ParseUint(args[1], 10, 32)
	if err != nil || pid == 0 {
		return command{}, fmt.Errorf("invalid pid %q", args[1])
	}
	return command{name: commandInterrupt, pid: uint32(pid), child: child}, nil
}

func parseRun(args []string) (command, error) {
	if len(args) < 9 || args[1] != "--grace-ms" ||
		args[3] != "--ready-wait-ms" || args[5] != "--child" || args[7] != "--" {
		return command{}, errUsage
	}
	grace, err := parseMs(args[2])
	if err != nil {
		return command{}, fmt.Errorf("invalid grace period %q", args[2])
	}
	readyWait, err := parseMs(args[4])
	if err != nil {
		return command{}, fmt.Errorf("invalid ready wait %q", args[4])
	}
	child := args[6]
	if child != childGeth && child != childNimbus {
		return command{}, fmt.Errorf("unknown child %q", child)
	}
	return command{
		name:      commandRun,
		grace:     grace,
		readyWait: readyWait,
		child:     child,
		argv:      args[8:],
	}, nil
}

func parseMs(text string) (time.Duration, error) {
	ms, err := strconv.ParseUint(text, 10, 32)
	return time.Duration(ms) * time.Millisecond, err
}
