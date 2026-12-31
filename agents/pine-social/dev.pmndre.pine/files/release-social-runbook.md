# Stable Release Social Runbook (X + LinkedIn + YouTube)

Triggered by `watch-stable-releases` (`https://github.com/${GITHUB_REPO}/releases.atom` matching `^v\d+\.\d+\.\d+$`), the release-completion hook from `pr-reels-runbook.md` once the last reel of a pending release reaches `max`, or a manual backfill tag.

## Paths and placeholders

- Tooling worktree: `${WORKTREE_DIR}` (never touch `${REPO_DIR}` main checkout)
- Credentials: `${PINE_SOCIAL_ENV}` (`chmod 600`, loaded internally by scripts; never read or echo)
- State: `${PINE_WORKSPACE}/release-social-state.json`
- Contributor overrides: `${PINE_WORKSPACE}/contributors.csv`
- Locks and queue: `${PINE_WORKSPACE}/release-social.lock`, `${PINE_WORKSPACE}/release-social-pending.queue`
- PR-reel state and locks: `${PINE_WORKSPACE}/pr-reels-state.json`, `${PINE_WORKSPACE}/pr-reels.lock`, `${PINE_WORKSPACE}/max-upgrade.lock`, `${PINE_WORKSPACE}/next-compilation.lock`
- Rolling preview cache: `${PINE_WORKSPACE}/previews/next-compilation.mp4` (+ `.chapters.json`, `.meta.json`)

## Invariants

- **Untainted**: never call `mcp__web__*` or `browser` during automated runs.
- **Stable releases only**: never post `-next.*`, drafts, or prereleases (`isPrerelease: true`).
- **Reels required**: if a release has 0 reels (such as a `fix`/`chore`-only patch), never publish text-only posts on X or LinkedIn (enforced by `scripts/social-post.mjs` unless `--allow-text-only` is explicitly requested).
- **Hard gate on reel completion**: never publish `<tag>` on X, LinkedIn, or YouTube while any PR in `<tag>` is untriaged, queued, rendering, or still at `quality: "preview"`. Late backfill is strictly for reels manually re-rendered or added after an explicit initial publication.
- **Zero global duplicate PRs**: never repost a PR already published on a platform across any release (enforced by `social-post.mjs --state`). Media is immutable on both X and LinkedIn and X tweets cannot be edited via API; only edit text in place where supported (`--edit-linkedin <postUrn> --text ...`).
- **Zero double compilation and no ad-hoc wrappers**: pass `--keep-compiled <out.mp4>` on `--dry-run` (writes `<out.mp4>.chapters.json` automatically), then pass `--compiled-video <out.mp4>` on live publish. Never spin up an ad-hoc HTTP server or wrap `social-post.mjs` in `spawnSync`.
- **Crash resilience and timeouts**: `postToX` persists `release-social-state.json` after every tweet, and API/video `fetch` calls enforce explicit timeouts (`60s` API / `180s` video upload).

## Style and platform rules

- **Copy**: lowercase English by default (keep proper nouns, acronyms, and version tags like `v0.87`), direct builder-to-builder, short sentences, dash bullets (`- ...`), arrows (`->`), zero emoji, zero hashtags, zero marketing hype. Drop trailing `.0` in copy (`v0.87`, keep `v0.87.1`). Opening post always links `https://github.com/${GITHUB_REPO}/releases/tag/vX.Y.Z`.
- **Varied openers**: never repeat stale openers across consecutive releases. Check `state.recentOpeners`, vary each hook, and append every used opener back to state.
- **Contributor credits (never block on missing handles)**:
  - Credit every contributor once per release (no default exclusion on `--contributors`; include `${OWNER_GITHUB_LOGIN}` / `${OWNER_X_HANDLE}` when publishing from `${X_BOT_HANDLE}` or `${LINKEDIN_ORG_NAME}`; exclude the owner on LinkedIn only when falling back to `${LINKEDIN_FALLBACK_NAME}`). Place multi-PR authors in Post 1 and single-PR authors in their dedicated PR reply (or root post if there is only 1 reel).
  - Resolution order: `contributors.csv` (human-edited source of truth — never overwrite manual values; `-` or `none` confirms no account) > `state.contributors` cache > `--contributors` (`gh api /users/<login>` + `/social_accounts`). Sync newly discovered entries and empty fields back to `contributors.csv`.
  - **Non-blocking fallback**: missing X handles or LinkedIn URLs never pause or block publishing. If a contributor's X handle is unknown or `-`, credit them on X by display name (or plain GitHub login without `@` so we never tag an unrelated X account), keep their row in `contributors.csv`, and mention unresolved logins in the post-publish report so the owner can fill them in later if desired.

