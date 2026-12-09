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
		"       node-supervisor interrupt <pid>")

// command is one parsed invocation: run a node client under supervision, or
// interrupt a geth that runs without a supervisor.
type command struct {
	name  string
	pid   uint32
	grace time.Duration
	// How long a stop waits for the child to become ready (see readiness.go).
	readyWait time.Duration
	// geth or nimbus: selects the readiness rule.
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
		if len(args) != 2 {
			return command{}, errUsage
		}
		pid, err := strconv.ParseUint(args[1], 10, 32)
		if err != nil || pid == 0 {
			return command{}, fmt.Errorf("invalid pid %q", args[1])
		}
		return command{name: commandInterrupt, pid: uint32(pid)}, nil
	case commandRun:
		return parseRun(args)
	}
	return command{}, errUsage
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
