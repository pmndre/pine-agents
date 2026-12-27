---
name: daemon-hygiene
description: Audit host disk headroom, runaway background processes, log growth, and stale git worktrees on a Pine machine without performing unapproved cleanup.
---

# Daemon Hygiene

Inspect the host machine and Pine runtime footprint in read-only mode, surface actionable anomalies, and stay silent when healthy.

## Checklist

1. **Disk headroom**
   - Run `df -h` on the root and home filesystems.
   - Flag warning at >= 85% used and action-needed at >= 92% used (or < 10 GB free).

2. **Log and scratch growth**
   - Check `/tmp` and workspace log/temp directories for oversized files (> 500 MB) or rapidly growing logs.
   - Report exact path, size, and last modification time.

3. **Background processes**
   - Inspect long-running or high-CPU user processes (`ps -eo pid,pcpu,pmem,etime,comm`).
   - Flag orphan build tools, headless browsers, or stuck daemons consuming sustained CPU or memory.

4. **Stale worktrees and caches**
   - When inspecting repositories configured by the owner, list git worktrees (`git worktree list --porcelain`) and flag prunable or abandoned entries.
   - Never delete worktrees, files, or processes without explicit owner confirmation.

## Output format

- When every check is within thresholds on a scheduled run, reply with `NO_REPLY`.
- Otherwise return a compact severity table (`status`, `area`, `finding`, `recommended action`) under 15 lines.
