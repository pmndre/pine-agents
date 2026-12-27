# pine-agents

Official Poimandre agent catalog for [Pine](https://github.com/pmndre/pine).

This repository is a decentralized agent tap: a root `marketplace.json` index pointing to portable, secret-free [Agent Plugins 1.1.0](https://agent-plugins.org/schemas/1.1.0/plugin.schema.json) bundles under `agents/`.

## Included agent

| Agent | Purpose | Required env vars |
|---|---|---|
| `pine-social` | Autonomous PR-reel producer (two-phase watcher, 3D Blender + `device-reel`, headless iOS/iPadOS & Android capture, Cloudflare R2, gallery Gist) and stable release publisher (X thread, LinkedIn compiled video, YouTube) | `GITHUB_REPO`, `GITHUB_TOKEN`, `PINE_SOCIAL_ENV`, `WATCH_BRANCH`, `WORKTREE_DIR` |

All automations (sources, routes, schedules) ship disabled on import so owners configure their environment and enable them explicitly.

### External dependencies for `pine-social`

- **3D device pipeline**: [`device-reel`](https://github.com/abernier/dotagents) (`reel-render-shot`, `reel-assemble`, `reel-contact-sheet`, `lighting.json`, `cameras.json`), Blender 5+, and FFmpeg.
- **Brand pack**: `@pmndre/brand` (or a custom `${BRAND_REPO}` exposing compatible directions, looks, logos, cards, and sound stems).
- **Project reel tooling**: `.agents/skills/pr-reel/`, `scripts/social-auth.mjs`, `scripts/social-post.mjs`, and `scripts/changelog.mjs` inside the target repository worktree (`${WORKTREE_DIR}`).
- **Publishing CLIs**: `gh` (authenticated), `wrangler` (Cloudflare R2), optional `yt-dlp`, plus headless Xcode Simulator (`xcrun simctl`) and Android Emulator (`emulator` / `adb`) for mobile and tablet captures.

See [`agents/pine-social/skills/pr-reel-orchestrator/SKILL.md`](./agents/pine-social/skills/pr-reel-orchestrator/SKILL.md) for the full setup checklist and `.env` template.

## Using this catalog

### In Pine

Add this tap from **Settings > Agents > Catalogs** or the CLI using its repository URL:

```text
https://github.com/pmndre/pine-agents
```

Or import the bundle directly from a local clone:

```bash
git clone https://github.com/pmndre/pine-agents
# Import the agent bundle directory in Pine:
# ./pine-agents/agents/pine-social
```

### With ARD v1.0 / AI Catalog v0.9 clients

A static [Agentic Resource Discovery (ARD)](https://agenticresourcediscovery.org/) / AI Catalog v0.9 manifest is published at [`.well-known/ai-catalog.json`](./.well-known/ai-catalog.json) with `application/agent-plugins+zip` entries backed by GitHub Release assets:

```text
https://raw.githubusercontent.com/pmndre/pine-agents/main/.well-known/ai-catalog.json
```

In Pine, you can also add it directly as an ARD source (`Settings > Agents > Catalogs` or `pine catalog add --ard <url>`).

### With other Agent Plugins clients

Every directory under `agents/<name>/` is a standalone Agent Plugins 1.1.0 package containing:

- `plugin.json`: standard manifest (`$schema`, `name`, `version`, `description`, `extensions["dev.pmndre.pine"]`)
- `skills/<skill>/SKILL.md`: portable setup and orchestration skill
- `dev.pmndre.pine/agent-template.json`: Pine-specific defaults, disabled automations, and `requiredEnv` declarations
- `dev.pmndre.pine/{AGENTS.md,SOUL.md,TOOLS.md}`: workspace instructions, tone, and tool guidance
- `dev.pmndre.pine/files/`: additional workspace files copied on import (runbooks)

Non-Pine Agent Plugins clients can read `plugin.json` and load `skills/` while ignoring the `dev.pmndre.pine` extension namespace.

## Creating your own tap

Any Git repository can serve as a decentralized Pine catalog:

1. Fork this repository or create a new repo with a root `marketplace.json` and an `agents/` directory.
2. Add one subdirectory per agent under `agents/<name>/` with `plugin.json`, optional `skills/` or `mcp.json`, and `dev.pmndre.pine/`.
3. Reference secrets exclusively via `${VAR}` placeholders and list every variable name referenced in `dev.pmndre.pine/agent-template.json` under `requiredEnv`. Never commit `.env`, `USER.md`, `MEMORY.md`, or literal credentials.
4. Regenerate `.well-known/ai-catalog.json` with `node scripts/export-ard.mjs` whenever `marketplace.json`, skills, or versions change.
5. Keep `scripts/validate.mjs` and `.github/workflows/validate.yml` enabled so every pull request is checked automatically.

## Validation

Requires Node.js >= 22 with zero external dependencies:

```bash
node scripts/validate.mjs
```

The validator checks `marketplace.json`, `.well-known/ai-catalog.json` parity, path and symlink confinement, Agent Plugins 1.0.0/1.1.0 manifests, `dev.pmndre.pine/agent-template.json`, skill frontmatter, forbidden private files, and secret patterns across all text files in the repository.

## License

MIT -- Copyright (c) 2026 Poimandre. See [LICENSE](./LICENSE).
