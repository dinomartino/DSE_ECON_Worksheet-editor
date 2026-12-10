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

Rerun with one fresh process per setting (the tools since the Mac run below): the same times, and
peaks of 67 / 131 / 259 / 259 / 515 / 515 / 1027 MiB (Rust) and the setting + about 32 MiB
(Python, which loads the interpreter and argon2-cffi).

## The user's Mac, 2026-12-10 (u-rtot)

macOS, Apple silicon (aarch64), 10 logical CPUs; Rust tool, 3 timed runs each (median). A fast
recent Mac, not the slowest computer teachers use.

| memory | passes | lanes | Rust (app code) | peak memory as printed | that setting alone |
|---|---|---|---|---|---|
| 64 MiB | 3 | 4 | 0.02 s | 66 MiB | 66 MiB |
| 128 MiB | 3 | 4 | 0.05 s | 195 MiB | about 130 MiB |
| **256 MiB** | **3** | **4** | **0.10 s** | **451 MiB** | about 258 MiB |
| 256 MiB | 3 | 1 | 0.29 s | 451 MiB | about 258 MiB |
| 512 MiB | 3 | 4 | 0.20 s | 963 MiB | about 514 MiB |
| 512 MiB | 4 | 4 | 0.26 s | 963 MiB | about 514 MiB |
| 1 GiB | 5 | 4 | 0.65 s | 1987 MiB | about 1026 MiB |

Four lanes on threads are 2.9× faster than one here. The time grows exactly with memory × passes
(7.5–7.7 GiB of Argon2 work per second on every 4-lane row).

**Why the printed peaks are about twice the setting: the tool, not the app.** That run measured
every setting in one process and printed the process's highest resident memory so far. Each
printed peak is the sum of the new size and every smaller size before it: 195 ≈ 66 + 128,
451 ≈ 195 + 256, 963 ≈ 451 + 512, 1987 ≈ 963 + 1024. A row that repeats a size doesn't grow
(256 MiB at 1 lane stays 451, 512 MiB at 4 passes stays 963), and neither do the four hashes
within a row. So the app's vault code holds **one** buffer per hash and frees it: the very first
row, 66 MiB for 64 MiB, is the only one measured clean, and two buffers would have shown about
130 MiB there. What adds up is the macOS allocator: a freed large block is kept for reuse and
stays counted in the process's resident memory until macOS needs it back. A request of the same
size reuses it, and a larger one gets a new block beside it. Linux hands such blocks straight back,
which is why Zo's one-process run showed the setting alone.

- Not a bug in our code, and nothing to fix in `src-tauri/src/vault/password.rs`. The kept block is
  free memory that macOS takes back under pressure. The app hashes with one setting per wrap, so a
  set-up computer reuses one block. Two sizes meet only when the password is changed to new settings,
  briefly. Handing the block back by hand would mean OS-specific memory calls in crypto code, for
  no real gain.
- Fixed in the tools: each setting now runs in a fresh process (`--one`, both tools), so a Mac rerun
  prints the setting alone. "That setting alone" above is the setting + 2 MiB (the 64 MiB row's
  overhead), pending such a rerun.

## Estimates for slower computers

Not measured: no older Intel Mac or low-end Windows laptop has run the tools yet. How these are
estimated:

1. Argon2id's work is memory × passes (the default: 256 MiB × 3 = 0.75 GiB), and its time grows in
   step with it (both tables above).
2. One lane on the user's Mac does 0.75 GiB in 0.29 s, about 2.6 GiB/s (Zo: 1.9 GiB/s).
3. Per core, an older chip is slower by its single-core gap to this Mac in public benchmarks.
   - A 2015–2017 Intel MacBook (dual-core i5 with hyper-threading) is about ⅓ as fast. Its 4 lanes
     on 2 cores give about 1.7×, so about 1.5 GiB/s in all.
   - A low-end Windows laptop (dual-core Celeron/Pentium Silver class, 4 GB) is about ⅕ as fast,
     ×2 cores, so about 0.9 GiB/s.
   - Argon2 is partly limited by memory speed, which narrows such gaps a little.
4. Time = work ÷ that speed. Read each as ±50 %; on battery or a power-saving plan, a cheap laptop
   can take up to twice as long.

| setting | user's Mac (measured) | older Intel MacBook (est.) | low-end Windows laptop (est.) |
|---|---|---|---|
| 128 MiB, 3 passes | 0.05 s | about 0.25 s | about 0.4 s |
| **256 MiB, 3 passes** | **0.10 s** | **about 0.5 s** | **about 0.8 s** |
| 512 MiB, 4 passes | 0.26 s | about 1.3 s | about 2–3 s |
| 1 GiB, 5 passes (ceiling memory) | 0.65 s | about 3 s | about 5–6 s, if 1 GiB is free |

A Windows run (steps below) replaces the last column with a measurement. A 4-core budget chip
(Intel N100 class) would land between the two estimated columns.

## Options for the default (the user picks; § 4.3 and `DEFAULT_SETTINGS` change only then)

The wait comes only when the password is typed: setting up a computer, the 30-day "Check you still
remember it", and changing the password. A set-up computer keeps its key in the keychain and doesn't
hash at launch, unless "Ask for my password when the app opens" is on (shared computers, PLAN § 3.1).

1. **Keep 256 MiB, 3 passes, 4 lanes** (the provisional default). About 0.5 s on an older Intel
   MacBook and about 1 s on a cheap Windows laptop, well inside the one-second aim. 256 MiB is easy
   to spare on a 4 GB laptop.
2. **512 MiB, 4 passes, 4 lanes.** Each password guess costs an attacker about 2.7× more. But about
   1.3 s on an older Intel MacBook and 2–3 s on a cheap Windows laptop, and it needs 512 MiB free,
   which is tight on a 4 GB laptop with a browser open.
3. **128 MiB, 3 passes, 4 lanes.** Twice as quick, but half the cost to an attacker. Worth it only
   if a real Windows run shows the default taking over about 2 s.

A one-off Windows run (steps below) would turn the cheap-laptop estimate into a measurement before
the choice is frozen.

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
