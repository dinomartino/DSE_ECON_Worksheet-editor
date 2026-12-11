// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  // An AI client launched us as its MCP server (k-0759): stdio only, no window, no update
  // check, no bundle rename. Checked before anything else runs.
  if std::env::args_os().nth(1).is_some_and(|a| a == "--mcp") {
    std::process::exit(app_lib::mcp::bridge::main());
  }
  app_lib::run();
}
