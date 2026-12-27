---
name: release-announcement
description: Turn a GitHub release or merged feature PR into verified, platform-adapted social drafts and publish only after explicit owner approval.
---

# Release Announcement

Prepare concise, concrete social announcements for a software release or feature highlight without inventing claims or leaking credentials.

## Inputs

- Repository slug from `${GITHUB_REPO}` (`owner/repo`).
- Release tag (e.g. `v1.4.0`) or pull request number.
- Optional media asset path (demo clip, PR reel, or screenshot) inside `${PINE_WORKSPACE}/drafts/`.

## Procedure

1. **Gather ground truth**
   - Fetch the release notes or merged PR metadata from GitHub using `${GITHUB_TOKEN}` (never echo the token).
   - Respect opt-out markers in PR or release bodies (such as `<!-- release-social-skip -->`).
   - Extract 2 to 4 concrete user-facing changes, breaking changes (if any), and the canonical release URL.

2. **Prepare media (optional)**
   - If a demo video or screenshot is attached, verify the file exists inside `${PINE_WORKSPACE}/drafts/`, check dimensions and duration, and ensure no private paths, hostnames, or tokens appear in frame.

3. **Draft platform variants**
   - Save drafts to `${PINE_WORKSPACE}/drafts/<tag-or-pr>.md`:
     - **X**: short thread or single post (under 280 chars per post), concrete lead, changelog highlights, release link.
     - **LinkedIn**: 1 short hook paragraph, 3 to 5 scannable bullets, release link.
     - **YouTube / short clip caption** (when video media is present): title, 2-sentence summary, release link.
   - Zero emoji, zero hype adjectives, zero unverified metrics.

4. **Approval gate**
   - Present the exact drafts and target channels to the owner.
   - Do not call any external publishing API until the owner explicitly confirms which channels to publish.

5. **Publish and log**
   - Publish only to confirmed channels whose credentials are configured in `.env` (`${X_API_KEY}`, `${X_API_SECRET}`, `${LINKEDIN_ACCESS_TOKEN}`).
   - Append the release tag, timestamp, and published post URLs to `${PINE_WORKSPACE}/published.md` to prevent duplicate posts.