### Platform delivery

| Platform | Target | Format |
| --- | --- | --- |
| **X** | `${X_BOT_HANDLE}` (under `${X_ORG_HANDLE}`), `<= 280` weighted chars (URLs = 23) | **2+ reels**: Post 1 carries overview + optional `{{CHAPTERS}}` (cleanly omitted if it exceeds the 280 weighted-char budget) + release link + shared compiled `60 fps` titled HD video (omit `prNumber`); replies 2..N (`in_reply_to_tweet_id`) carry 1 dedicated reply per PR with its individual title-free `videoUrl` + `prNumber`. **1 reel**: Post 1 carries that single `videoUrl` + `prNumber` directly. **Late backfill**: chain onto `state.releases[tag].xLastTweetId` (e.g. `also in vX.Y:`). |
| **LinkedIn** | Organization `urn:li:organization:${LINKEDIN_ORG_ID}` (`--org ${LINKEDIN_ORG_ID}`), fallback personal profile | Single post with the exact same shared compiled `60 fps` titled HD video (matching X Post 1 `videoUrls` order), `{{CHAPTERS}}`, concise bullet summary, contributor credits, and release link. Late backfill posts a follow-up (e.g. `more in vX.Y:`) only if `>= 1` unposted reel exists. |
| **YouTube** | Brand Account `${YOUTUBE_CHANNEL_HANDLE}` (`${YOUTUBE_CHANNEL_ID}`, GCP project `${GCP_PROJECT_ID}`) | Optional upload via `scripts/social-post.mjs --platform youtube` (or YouTube Studio). Optionally upscale at compilation time via `--format 16:9-4k` (Lanczos + native 4K title cards) to trigger VP9/AV1, with `chaptersText` (`0:00 ...`; YouTube requires `>= 3` chapters, `>= 10s` each) in the description. Sanitize `<`/`>` to `‹`/`›` via `buildYoutubeMetadata`. |

Shared compiled video uses `compile-release.mjs` (`plan.compile: { titles: true, direction, look, directionMode: "full", theme: "auto", format: "auto", palette: "pmndre", tag, summary, date, items, history: "${PINE_WORKSPACE}/reel-performance.json" }`), inheriting the release's locked `@pmndre/brand` (or `${BRAND_REPO}`) direction/look/transition (`fade|dip|pixel|wipe|cover|cut`) with embedded `;FFMETADATA1` MP4 chapters.

## Execution steps

### 1. Lock, target release, and 5-point hard gate

1. Check `release-social.lock` using `kill -0 <pid>`:
   - If alive: append `<tag>` (`^v\d+\.\d+\.\d+$`) to `${PINE_WORKSPACE}/release-social-pending.queue` without writing `release-social-state.json`, and reply `NO_REPLY`.
   - If dead (stale): reclaim lock (`$$`, always removed on exit). If `<tag>` is absent from `release-social-state.json`, check recent posts on `${X_BOT_HANDLE}` before posting to guard against a prior mid-thread crash.
   - Merge any queued tags from `release-social-pending.queue` into `state.pendingReleases` and delete the queue file.
