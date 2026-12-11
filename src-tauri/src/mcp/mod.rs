//! Let the teacher's own AI app use Econ Studio (k-0759, `docs/design/local-mcp.md`).
//!
//! The AI client (Claude Desktop, Claude Code, Antigravity, Codex) launches this binary with
//! `--mcp`: [`bridge`] speaks MCP over stdin/stdout and passes each tool call to the running
//! app over a local channel only this user can open — a Unix socket in a 0700 folder, or a
//! named pipe on Windows. No TCP port, not even loopback. The app side is [`relay`]: it checks
//! the per-session token and hands each message to the window, where the tools run
//! (`src/mcp/`). Rust only carries lines; every rule about the document lives in TypeScript.
//! While the switch is on, a call that finds the app closed starts it ([`presence`]).

pub mod bridge;
pub mod commands;
pub mod config;
pub mod connect;
pub mod line;
pub mod paths;
pub mod presence;
pub mod relay;
