#!/usr/bin/env python3
"""Argon2id timing for Encrypted cloud's password settings (k-0814; spec
docs/design/encrypted-cloud.md § 4.3), for computers without Rust (a Windows laptop).

It times the reference C implementation of Argon2 through argon2-cffi, which, like the
app, computes the 4 lanes on threads. On Zo it came within about 30 % of the app's Rust
code, usually a little faster (scripts/argon2-timing/, docs/design/argon2-timing.md), so its
numbers stand in for the app's, slightly on the fast side. It measures, it decides nothing: the default stays provisional until the user picks it.

    python -m pip install argon2-cffi
    python scripts/argon2-timing.py            (add --runs 5 for more runs, --quick for ≤ 256 MiB)

Prints the same table as the Rust tool. Standard library + argon2-cffi only.
"""
import argparse
import os
import platform
import sys
import time

try:
    from argon2.low_level import Type, hash_secret_raw
except ImportError:
    sys.exit("argon2-cffi is missing: run  python -m pip install argon2-cffi  and try again")

ROWS = [
    ("floor (refused below)", 65_536, 3, 4),
    ("", 131_072, 3, 4),
    ("provisional default", 262_144, 3, 4),
    ("default, 1 lane", 262_144, 3, 1),
    ("", 524_288, 3, 4),
    ("", 524_288, 4, 4),
    ("ceiling memory, t=5 (RFC 9106 § 7.2)", 1_048_576, 5, 4),
]


def peak_mib():
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class PMC(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
        c = PMC()
        c.cb = ctypes.sizeof(PMC)
        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = wintypes.HANDLE
        ctypes.windll.psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(c), c.cb)
        return c.PeakWorkingSetSize / 1048576
    import resource
    raw = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return raw / 1048576 if sys.platform == "darwin" else raw / 1024


def one(m, t, p):
    t0 = time.perf_counter()
    hash_secret_raw(b"correct horse battery staple 2026", b"\x5a" * 48, time_cost=t, memory_cost=m,
                    parallelism=p, hash_len=32, type=Type.ID, version=19)
    return time.perf_counter() - t0


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--quick", action="store_true", help="only settings up to 256 MiB")
    a = ap.parse_args()
    from importlib.metadata import version
    print(f"esv1 Argon2id timing (Python {platform.python_version()}, argon2-cffi {version('argon2-cffi')}, reference C with threads)")
    print(f"OS {platform.system()} {platform.release()} / {platform.machine()}, {os.cpu_count()} logical CPUs, {a.runs} timed runs each")
    print()
    print("| memory | passes | lanes | fastest | median | peak memory | note |")
    print("|---|---|---|---|---|---|---|")
    for note, m, t, p in ROWS:
        if a.quick and m > 262_144:
            continue
        try:
            one(m, t, p)  # warm-up
        except Exception as e:  # noqa: BLE001 - a laptop without 1 GiB free: report, keep going
            print(f"| {m // 1024} MiB | {t} | {p} | failed: {e} | | | {note} |")
            continue
        times = sorted(one(m, t, p) for _ in range(a.runs))
        print(f"| {m // 1024} MiB | {t} | {p} | {times[0]:.2f} s | {times[len(times) // 2]:.2f} s | {peak_mib():.0f} MiB | {note} |")
    print()
    print("Peak memory is the whole process's highest so far, so it only grows down the table.")


if __name__ == "__main__":
    main()