2. Identify target stable `<tag>` (non-draft, non-prerelease) from trigger or `gh release list -R ${GITHUB_REPO} --exclude-drafts --exclude-pre-releases --limit 3 --json tagName,isPrerelease,isDraft,publishedAt` union `state.pendingReleases`. If none, unlock and reply `NO_REPLY`.
3. Verify **all 5 hard-gate conditions** (read-only checks):
   - **(a)** `pr-reels-state.json.lastSha` covers `<tag>` (`gh api repos/${GITHUB_REPO}/compare/<tag>...<lastSha> --jq '.status'` is `"identical"` or `"ahead"`, or after `git fetch origin --tags`, `git merge-base --is-ancestor <tag> <lastSha>` exits `0`).
   - **(b)** `pr-reels.lock` and `max-upgrade.lock` are absent or hold no PR belonging to `<tag>` (if either lock exists without a `pr` field yet during active triage, treat it as blocking). *(Cancel `next-compilation.lock` via `node "${WORKTREE_DIR}/.agents/skills/pr-reel/scripts/preview-next-compilation.mjs" --cancel --lock "${PINE_WORKSPACE}/next-compilation.lock"` once (a)-(e) pass.)*
   - **(c)** `pine_list(what: ["conversations"])` shows no `reel-pr-<N>` for `<tag>` currently `working now`.
   - **(d)** Neither `pr-reels` nor `pr-reels-<tag-slug>` (dots replaced by `-`, e.g. `pr-reels-v0-110-0`, if present in `pine_list(what: ["boards"])`) has any `[open]` or `[taken]` task for any PR in `<tag>`.
   - **(e)** Every `done` reel PR in `<tag>` has `quality === "max"` (legacy entries without a `quality` field count as `"max"`; schedule `pr-reels-catchup` in `15s` if any `preview` reel remains and no worker is active).
4. If any of (a)-(e) fails: record `<tag>` in `state.pendingReleases`, remove `release-social.lock`, and reply `NO_REPLY`.

### 2. Auth check

Run `node ${WORKTREE_DIR}/scripts/social-auth.mjs check`. If `linkedin.daysRemaining <= 15`, run `node ${WORKTREE_DIR}/scripts/social-auth.mjs refresh` (report if `needsOAuth: true`). If one platform fails auth/billing, still publish to the healthy platform(s) and report the failure.

### 3. Extract, pre-publish consistency check, and diff

1. Run `node ${WORKTREE_DIR}/scripts/social-post.mjs --extract --tag <tag> --repo ${GITHUB_REPO}`.
2. For brand-new unposted `<tag>` only: inspect `releasePrNumbers` chronologically and verify no later PR inside `<tag>` reverted or contradicted an earlier extracted reel PR `#A`. If stale, retire `#A` before publishing: strip `<!-- pr-reel --> ... <!-- /pr-reel -->` from PR `#A`'s body and add `<!-- pr-reel-retired: #<B> (<reason>) -->`, backfill `<tag>`'s GitHub Release prefix via `scripts/changelog.mjs` + `gh api repos/${GITHUB_REPO}/releases/<id> -X PATCH`, remove `#A` from `01-next.md`, mark `status: "retired"` in both `pr-reels-state.json` and `reel-performance.json`, then re-run `--extract`.
3. Diff against all previously posted PRs globally (`allXPosted`, `allLiPosted`) and `rel.skipPrs`. If both platforms already posted all reels (or a brand-new release legitimately has 0 reels), still run Step 5b if `<tag>` is a minor/major release (`vX.Y.0`), then remove `<tag>` from `state.pendingReleases`, unlock, and loop to the next queued tag or reply `NO_REPLY`.

### 4. Contributors, plan, preview reuse, and dry-run

1. Resolve contributors:
   ```bash
   node "${WORKTREE_DIR}/scripts/social-post.mjs" \
     --contributors --tag <tag> --repo "${GITHUB_REPO}" \
     --state "${PINE_WORKSPACE}/release-social-state.json" \
     --contributors-csv "${PINE_WORKSPACE}/contributors.csv"
   ```
   Never block on `unresolvedX`: fall back to the contributor's display name (or plain GitHub login without `@`) on X and note unresolved logins in the Step 6 report.
