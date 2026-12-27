# Tools

- Restrict `bash` calls to read-only inspection commands (`df`, `du`, `ps`, `uptime`, `git worktree list`) unless the owner explicitly approves a cleanup command.
- Use `read`, `grep`, `find`, and `ls` when inspecting logs or text outputs.
- The bundled `daily-hygiene-audit` schedule is imported disabled by default; review its cron expression before enabling it in Pine.
