//! Times Argon2id at esv1's settings with the app's own code (k-0814).
//!
//! `cargo run --release` in this folder. It measures, it decides nothing: the default (spec § 4.3)
//! was frozen from these numbers on 2026-12-10 (u-q6g4).
//!
//! Each setting runs in a fresh child process of this program (`--one`): one warm-up hash, then
//! `--runs` timed hashes (default 3); it prints the fastest, the median and that process's peak
//! memory. A fresh process per setting matters on macOS, where a freed large block stays counted in
//! the process's resident memory until the system needs it back: the first Mac run (2026-12-10)
//! measured every setting in one process and its peaks added up down the table (451 MiB for
//! 256 MiB = 64 + 128 + 256 + a few), though each hash holds one buffer.

#[path = "../../../src-tauri/src/vault/mod.rs"]
#[allow(dead_code, unused_imports)]
mod vault;

use std::process::Command;
use std::time::{Duration, Instant};
use vault::password::{argon2id, KdfSettings, DEFAULT_SETTINGS};

const ROWS: &[(&str, u32, u32, u32)] = &[
    ("floor (refused below)", 65_536, 3, 4),
    ("", 131_072, 3, 4),
    ("the default (frozen)", 262_144, 3, 4),
    ("default, 1 lane", 262_144, 3, 1),
    ("", 524_288, 3, 4),
    ("", 524_288, 4, 4),
    ("ceiling memory, t=5 (RFC 9106 § 7.2)", 1_048_576, 5, 4),
];

#[cfg(unix)]
fn peak_mib() -> f64 {
    let mut u: libc::rusage = unsafe { std::mem::zeroed() };
    unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut u) };
    let raw = u.ru_maxrss as f64;
    // ru_maxrss is bytes on macOS, KiB on Linux.
    if cfg!(target_os = "macos") { raw / 1_048_576.0 } else { raw / 1024.0 }
}

#[cfg(windows)]
fn peak_mib() -> f64 {
    use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    let mut c: PROCESS_MEMORY_COUNTERS = unsafe { std::mem::zeroed() };
    c.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
    unsafe { GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb) };
    c.PeakWorkingSetSize as f64 / 1_048_576.0
}

fn secs(d: Duration) -> String {
    format!("{:.2} s", d.as_secs_f64())
}

/// One setting, in this process: the row of the table.
fn one(m: u32, t: u32, p: u32, runs: usize, note: &str) -> String {
    let password = b"correct horse battery staple 2026";
    let salt = [0x5au8; 48]; // vault id ‖ 32-byte salt
    let s = KdfSettings { memory_kib: m, passes: t, lanes: p };
    if let Err(e) = argon2id(password, &salt, s, None, None) {
        return format!("| {} MiB | {t} | {p} | failed: {e} | | | {note} |", m / 1024);
    }
    let mut times: Vec<Duration> = (0..runs)
        .map(|_| {
            let t0 = Instant::now();
            argon2id(password, &salt, s, None, None).expect("argon2id");
            t0.elapsed()
        })
        .collect();
    times.sort();
    format!("| {} MiB | {t} | {p} | {} | {} | {:.0} MiB | {note} |", m / 1024, secs(times[0]), secs(times[times.len() / 2]), peak_mib())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let runs: usize = args.iter().position(|a| a == "--runs").and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(3);
    let quick = args.iter().any(|a| a == "--quick");
    assert!(cfg!(not(debug_assertions)), "build with --release: unoptimised timings mean nothing");

    // Child: `--one ROW` measures row ROW of the table and prints it.
    if let Some(i) = args.iter().position(|a| a == "--one") {
        let row: usize = args.get(i + 1).and_then(|v| v.parse().ok()).expect("--one ROW");
        let (note, m, t, p) = ROWS[row];
        println!("{}", one(m, t, p, runs, note));
        return;
    }

    println!("esv1 Argon2id timing (Rust, the app's vault code; argon2 0.6.0 with threads)");
    println!("OS {} / {}, {} logical CPUs, {runs} timed runs each", std::env::consts::OS, std::env::consts::ARCH,
        std::thread::available_parallelism().map_or(0, |n| n.get()));
    println!("Default in the code (frozen, spec § 4.3): {} MiB, t={}, p={}", DEFAULT_SETTINGS.memory_kib / 1024, DEFAULT_SETTINGS.passes, DEFAULT_SETTINGS.lanes);
    println!();
    println!("| memory | passes | lanes | fastest | median | peak memory | note |");
    println!("|---|---|---|---|---|---|---|");
    let me = std::env::current_exe().expect("this program's path");
    for (row, &(note, m, t, p)) in ROWS.iter().enumerate() {
        if quick && m > 262_144 {
            continue;
        }
        let out = Command::new(&me).args(["--one", &row.to_string(), "--runs", &runs.to_string()]).output();
        match out {
            Ok(o) if o.status.success() => print!("{}", String::from_utf8_lossy(&o.stdout)),
            Ok(o) => println!("| {} MiB | {t} | {p} | failed: the process ended ({}) | | | {note} |", m / 1024, o.status),
            Err(e) => println!("| {} MiB | {t} | {p} | failed: could not start ({e}) | | | {note} |", m / 1024),
        }
    }
    println!();
    println!("Each row ran in a fresh process; its peak memory is that process's highest (the setting plus the program, a few MiB).");
}
