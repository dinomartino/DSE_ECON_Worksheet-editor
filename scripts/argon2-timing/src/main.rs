//! Times Argon2id at esv1's settings with the app's own code (k-0814).
//!
//! `cargo run --release` in this folder. It measures, it decides nothing: the default stays
//! provisional (spec § 4.3) until the user picks it from these numbers.
//!
//! For each setting: one warm-up hash, then `--runs` timed hashes (default 3); prints the
//! fastest and the median, and the process's peak memory after that setting.

#[path = "../../../src-tauri/src/vault/mod.rs"]
#[allow(dead_code, unused_imports)]
mod vault;

use std::time::{Duration, Instant};
use vault::password::{argon2id, KdfSettings, DEFAULT_SETTINGS};

const ROWS: &[(&str, u32, u32, u32)] = &[
    ("floor (refused below)", 65_536, 3, 4),
    ("", 131_072, 3, 4),
    ("provisional default", 262_144, 3, 4),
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

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let runs: usize = args.iter().position(|a| a == "--runs").and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(3);
    let quick = args.iter().any(|a| a == "--quick");
    assert!(cfg!(not(debug_assertions)), "build with --release: unoptimised timings mean nothing");

    println!("esv1 Argon2id timing (Rust, the app's vault code; argon2 0.6.0 with threads)");
    println!("OS {} / {}, {} logical CPUs, {runs} timed runs each", std::env::consts::OS, std::env::consts::ARCH,
        std::thread::available_parallelism().map_or(0, |n| n.get()));
    println!("Provisional default in the code: {} MiB, t={}, p={}", DEFAULT_SETTINGS.memory_kib / 1024, DEFAULT_SETTINGS.passes, DEFAULT_SETTINGS.lanes);
    println!();
    println!("| memory | passes | lanes | fastest | median | peak memory | note |");
    println!("|---|---|---|---|---|---|---|");
    let password = b"correct horse battery staple 2026";
    let salt = [0x5au8; 48]; // vault id ‖ 32-byte salt
    for &(note, m, t, p) in ROWS {
        if quick && m > 262_144 {
            continue;
        }
        let s = KdfSettings { memory_kib: m, passes: t, lanes: p };
        if let Err(e) = argon2id(password, &salt, s, None, None) {
            println!("| {} MiB | {t} | {p} | failed: {e} | | | {note} |", m / 1024);
            continue;
        }
        let mut times: Vec<Duration> = (0..runs)
            .map(|_| {
                let t0 = Instant::now();
                argon2id(password, &salt, s, None, None).expect("argon2id");
                t0.elapsed()
            })
            .collect();
        times.sort();
        println!("| {} MiB | {t} | {p} | {} | {} | {:.0} MiB | {note} |", m / 1024, secs(times[0]), secs(times[times.len() / 2]), peak_mib());
    }
    println!();
    println!("Peak memory is the whole process's highest so far, so it only grows down the table.");
}
