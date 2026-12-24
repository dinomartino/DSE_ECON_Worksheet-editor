# Releasing the desktop app

Just want to try a build without releasing? See [`docs/DESKTOP-PREVIEW.md`](./docs/DESKTOP-PREVIEW.md).

A release is the macOS and Windows builds, which ship from a git tag through GitHub
Releases and update themselves from the same release. Work happens on `develop` and reaches
`main` only at release time (see AGENTS.md). Nothing here deploys the web app, and agents
never deploy the editor to Vercel or check a Vercel deploy (AGENTS.md).

## One-time setup

### Apple signing and notarisation

macOS refuses to open an unsigned download without a right-click detour, so the release
build is signed with a **Developer ID Application** certificate and notarised by Apple.
An "Apple Development" certificate is *not* enough — it only signs for your own machines.

1. In [developer.apple.com](https://developer.apple.com/account/resources/certificates)
   → Certificates → **+** → **Developer ID Application**. Follow the CSR flow, download
   the `.cer` and double-click it into Keychain Access.
2. In Keychain Access, find the key under **My Certificates**, right-click → **Export**,
   save as `cert.p12` and set a password. That password is `APPLE_CERTIFICATE_PASSWORD`.
3. Create an app-specific password at [appleid.apple.com](https://appleid.apple.com)
   → Sign-In and Security → App-Specific Passwords. That is `APPLE_PASSWORD`.

### The updater signing key

Already generated at `~/.tauri/econ-worksheet.key` (no passphrase); its public half is in
`src-tauri/tauri.conf.json`. **Back that file up** — lose it and no installed app can ever
accept another update; every teacher would have to reinstall by hand.

### GitHub secrets

Settings → Secrets and variables → Actions → New repository secret. Exact names (seven; the eighth below is deliberately absent):

| Secret | Value |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | contents of `~/.tauri/econ-worksheet.key` — `cat ~/.tauri/econ-worksheet.key \| pbcopy` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | **do not create** — GitHub rejects empty secrets, and a missing one reads as empty, which is what an unencrypted key needs |
| `APPLE_CERTIFICATE` | base64 of the `.p12` — `base64 -i cert.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | the password from the export above |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: Sze Yuen HO (437KYKG9R8)` |
| `APPLE_ID` | the Apple ID email |
| `APPLE_PASSWORD` | the app-specific password |
| `APPLE_TEAM_ID` | `437KYKG9R8` |

`GITHUB_TOKEN` is provided by Actions; do not create it.

Windows is **unsigned** for now. An OV code-signing certificate (~US$215/yr) is the later
option; Azure Trusted Signing is limited to US/CA/EU/UK, so it is not open to a Hong Kong
maintainer.

## Cutting a release

Day-to-day work lives on `develop`; `main` is what teachers get, and releases are
tagged on it. Never switch branches in the shared main checkout (`AGENTS.md`):
release from your own worktree on `main`, and start by bringing `develop` into it:

```bash
git fetch && git worktree add --detach .claude/worktrees/release-vX.Y.Z origin/main
cd .claude/worktrees/release-vX.Y.Z && ln -s ../../../node_modules
git merge --ff-only origin/develop   # or merge a develop → main pull request
```

Then tag as below; `HEAD` is detached, so every push names its target
(`git push --follow-tags origin HEAD:main`). Afterwards bring the version bump into
`develop`: `git fetch && git switch --detach origin/develop && git merge origin/main &&
git push origin HEAD:develop`.

`package.json` is the single source of truth for the version. `npm version` runs
`scripts/sync-version.mjs`, which writes the same version into
`src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` and stages them, so the commit and
tag carry all three.

Before tagging, close the changelog: in `CHANGELOG.md`, rename **Unreleased** to the
version and today's date, and start a fresh empty **Unreleased** above it. Commit that
first (`npm run changelog` refreshes the app's bundled copy; commit that too) — the tag
must contain it, because the app shows this section as "What's new" after an update, and
the release body is copied from it. `scripts/release-notes.mjs` refuses (exit 1) while
that version has no section or **Unreleased** still has entries.

```bash
npm run typecheck && npm run test:full   # the full lane (isolated, every table whole) is the release gate
npm run build                            # the web build, with its bundle check
node scripts/release-leak-check.mjs --build --browser   # the release-flag build: the cloud code in, the AI showing (below)
npm version patch                    # or: minor | major
git push --follow-tags origin HEAD:main
```

The tag triggers `.github/workflows/release.yml`: three builds (macOS arm64, macOS x64,
Windows x64) into one **draft** release. Each Mac job then opens its built app once (below).
**Never publish from a red run.** Check the assets below, then publish — that is
what ships it to installed apps:

```bash
node scripts/release-notes.mjs vX.Y.Z > /tmp/notes.md   # that version's CHANGELOG section, English only
gh release edit vX.Y.Z --draft=false --latest --notes-file /tmp/notes.md
```

"Release" means the whole sequence including this step; a release instruction is
already the sign-off on the version.

**What a release hides.** Since 1.0.0 (k-0859) the AI ships in every build: the own-key ✦ AI
(`platform/ownKeyAi.ts:OWN_KEY_AI_ENABLED`), Recreate / Make diagrams / Draw from the answer
(`diagramRecreate/available.ts:RECREATE_AVAILABLE`), the Question studio
(`questionStudio/trial.ts:studioDefaultOn`) and Your AI app (`mcp/flag.ts:MCP_ENABLED`) are `true`, and with
them Settings → AI (the DSEcon Mentor sign-in and credits, your own key), which a release did not have before.
Encrypted cloud ships too, on Mac and Windows (k-0885; u-538g, u-khnd, u-6oh4): `encryptedCloud/flag.ts`
and the Rust `vault_app.rs:VAULT_ENABLED` are `true` in every build, and it needs Mentor Production's vault
(`ENCRYPTED_CLOUD` flag, `VAULT_SEAL_KEY`, `VAULT_PEPPER`, CORS on the production R2 bucket).
What still hides itself is built and on `develop` but not shipped, and only the Release workflow's
`NEXT_PUBLIC_RELEASE_BUILD=1` (`src/platform/buildChannel.ts:RELEASE_BUILD`) or a plain build made from `main`
(`MAIN_BUILD`: `next.config.ts` sets `NEXT_PUBLIC_BUILD_BRANCH` from git / `GITHUB_REF_NAME`, k-0666) turns it off:

- **The studio's review tools and Export for review** (`components/studio/review/available.ts`) and
  **Export for troubleshooting** (`devReport/available.ts`): develop builds on the desktop only.
- **The Question studio trial kit** and its Trial label (`questionStudio/trial.ts:trialKitAvailable`): the
  maker's tool, never in front of teachers.
- **Three verbs stay paused in every build** (`assist/paused.ts:PAUSED_VERBS`: Write answers, Create from
  source, Check quality) until their AI is good enough; remove an id to bring one back.

To hide the AI again, set the four constants back to `!RELEASE_BUILD && !MAIN_BUILD` (the tests that pin
them are named in `docs/STATUS.md`).

**The leak check** (`scripts/release-leak-check.mjs`). A release is checked on the build teachers get, not on
`develop`'s: `--build` builds with the Release workflow's flags (`NEXT_PUBLIC_RELEASE_BUILD=1`, no
`NEXT_PUBLIC_MENTOR_ORIGIN`), and the check fails if any Encrypted cloud *code* (its error codes and server
paths) is missing from `out/`: the cloud ships (k-0885), so a build that dropped it is wrong. It looks for code, not words: every catalogue, the cloud's
and the trial kit's included, stays in every bundle, and a runtime switch hides the screens. So `--browser`
opens the built app in Chrome with every outside request refused and looks at what a teacher sees: the
Library lists the Question studio, Settings → AI offers the sign-in, no Settings tab says trial kit or
Development tools, and a worksheet's toolbar has the AI door. `--expect-leaks` is the check's own proof: run on
a plain `npm run build` it must *find* the develop-only screens, or the check cannot see them. Exit 0 = clean.

### Beta

```bash
npm version 1.3.0-beta.1             # the first beta of a version: name it → v1.3.0-beta.1
npm version prerelease --preid beta  # the next one: 1.3.0-beta.1 → 1.3.0-beta.2
git push --follow-tags origin HEAD:main
```

**Name the first beta; do not ask npm to work it out.** From a stable version, `npm version
prerelease --preid beta` bumps the patch first (0.11.2 → `0.11.3-beta.0`), never `1.0.0-beta.1`. Run
the same gate as a release (typecheck, `test:full`, the build, the leak check) on the commit you tag.

A hyphenated tag is published as a *prerelease*. The updater endpoint is
`releases/latest/download/latest.json`, and GitHub's `latest` **excludes prereleases** —
so a `-beta.N` build never reaches anyone on a stable install. Beta testers download and
install the `.dmg`/`.exe` from the prerelease page by hand. Ship it for real by cutting a
normal version afterwards.

- **Leave `## Unreleased` open.** Close the changelog once, at the real release. A closed beta section
  sits under a version heading that nobody edits afterwards, so the final version's notes would hold only
  what came after the beta. An installed beta finds no section for its version and shows no What's new.
- **Publish the draft as a prerelease, never as latest:** `gh release edit vX.Y.Z-beta.N --draft=false
  --prerelease --latest=false`. (A draft is visible to people with write access only.)
- **Merge `main` back into `develop` after a beta too.** The real release fast-forwards `main` to
  `develop` (`git merge --ff-only`), which fails while `main` holds a version commit `develop` lacks.
- A beta installs over a stable *Econ Studio* (same app, same saved worksheets); the updater never steps
  down, so going back means installing the older `.dmg` by hand.

## Checking the draft

Assets that must be there before you publish:

- `Econ.Studio_<version>_aarch64.dmg` and `..._x64.dmg`
- `Econ.Studio_aarch64.app.tar.gz` and `Econ.Studio_x64.app.tar.gz`, each with its `.sig`
- `Econ.Studio_<version>_x64-setup.exe` + `.sig`
- `latest.json`
- `SHA256SUMS-macos-latest-aarch64-apple-darwin.txt`, `…-x86_64-apple-darwin.txt` and
  `SHA256SUMS-windows-latest.txt` (from the first release after k-0858)

GitHub turns the space in `Econ Studio` into a dot. Up to 0.5.0 the product was
`Econ Worksheet`; the Windows installer removes that copy on update
(`src-tauri/windows/hooks.nsh`, `SYSTEM_ARCHITECTURE.md` § Desktop shell).

**The first release after the rename (0.6.0)**: before publishing, on a Windows PC with
0.5.0 installed, save a worksheet and an AI key, then run the draft's `-setup.exe` with
`/P /UPDATE /R` (what the updater runs). Expect one app in Settings › Apps (Econ Studio),
one Start-menu shortcut, no `%LOCALAPPDATA%\Econ Worksheet` folder, and the worksheet and
key still there. The hook cannot be run on macOS.

On a Mac, the updater installs 0.6.0 into the old `Econ Worksheet.app` folder; on the
restart the app renames that folder to `Econ Studio.app` and reopens itself from there
before any window shows. Finder, Launchpad and Spotlight then say Econ Studio.
It leaves the old name alone, and says why in
`~/Library/Logs/hk.econworksheet.desktop/bundle-rename.log`, when renaming would need an
administrator password (a standard, non-admin account), when *Econ Studio* is already
in the same folder, or when run from the `.dmg`. Either name runs the same app on the
same data. To check the draft: on a Mac with 0.5.0 in Applications, update from inside
the app, press Restart now, and expect `/Applications/Econ Studio.app` and no
`Econ Worksheet.app`. A Dock icon usually follows the rename; if it shows a question
mark, drag Econ Studio back into the Dock.

`latest.json` must list six platforms (`darwin-x86_64`, `darwin-aarch64`, `windows-x86_64`, each
also as `-app` / `-nsis`). The three jobs each merge their entry into the draft's copy, so jobs
that finish together can overwrite one another: v0.9.1's draft listed only `darwin-aarch64`. Then
rebuild it from the draft's own `.sig` files (each platform's `signature` is its `.sig` file's text,
`url` its asset under `releases/download/vX.Y.Z/`), check each against the updater `pubkey` in
`src-tauri/tauri.conf.json` (minisign: Ed25519 over the file's BLAKE2b-512), and
`gh release upload vX.Y.Z latest.json --clobber` before publishing.

No `latest.json`, or a missing `.sig`, means the signing secrets were absent — installed
apps will not update. Fix the secrets and re-run the workflow rather than publishing.

Open the `.dmg` on a Mac you have never built on: it should launch with no Gatekeeper
warning. That is the notarisation working.

### The Mac app is opened once (k-1066)

After the build, each Mac job runs `scripts/mac-app-starts.sh`: it mounts the `.dmg`, copies the
app out, opens it, and fails unless a window appears within 90 seconds and is still there 15
seconds later. The files are already in the draft by then, so a failure shows as a **red run**, not
as a missing file (that slice has no `SHA256SUMS`): fix it and ship a new version. It adds about a
minute per Mac job and lives in `release.yml` only, never in `ci.yml` (user u-g3fa).

It proves that the app starts, not that every screen works. A **warning** in the run, "nothing
shows that its page ran", means a possible blank window: open the `.dmg` on a Mac before
publishing. If the first release with this step doesn't show the warning, change it to a failure
in the script. The Windows app isn't opened. Re-running v1.0.1's failed jobs uses the workflow as
tagged, which has no such step.

### Checking a download (build attestations)

Each job also asks GitHub for a **build attestation** of its installers (`actions/attest-build-provenance`,
k-0858, Encrypted cloud PLAN § 8 phase 5): a signed record that the file was built by
`.github/workflows/release.yml` from the tag's commit of this public repository. Anyone can check a
download, with no account of ours:

```sh
gh attestation verify Econ.Studio_1.0.0_aarch64.dmg -R dinomartino/DSE_ECON_Worksheet-editor
```

It exits 0 when the attestation checks out. In a terminal it prints the workflow and the commit; in a
script it prints nothing, so add `--format json` to see them (1.0.0-beta.1 showed `release.yml` at the
tag and its commit for all five installers). The `SHA256SUMS-*.txt` assets list the same files'
SHA-256 for anyone without `gh` (`shasum -a 256 <file>` on a Mac, `Get-FileHash <file>` on
Windows); the names inside them are the build's own (`Econ Studio_<version>_aarch64.dmg`,
`Econ Studio.app.tar.gz` for both Macs), not the dotted asset names, so compare the hash, not the
name. Both steps are `continue-on-error`: a release is never held back by them, so check that
the attestations exist (`gh attestation verify` on one `.dmg` and the `.exe`) before publishing,
and re-run the job if one is missing. A macOS `.dmg` is checked as GitHub uploaded it; the
`.app` inside is notarised separately by Apple.

## First install, for teachers

- **macOS** — open the `.dmg`, drag *Econ Studio* to Applications. Apple Silicon Macs
  take the `aarch64` file, Intel Macs the `x64` one. Someone who still has *Econ Worksheet*
  there from 0.5.0 or earlier can move it to the Bin: both are the same app and share the
  same saved worksheets.
- **Windows** — run the `-setup.exe`. It is unsigned, so SmartScreen shows "Windows
  protected your PC": click **More info** → **Run anyway**.

After that, updates arrive in the app: a bar offers the new version and installs it.

## Rollback

An installed app only ever moves *forward* — the updater will not step down a version.
So a rollback is a **new, higher version** containing the revert:

```bash
git revert <bad commit>
npm version patch && git push --follow-tags origin HEAD:main   # in the release worktree
```

Also unpublish (or delete) the bad release so `latest.json` stops pointing at it, and
delete its tag. Deleting the release alone does not un-install it from anyone's machine.

## Linking from another website

`docs/download-widget.html` is a paste-anywhere block that reads the latest release from
the GitHub API and renders one button per installer, so links never go stale. The
no-script fallback is the release page: `https://github.com/dinomartino/DSE_ECON_Worksheet-editor/releases/latest`.
