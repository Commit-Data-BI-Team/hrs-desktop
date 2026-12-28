# HRS Desktop Release Checklist

## 1. Freeze + tag
- Read `docs/FUTURE_UPGRADES.md` before every updater release.
- Ensure working tree is clean: `git status`
- Run tests/build:
  - `npm run build`
  - `npm run test:e2e`
- Create release commit and tag:
  - `git add -A`
  - `git commit -m "Release HRS Desktop v<version>"`
  - `git tag -a v<version> -m "HRS Desktop v<version>"`
- Use full semantic tags such as `v1.0.0`; do not use short updater tags like `v1`.

## 2. Build artifacts
- macOS: follow the signing rules in `docs/FUTURE_UPGRADES.md`
- Windows: `npm run dist:win` (recommended on Windows CI runner)

## 3. Cross-platform parity smoke (macOS + Windows)
- Tray icon appears immediately after launch.
- Left click tray icon opens tray window; right click opens a menu with `Keep the window open` and `Quit`.
- Clicking outside tray closes tray window.
- Log:
  - Calendar navigation works with the arrows beside the month, in both directions.
  - Edit reports opens the reports of the day; Edit (customer and task, times, comment) and Delete work.
  - Tooltip on day hover shows grouped customer info + total hours.
  - A half-written Smart Log sentence stays after another tab and after the window was hidden.
- My month:
  - Totals, comparison and the six bars match HRS.
  - Shared projects show contributors and progress; Export writes the XLSX.
- Team (managers only):
  - People and Projects render; one person who cannot be read does not hide the others.
- Settings:
  - One page: connections, then the app itself. What needs you stands on top. Everything closed fits without scrolling.
  - One row opens at a time; typed text stays when it closes.
  - Every theme: Dark, OLED Black, Black&White, H4C37. See `docs/DESIGN.md`.
  - Customer display-name rename reflects across UI.
- Meetings (box on Log):
  - Fetch progress is visible.
  - Meeting rows render and can log.

## 4. Security checks
- Verify logs redact secrets:
  - tokens/passwords/cookies/auth headers must not appear in:
    - macOS: `~/Library/Application Support/hrs-desktop/logs/main.log`
    - temp log: `/tmp/hrs-desktop-main.log`
- Verify log rotation:
  - `main.log`, `main.log.1`, ... files created after size threshold.
- IPC strict validation:
  - Unknown fields rejected.
  - Invalid enum/range/type payloads rejected without side effects.

## 5. Publish
- Push commit + tag:
  - `git push`
  - `git push origin v<version>` (only this tag: every new tag on GitHub starts a release)
- Attach `dist/` artifacts to release notes.