2. Inspect PR titles/bodies (`gh pr view <N> -R ${GITHUB_REPO} --json title,body`), check `state.recentOpeners`, and write `/tmp/pine-social-plan-<tag>.json`.
3. Check rolling preview reuse before compiling:
   ```bash
   node "${WORKTREE_DIR}/.agents/skills/pr-reel/scripts/preview-next-compilation.mjs" \
     --check-reuse \
     --meta "${PINE_WORKSPACE}/previews/next-compilation.mp4.meta.json" \
     --tag <tag> --prs <csv> --direction <da/look> --palette <palette> \
     --format 16:9-hd --fps 60 \
     --state "${PINE_WORKSPACE}/pr-reels-state.json"
   ```
   - If reusable (`exit 0`): copy `previews/next-compilation.mp4` + `.chapters.json` to `/tmp/pine-social-compiled-<tag>.mp4` (+ `.chapters.json`) and validate with `--dry-run --compiled-video /tmp/pine-social-compiled-<tag>.mp4`.
   - Otherwise: validate with `--dry-run --keep-compiled /tmp/pine-social-compiled-<tag>.mp4`.

### 5. Publish, sync gallery, prune, and loop

1. Publish using the precompiled MP4 (zero double compilation):
   ```bash
   node "${WORKTREE_DIR}/scripts/social-post.mjs" \
     --plan "/tmp/pine-social-plan-<tag>.json" \
     --compiled-video "/tmp/pine-social-compiled-<tag>.mp4" \
     --state "${PINE_WORKSPACE}/release-social-state.json" \
     --platform <x|linkedin|youtube|all>
   ```
2. Move all PRs in `<tag>` out of `01-next.md` into `/tmp/gallery-<tag>.md` and prepare `/tmp/gallery-01-next.md`:
   - Heading `# [<tag>](https://github.com/${GITHUB_REPO}/releases/tag/<tag>) (YYYY-MM-DD)` (`[← All releases](...)` backlink is inserted automatically by `gallery-gist.mjs`), reverse-chronological TOC (`- [x]`), linked `## [PR #<N>](...) — <title>`, video-first preview embed.
   - Drop the `Date` row from the 2-column parameter table, replace blockquote citation `— X draft` with `— [X](<per-pr-tweet-url>) · [LinkedIn](<linkedin-post-url>)`, and preserve author, media/Gist links, quote text, scenario prompt, parameter table, reproducible `bash` block, and `<details>` version/review history.
   - Strip `<!-- next-compilation-preview --> ... <!-- /next-compilation-preview -->` from `/tmp/gallery-01-next.md` (falling back to `_No unreleased PR reels yet._` when no unreleased reels remain).
   - Sync the 3-file index Gist (`${GALLERY_GIST_ID}`) and permanent per-release Gist via:
   ```bash
   node "${WORKTREE_DIR}/.agents/skills/pr-reel/scripts/gallery-gist.mjs" publish-release \
     --gallery-gist "${GALLERY_GIST_ID}" \
     --tag <tag> --file "/tmp/gallery-<tag>.md" --reels <N> --date <YYYY-MM-DD> \
     --direction <da/look> --social "<social-md>" \
     --next-file "/tmp/gallery-01-next.md" \
     --state "${PINE_WORKSPACE}/release-social-state.json" --recent 10
   ```
3. Persist the used opener into `state.recentOpeners`, remove `<tag>` from `state.pendingReleases`, remove temp `/tmp/pine-social-*`, `/tmp/gallery-*`, and stale `previews/next-compilation.*`.
4. Run `node "${WORKTREE_DIR}/.agents/skills/pr-reel/scripts/prune-reel-frames.mjs" --reel-root "${WORKTREE_DIR}/reel" --pr-state "${PINE_WORKSPACE}/pr-reels-state.json" --social-state "${PINE_WORKSPACE}/release-social-state.json" --retention-days 2 --min-free-gb 50`, run Step 5b (best-effort), and remove `release-social.lock`.
5. If `release-social-pending.queue` or `state.pendingReleases` still holds another stable tag, loop back to Step 1 for the oldest remaining tag.

### 5b. Timeline narrative refresh (optional, best-effort)

Keep the repository's editorial timeline narrative in sync without blocking social publishing:

