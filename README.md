# pine-agents

Official Poimandre agent catalog for [Pine](https://github.com/pmndre/pine).

This repository is a decentralized agent tap: a root `marketplace.json` index pointing to portable, secret-free [Agent Plugins 1.1.0](https://agent-plugins.org/schemas/1.1.0/plugin.schema.json) bundles under `agents/`.

## Included agents

| Agent | Purpose | Required env vars |
|---|---|---|
| `release-social` | Generalized release and PR reel social publisher with an approval gate before publishing | `GITHUB_REPO`, `GITHUB_TOKEN`, `LINKEDIN_ACCESS_TOKEN`, `X_API_KEY`, `X_API_SECRET` |
| `pine-dev` | Worktree-first coding agent for Pine-managed software repositories | None |
| `ops-hygiene` | Reactive machine and daemon hygiene monitor with an opt-in daily audit schedule | None |

All automations (sources, routes, schedules) ship disabled on import so owners review and enable them explicitly.

## Using this catalog

### In Pine

Add this tap from the **Catalogs** tab or CLI using its repository URL:

```text
https://github.com/pmndre/pine-agents
```

Or import a single agent bundle directly from a local clone:

```bash
git clone https://github.com/pmndre/pine-agents
# Import one agent bundle directory in Pine, e.g.:
# ./pine-agents/agents/pine-dev
```

### With other Agent Plugins clients

Every directory under `agents/<name>/` is a standalone Agent Plugins 1.1.0 package containing:

- `plugin.json`: standard manifest (`$schema`, `name`, `version`, `description`, `extensions["dev.pmndre.pine"]`)
- `skills/<skill>/SKILL.md`: reusable skill procedures
- `dev.pmndre.pine/agent-template.json`: Pine-specific defaults, disabled automations, and `requiredEnv` declarations
- `dev.pmndre.pine/{AGENTS.md,SOUL.md,TOOLS.md}`: workspace instructions, tone, and tool guidance

Non-Pine Agent Plugins clients can read `plugin.json` and load `skills/` while ignoring the `dev.pmndre.pine` extension namespace.

## Creating your own tap

Any Git repository can serve as a decentralized Pine catalog:

1. Fork this repository or create a new repo with a root `marketplace.json` and an `agents/` directory.
2. Add one subdirectory per agent under `agents/<name>/` with `plugin.json`, optional `skills/` or `mcp.json`, and `dev.pmndre.pine/`.
3. Reference secrets exclusively via `${VAR}` placeholders and list every variable name in `dev.pmndre.pine/agent-template.json` under `requiredEnv`. Never commit `.env`, `USER.md`, `MEMORY.md`, or literal credentials.
4. Keep `scripts/validate.mjs` and `.github/workflows/validate.yml` enabled so every pull request is checked automatically.

## Validation

Requires Node.js >= 22 with zero external dependencies:

```bash
node scripts/validate.mjs
```

The validator checks `marketplace.json`, path and symlink confinement, Agent Plugins 1.0.0/1.1.0 manifests, `dev.pmndre.pine/agent-template.json`, skill frontmatter, forbidden private files, and secret patterns across all text files in the repository.

## License

MIT -- Copyright (c) 2026 Poimandre. See [LICENSE](./LICENSE).
