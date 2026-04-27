---
name: systematic-debugging
description: Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes
user-invocable: true
allowed-tools: "Read, Edit, Bash"
hooks:
  PreToolUse:
    - matcher: "Read|Edit|Bash"
metadata:
  version: "1.0.0"
---

# Systematic Debugging

Follow a structured debugging process before changing code.
