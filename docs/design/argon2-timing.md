# Argon2id timing for the Cloud storage password (k-0814)

The spec (`docs/design/encrypted-cloud.md` § 4.3) leaves the **default** Argon2id settings for new
password wraps provisional (256 MiB, 3 passes, 4 lanes) until they are measured on the slowest
computers teachers use, aiming at about one second. The floor (64 MiB, 3 passes) and the ceiling
(1 GiB, 16 passes, 1–16 lanes) are fixed and don't move. These tools only **measure**; the user
picks the default from the numbers, and that choice is a spec edit of § 4.3 plus
`DEFAULT_SETTINGS` in `src-tauri/src/vault/password.rs`.

Two tools print the same table:

| Tool | Times | Use on |
|---|---|---|
| `scripts/argon2-timing/` (Rust, `cargo run --release`) | the app's own code (`src-tauri/src/vault`, argon2 0.6.0, lanes on threads) | the Mac (or anything with Rust) |
| `scripts/argon2-timing.py` (Python + argon2-cffi) | the reference C Argon2, lanes on threads | the Windows laptop (no compiler needed) |

On Zo both were run back to back; the C reference was within about 30 % of the app's Rust code,
usually a little faster, so the Python numbers stand in for the app's, slightly on the fast side.

## Zo, 2026-12-10 (a server: far faster than a school laptop)

Linux x86_64 under gVisor, 4 logical CPUs, 3 timed runs each (median).

| memory | passes | lanes | Rust (app code) | Python (C reference) | peak memory (Rust) |
|---|---|---|---|---|---|
| 64 MiB | 3 | 4 | 0.04 s | 0.04 s | 67 MiB |
| 128 MiB | 3 | 4 | 0.09 s | 0.07 s | 131 MiB |
| **256 MiB** | **3** | **4** | **0.18 s** | **0.14 s** | **259 MiB** |
| 256 MiB | 3 | 1 | 0.39 s | 0.44 s | 259 MiB |
| 512 MiB | 3 | 4 | 0.37 s | 0.32 s | 515 MiB |
| 512 MiB | 4 | 4 | 0.55 s | 0.36 s | 515 MiB |
| 1 GiB | 5 | 4 | 0.99 s | 1.00 s | 1027 MiB |

Memory is the setting plus a few MiB, as expected: Argon2id holds its whole memory at once. Four
lanes on threads are about 2.2× faster than one lane here. For a future web build: the TypeScript
mirror's `@noble/hashes` Argon2id is single-threaded JavaScript, about 0.35 s at 64 MiB on Zo
(about 1.4 s at 256 MiB).

## On the slowest Mac

1. Plug the Mac into power, quit other apps, open **Terminal**.
2. Go to your copy of the editor and update it:
   ```sh
   cd ~/path/to/DSE_ECON_Worksheet-editor     # where you run `npm run dev`
   git checkout develop && git pull
   ```
3. Check for Rust: `cargo --version`. If it says "command not found", install it (official
   installer, about 2 minutes), then open a new Terminal window:
   ```sh
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
   ```
4. Run it (the first run compiles for about a minute, then the table takes about a minute more;
   longer on an old Mac):
   ```sh
   cd scripts/argon2-timing
   cargo run --release
   ```
5. Optional: unplug the power and run `cargo run --release` again (on battery some Macs slow down).
6. Send back the whole output, plus the Mac's model and memory (Apple menu → About This Mac), and
   whether it was on power or battery.

No Rust and don't want it? `python3 -m pip install --user argon2-cffi`, then
`python3 scripts/argon2-timing.py` from the editor folder gives the same table.

## On a Windows laptop

1. Plug it into power, close other apps.
2. Install Python if it isn't there: open **Microsoft Store**, search "Python 3.13", Install (or
   python.org → Downloads, and tick **Add python.exe to PATH** in the installer).
3. Open **PowerShell** (Start → type "PowerShell") and paste these three lines:
   ```powershell
   py -m pip install argon2-cffi
   Invoke-WebRequest -Uri https://raw.githubusercontent.com/dinomartino/DSE_ECON_Worksheet-editor/develop/scripts/argon2-timing.py -OutFile argon2-timing.py
   py argon2-timing.py
   ```
   (If `py` isn't found, use `python` instead.) It takes one to a few minutes.
4. Optional: unplug and run `py argon2-timing.py` again.
5. Send back the whole output, plus the laptop's model, processor and memory (Settings → System →
   About), and power or battery.

If a 1 GiB row says "failed", that laptop couldn't spare 1 GiB: worth knowing, since 1 GiB is the
ceiling a hostile server could ask for (§ 4.3).

## Reading the numbers

The spec aims at about one second on the slowest computer, for the median of `lanes = 4`. Rules
that stay whatever is picked: memory at least 64 MiB with at least 3 passes (the floor), and RFC
9106 § 7.2's passes `t > log₂(m × 1024) − 26`, so 256 MiB needs t ≥ 3, 512 MiB t ≥ 4, 1 GiB t ≥ 5.
More memory costs an attacker more than more passes for the same wait, so if the slow laptop has
time to spare, raise memory before passes, and keep it well under what a 4 GB laptop can give
(the app and the browser engine are running too).
