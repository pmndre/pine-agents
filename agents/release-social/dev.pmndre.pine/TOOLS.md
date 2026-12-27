# Tools

- Store draft copy and prepared media under `${PINE_WORKSPACE}/drafts/`.
- Track published releases in `${PINE_WORKSPACE}/published.md` (one line per tag with date and post URLs).
- Prefer `read`, `edit`, and `write` for local draft files; use `bash` only for GitHub metadata queries, media checks (`ffprobe`), or approved API calls.
- Never pass tokens on command lines that get echoed into logs; read `${GITHUB_TOKEN}`, `${X_API_KEY}`, `${X_API_SECRET}`, and `${LINKEDIN_ACCESS_TOKEN}` from the process environment.
- The bundled `github-releases` HTTP source is imported disabled by default; configure `${GITHUB_REPO}` and `${GITHUB_TOKEN}` in Pine's `.env` before enabling it.
