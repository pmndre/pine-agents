---
name: pr-reel-orchestrator
description: Bootstrap and operate the autonomous PR-reel and release social publishing stack (Blender 5+, device-reel, brand pack, headless simulators/emulators, Cloudflare R2, gallery Gist, and X/LinkedIn/YouTube publishing).
---

# PR-Reel Orchestrator

Portable setup and verification guide for running the `pine-social` autonomous PR-reel and release publishing pipeline on a macOS workstation.

## Prerequisites

1. **Blender 5.2+ and FFmpeg**:
   - Install Blender 5.2+ (`blender --version`) with Metal GPU OIDN support.
   - Install `ffmpeg` and `ffprobe` with `libx265` (10-bit HEVC) support.
2. **`device-reel` skill and CLIs**:
   - Declared in `skills-lock.json` (`abernier/dotagents` on `main`, `shared/skills/device-reel/SKILL.md`). Pine installs the latest `main` automatically when importing this bundle (refresh anytime via `--sync-skills`); outside Pine, run `npx --yes skills add abernier/dotagents --skill device-reel` so `device-reel/` (`lighting.json`, `cameras.json`, `reel.lighting.py`, `reel.camera.py`, `bin/reel-*`) is available.
3. **Brand pack**:
   - Install `@pmndre/brand` (or configure `${BRAND_REPO}` / `${PINE_BRAND_DIR}`) providing art directions, looks, dynamic logos, card templates, and felt UI sound stems.
4. **Target repository worktree**:
   - Create an isolated git worktree (`${WORKTREE_DIR}`) tracking `${WATCH_BRANCH}` so automated renders never dirty the main checkout (`${REPO_DIR}`).
   - Ensure the target repo provides `.agents/skills/pr-reel/`, `scripts/social-auth.mjs`, `scripts/social-post.mjs`, and `scripts/changelog.mjs`.
5. **CLIs and headless mobile runtimes**:
   - Authenticate `gh` (`gh auth status`) and `wrangler` (`wrangler whoami`) for GitHub PR/Gist updates and Cloudflare R2 uploads.
   - Optional: `yt-dlp` for live public YouTube metadata/thumbnails, Xcode Simulator (`xcrun simctl`) on the latest iOS/iPadOS runtime, and Android Emulator (`emulator` / `adb`) on the latest Android API.

## Environment template (`${PINE_SOCIAL_ENV}`, `chmod 600`)

Never commit secrets or read `${PINE_SOCIAL_ENV}` directly from agent prompts. Populate it locally so scripts load credentials internally:

```dotenv
# Repository and paths
GITHUB_REPO=owner/repo
WATCH_BRANCH=next
REPO_DIR=/path/to/repo
WORKTREE_DIR=/path/to/repo/.pine/worktrees/pr-reels
PINE_BRAND_DIR=/path/to/brand

# Cloudflare R2 media hosting
PINE_R2_ACCOUNT_ID=${PINE_R2_ACCOUNT_ID}
PINE_R2_BUCKET=${PINE_R2_BUCKET}
PINE_R2_PUBLIC_URL=https://pub-<id>.r2.dev
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY}

# Public reels gallery Gist
GALLERY_GIST_ID=${GALLERY_GIST_ID}
GALLERY_GIST_OWNER=${GALLERY_GIST_OWNER}

# X (OAuth 1.0a / 2.0)
X_API_KEY=${X_API_KEY}
X_API_SECRET=${X_API_SECRET}
X_ACCESS_TOKEN=${X_ACCESS_TOKEN}
X_ACCESS_TOKEN_SECRET=${X_ACCESS_TOKEN_SECRET}

# LinkedIn OAuth
LINKEDIN_CLIENT_ID=${LINKEDIN_CLIENT_ID}
LINKEDIN_CLIENT_SECRET=${LINKEDIN_CLIENT_SECRET}
LINKEDIN_ACCESS_TOKEN=${LINKEDIN_ACCESS_TOKEN}
LINKEDIN_REFRESH_TOKEN=${LINKEDIN_REFRESH_TOKEN}
LINKEDIN_ORG_ID=${LINKEDIN_ORG_ID}

# Optional YouTube Data API v3
YOUTUBE_CLIENT_ID=${YOUTUBE_CLIENT_ID}
YOUTUBE_CLIENT_SECRET=${YOUTUBE_CLIENT_SECRET}
YOUTUBE_REFRESH_TOKEN=${YOUTUBE_REFRESH_TOKEN}
```

## Enabling automations in Pine

All imported sources, routes, and schedules start disabled:

1. Configure `PINE_SOCIAL_ENV`, `GITHUB_REPO`, `GITHUB_TOKEN`, `WATCH_BRANCH`, and `WORKTREE_DIR` in Pine's `.env`.
2. Verify `node ${WORKTREE_DIR}/scripts/social-auth.mjs check` and `wrangler r2 object --help`.
3. Enable the lock-cleanup routes (`cleanup-pr-reels-lock-on-fail`, `cleanup-pr-reels-lock-on-start`) and the monthly `linkedin-token-refresh` schedule.
4. Enable `watch-next-prs` (subscribe with `fresh: true` for Phase A fast triage) and `watch-stable-releases`.
