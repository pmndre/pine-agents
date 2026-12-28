# Tools -- Pine Social

Local CLI tools and defaults for PR-reel production and release social publishing.

## Media capture and desktop assets

- **`yt-dlp` and public YouTube captures**: when a lived-in desktop or PiP shows a public YouTube channel (`@<Channel>`), always fetch the actual latest video:
  - Latest metadata: `yt-dlp --flat-playlist --playlist-end 1 --print "%(id)s|%(title)s|%(duration_string)s|%(view_count)s" "https://www.youtube.com/@<Channel>/videos"`
  - HD thumbnail: `https://i.ytimg.com/vi/<id>/maxresdefault.jpg`
  - Short HLS PiP excerpt: `yt-dlp --force-ipv4 -f "bv*[protocol^=m3u8][height<=720]/b[protocol^=m3u8][height<=720]" --download-sections "*HH:MM:SS-HH:MM:SS" --force-keyframes-at-cuts -o pip-clip.mp4 "<url>"`
  - In an isolated background Chrome profile, prefer `https://www.youtube.com/@<Channel>/videos` (with dark `SOCS`/`PREF` cookies) over `/watch?v=...` so YouTube's watch-history sidebar modal never appears.
- **macOS Dock icons and wallpapers (`sips`)**: never draw SVG Dock icons or fake gradient wallpapers on macOS. Extract 256x256 RGBA PNG icons directly from installed `.icns` bundles (`sips -s format png -z 256 256 "<App>.icns" --out <name>.png` — standard macOS icons share Apple's uniform `204x204` squircle optical box inside `256x256`) and real 4K wallpapers from `/System/Library/Desktop Pictures/` (e.g. `.wallpapers/Sonoma Horizon/Sonoma Horizon.heic`). Always await all `document.images` before snapshotting `desktop-shell.html`.
- **Natural speech synthesis (`sherpa-onnx-node` / Supertonic)**: never use robotic macOS `say` for spoken voice cues (wake phrases, dictated prompts, Read Aloud). Synthesize 44.1 kHz speech via `desktop/node_modules/sherpa-onnx-node` (`OfflineTts.createAsync`) against the installed voice pack (e.g. `~/Library/Application Support/Pine/voices/supertonic-3`, `sid: 0`, `numSteps: 10`, `speed: 1.04`, `extra: { lang: "en" }`; spell acronyms such as `"mac O S"` for clarity), normalize to `-16 LUFS`, and layer with `${PINE_BRAND_DIR}/sound/pine-sound.mjs` (`-22 dBFS`, `<= 850 Hz`).

## Rendering, encoding, and hosting

- **Blender (5.2+)**: run headless renders under `nice -n 10` with `background: true`. Always verify GLB screen mesh UV bounds and X/Z polarity before rendering a new device model. Set a verified Blender 5.2 AgX look directly (`AgX - Medium High Contrast`, `AgX - High Contrast`, or `AgX - Punchy`) without swallowing `TypeError`.
- **`device-reel` CLI and modules**: install from `https://github.com/abernier/dotagents` (`~/.agents/skills/device-reel/` and `~/.local/bin/reel-*`). Always import `reel.lighting.py` and `reel.camera.py` from `~/.agents/skills/device-reel/`.
- **Cloudflare R2 (`wrangler` + `upload-r2.mjs`)**: bucket `${PINE_R2_BUCKET}` (account `${PINE_R2_ACCOUNT_ID}`, public URL `${PINE_R2_PUBLIC_URL}`). Upload all PR-reel and compilation media via `${WORKTREE_DIR}/.agents/skills/pr-reel/scripts/upload-r2.mjs` (`wrangler r2 object put --remote` for `< 290 MiB`, automatic AWS SigV4 S3 Multipart Upload for `>= 290 MiB` using `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` from `${PINE_SOCIAL_ENV}`).
- **`ffmpeg` / `ffprobe`**:
  - Default MP4 assembly: 10-bit HEVC (`libx265 -tag:v hvc1 -preset slow -tune grain -crf 8`), explicit full-range RGB to BT.709 `tv` (`scale=...:flags=spline+accurate_rnd+full_chroma_int,format=yuv420p10le`).
  - Never run 8-bit `vignette` after `yuv444p10le` (apply in `rgb24` before BT.709 conversion).
  - Keep GitHub Camo `preview.gif` under `5 MB`, and use `-fps_mode vfr` (not `-vsync 0`) when extracting QA frames.
  - When overlaying or stacking a constant-FPS sequence with static looped images, always pass `-framerate <fps>` (default `60`) before `-loop 1 -i <bg.png>`, set `:shortest=1` inside the filter (`overlay=...:shortest=1` or `vstack=inputs=3:shortest=1`), and pass explicit `-frames:v <N>` so `ffmpeg` never defaults to 25 fps or loops infinitely.
- **Node capture and GitHub / NAT64 resilience**:
  - End `capture.ts` with `process.exit(0)` after `finally` cleanup so lingering preview or mock handles never stall exit.
  - Use `git -c http.version=HTTP/1.1` with retries on flaky links.
  - Always use `gh api` or `gh pr edit` for GitHub API calls (never `gh auth token` + `curl`).
  - Use `curl -4` only for unauthenticated public URLs (such as R2 or Camo HEAD checks), and `maxBuffer: 30 * 1024 * 1024` for large Gist JSON responses.

## Headless mobile and tablet capture

### iOS and iPadOS Simulator (`xcrun simctl`)

- Check `xcrun simctl list runtimes available` and target the latest available stable OS runtime.
- Use dedicated throwaway simulators (`${IOS_PHONE_UDID}` for phones, `${IOS_TABLET_UDID}` for tablets, e.g. iPad Pro 13-inch for `ipad-pro-13-m4` 3D reels) and never launch `Simulator.app` GUI.
- Build and launch via `npm --prefix mobile run ios` (or `mobile/scripts/smoke-ios.mjs` + `SmokeMachineKt` loopback on `127.0.0.1`).
- Boot headlessly and normalize appearance:
  ```bash
  xcrun simctl boot "${IOS_PHONE_UDID}"
  xcrun simctl bootstatus "${IOS_PHONE_UDID}" -b
  xcrun simctl status_bar "${IOS_PHONE_UDID}" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4
  xcrun simctl ui "${IOS_PHONE_UDID}" appearance dark
  ```
- Wait a few seconds after `bootstatus -b` for `UserNotificationsServer` warmup before testing notification prompts.
- **Recording pitfall**: never run `xcrun simctl io "$UDID" recordVideo ... &` inside a non-interactive bash script (POSIX sets `SIGINT` to `SIG_IGN` on background jobs, locking the recorder with `Host recording is already in progress` code 16 until `simctl shutdown`). Always spawn `xcrun simctl io "$UDID" recordVideo --codec=h264 --force <out>.mp4` via Node `child_process.spawn(...)` without a shell and stop with `rec.kill("SIGINT")`.
- Normalize VFR output to CFR target `--fps` (default `60`, `ffmpeg -i shot.mp4 -vf fps=60 ...`) before Blender, and always run `xcrun simctl shutdown "$UDID"` in `finally`.
- Hosted `AppTests` can drive `vc.webView` as genuine user gestures without stealing focus; tapping SpringBoard OS alerts (`Allow` / `Don't Allow`) headlessly requires XCUITest (`XCUIApplication(bundleIdentifier: "com.apple.springboard")`).

### Android Emulator (`emulator` + `adb`)

- Check available system images with `JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ~/Library/Android/sdk/cmdline-tools/latest/bin/sdkmanager --list | grep "system-images;"` and target the latest available stable Android API image (create a fresh phone or tablet AVD if a newer stable API exists). Prefer headless emulators over physical devices.
- Launch headlessly with explicit serial isolation so connected physical devices are never touched:
  ```bash
  ~/Library/Android/sdk/emulator/emulator -avd "${ANDROID_AVD_NAME}" -port 5554 -no-window -no-audio -no-boot-anim -gpu host -no-snapshot-save
  ```
  Fall back to `-gpu swiftshader_indirect` only if host GPU fails. Always pass `-s "${ANDROID_SERIAL}"` / `ANDROID_SERIAL="${ANDROID_SERIAL}"` (e.g. `emulator-5554`) to every `adb` command.
- Build debug APK with `npm --prefix mobile run apk` (revert `mobile/android/capacitor.settings.gradle` if `cap sync` dirties it), drive the daemon via `SmokeMachineKt` (`10.0.2.2`), drive the WebView via `adb -s "${ANDROID_SERIAL}" forward tcp:<p> localabstract:webview_devtools_remote_<pid>` + CDP, and drive native Android UI (share sheets, Live Updates, notification settings) via `uiautomator dump` + `input tap`/`swipe`.
- Record on the host via `adb -s "${ANDROID_SERIAL}" emu screenrecord start --fps 60 --bit-rate 16M --time-limit 30 <host-out.webm>` and stop with `emu screenrecord stop` (avoids guest 720x1280 pillarboxing). Verify native emulator dimensions (e.g. `1280x2856` on `pixel_9_pro`) and open a clean `/new <slug>` tab before seeding so onboarding paths never leak on screen. Always stop only the emulator (`adb -s "${ANDROID_SERIAL}" emu kill`) in `finally`.
- **Debug builds without `google-services.json`**: `firebaseReady === false` hides FCM-gated UI unless a temporary debug harness initializes `FirebaseApp` (revert before git status check), while `ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS` and `Notification.ProgressStyle` Live Updates work directly.
- **Headless `-no-window` 4 Hz vsync workaround**: macOS headless emulators throttle SurfaceFlinger/Choreographer to ~4 fps during animations. For smooth 60 fps Android animations, pair real emulator reference stills (e.g. `1280x2856` home screen + Demo Mode status bar `y=0..155` and gesture bar `y=2784..2855`, verified for zero duplicate icons and clean top-bezel clearance) with deterministic 60 fps Playwright capture of the live mobile UI (`DriverClient`, `427x876 @ 3x DPR`, `transition: none !important` on animated bars; submit `/new <slug>` via Send button since `Enter` inserts a newline on mobile). Never inject status/nav bars as `position: fixed; top: 0` DOM overlays (portaled mobile `Sidebar` with `data-slot="sidebar" data-mobile="true"` renders underneath them and hides `<SidebarHeader>`); composite outside Playwright with `vstack=inputs=3:shortest=1 -frames:v <N>` and verify SHA-256 frame-diff fluidity (`>= 55 fps`, `maxStillGap <= 1`) before Blender.
- **Older `avdmanager` fix**: if `avdmanager create avd` writes `target=android-0` in `~/.android/avd/<avd>.ini`, `image.sysdir.1=sdk/system-images/...`, or `hw.gpu.enabled = no` in `config.ini`, fix both files right after creation so HVF hardware acceleration stays enabled.