1. **Pre-check**: skip silently if `${WORKTREE_DIR}/scripts/timeline.mjs` or `${WORKTREE_DIR}/docs/timeline-narrative.json` does not exist, or if `${WORKTREE_DIR}` has uncommitted changes (`git -C "${WORKTREE_DIR}" status --short`).
2. **Delta check**: refresh `${WORKTREE_DIR}` to `origin/${WATCH_BRANCH}` and inspect the delta:
   ```bash
   git -C "${WORKTREE_DIR}" fetch origin "${WATCH_BRANCH}" && git -C "${WORKTREE_DIR}" checkout --detach "origin/${WATCH_BRANCH}"
   node "${WORKTREE_DIR}/scripts/timeline.mjs" --summary
   ```
   Trigger a refresh only when `commitsSince > 0` **and** either `shouldRefresh === true` (`>= 50` first-parent commits since `lastSha`) or `<tag>` is a minor/major release (`vX.Y.0`). Skip if an open PR already exists for branch `pine-social/timeline-narrative` (`gh pr list -R "${GITHUB_REPO}" --head pine-social/timeline-narrative --state open --json number --jq 'length'`).
3. **Editorial update (~2k tokens)**: inspect `docs/timeline-narrative.json`, `summary.feats`, and any new ADRs (`git -C "${WORKTREE_DIR}" diff --name-only <lastSha>..HEAD -- docs/adr/`). On a clean temporary branch `pine-social/timeline-narrative` cut from `origin/${WATCH_BRANCH}` inside `${WORKTREE_DIR}`:
   - Update `lastSha` to `summary.headSha`.
   - Append 0–2 concise landmark milestones (`date`, `label`, optional `pr`, `author`, `featured`) when major user-visible features landed.
   - Close the current open Age and start a new Roman-numeral Age only when a distinct new phase clearly emerged (avoid churning Ages on routine releases).
   - Refresh contributor `focus` strings if focus meaningfully shifted.
4. **Verify, open PR, and restore worktree**:
   - Validate the generator succeeds cleanly (`node "${WORKTREE_DIR}/scripts/timeline.mjs" > /dev/null`).
   - Commit `docs/timeline-narrative.json` (`docs(timeline): refresh narrative through <tag> [skip release]`), push `-u origin pine-social/timeline-narrative`, and open a PR against `${WATCH_BRANCH}` with title `docs(timeline): refresh narrative through <tag> [skip release]` and body including `<!-- pr-reel-skip -->` (so `watch-next-prs` skips reel production and the JSON-only commit skips preview releases).
   - Always restore `${WORKTREE_DIR}` back to a clean detached `origin/${WATCH_BRANCH}` (`git -C "${WORKTREE_DIR}" checkout --detach "origin/${WATCH_BRANCH}" && git -C "${WORKTREE_DIR}" branch -D pine-social/timeline-narrative`). Never leave dirty files or touch `${REPO_DIR}`.
5. **Auto-merge PR (best-effort, green CI required)**:
   - First try GitHub native auto-merge: `gh pr merge <PR_NUM> -R "${GITHUB_REPO}" --auto --squash --delete-branch` (succeeds immediately when `${WATCH_BRANCH}` has required checks and repo auto-merge is enabled).
   - If `--auto` is rejected (e.g. `${WATCH_BRANCH}` has no branch protection or required checks): release `release-social.lock` first if still held (the worktree is already clean), poll up to 30s for CI checks to register, then watch them (`gh pr checks <PR_NUM> -R "${GITHUB_REPO}" --watch --fail-fast --interval 15`, generous timeout e.g. `900s`).
   - Only when all checks pass (exit `0`) — or when the repo reports zero CI checks after 30s — run `gh pr merge <PR_NUM> -R "${GITHUB_REPO}" --squash --delete-branch`. If any check fails or merge is blocked (e.g. review required), leave the PR open and report its URL and status in Step 6.

### 6. Report

Reply concisely (zero emoji) with release tag, mode (initial vs backfill), X / LinkedIn / YouTube URLs, any timeline narrative PR URL and merge status from Step 5b, any unresolved contributor logins, and any platform or token warning.
