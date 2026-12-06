//! One entry in an AI app's config file, edited as text (k-0759, One-click Connect).
//!
//! The file is the teacher's, not ours: every other byte stays where it was. JSON
//! (Claude Desktop, Antigravity) is parsed with borrowed raw values, so each member's span
//! in the original text is known and only the `econ-studio` member is spliced in or out —
//! key order, spacing and the other servers are untouched. TOML (Codex) goes through
//! `toml_edit`, which keeps comments and layout. A file that does not parse is refused,
//! never rewritten.

use serde::de::{Deserializer, MapAccess, Visitor};
use serde::Deserialize;
use serde_json::value::RawValue;
use std::fmt;

/// The entry's name in every client's server list.
pub const SERVER_NAME: &str = "econ-studio";
/// The argument that starts this binary as the bridge (`main.rs`).
pub const ARG: &str = "--mcp";

/// What the file says about our entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Entry {
  /// No `econ-studio` entry.
  Absent,
  /// `econ-studio` launches this command with `--mcp` (or something else: `command` is
  /// `None` when the entry has no string command, `args_ok` false when the args differ).
  Present { command: Option<String>, args_ok: bool },
}

impl Entry {
  pub fn launches(&self, binary: &str) -> bool {
    matches!(self, Entry::Present { command: Some(c), args_ok: true } if c == binary)
  }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unparsable(pub String);

impl fmt::Display for Unparsable {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    f.write_str(&self.0)
  }
}

const BOM: &str = "\u{feff}";

// ---------------------------------------------------------------- JSON

/// An object's members in file order, each value borrowed from the text.
struct Members<'a>(Vec<(String, &'a RawValue)>);

impl<'de: 'a, 'a> Deserialize<'de> for Members<'a> {
  fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
    struct V<'a>(std::marker::PhantomData<&'a ()>);
    impl<'de: 'a, 'a> Visitor<'de> for V<'a> {
      type Value = Members<'a>;
      fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a JSON object")
      }
      fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
        let mut out = Vec::new();
        while let Some((k, v)) = map.next_entry::<String, &'de RawValue>()? {
          out.push((k, v));
        }
        Ok(Members(out))
      }
    }
    d.deserialize_map(V(std::marker::PhantomData))
  }
}

/// Byte range of `part` (a slice of `text`) within `text`.
fn span(text: &str, part: &str) -> (usize, usize) {
  let start = part.as_ptr() as usize - text.as_ptr() as usize;
  (start, start + part.len())
}

/// An object member: its key, and its value's byte range in the whole text.
struct Member {
  key: String,
  start: usize,
  end: usize,
}

/// The members of the object at `text[start..end]` (which must be an object).
fn members(text: &str, start: usize, end: usize) -> Result<Vec<Member>, Unparsable> {
  let Members(list) = serde_json::from_str::<Members>(&text[start..end]).map_err(|e| Unparsable(e.to_string()))?;
  Ok(
    list
      .into_iter()
      .map(|(key, raw)| {
        let (s, e) = span(text, raw.get());
        Member { key, start: s, end: e }
      })
      .collect(),
  )
}

/// The body without a BOM, and the whole object's range in it. Empty text is `{}`.
fn top(text: &str) -> Result<(&str, &str, usize, usize), Unparsable> {
  let (bom, body) = match text.strip_prefix(BOM) {
    Some(rest) => (BOM, rest),
    None => ("", text),
  };
  if body.trim().is_empty() {
    return Ok((bom, body, 0, 0));
  }
  let raw: &RawValue = serde_json::from_str(body).map_err(|e| Unparsable(e.to_string()))?;
  let (s, e) = span(body, raw.get());
  if !raw.get().starts_with('{') {
    return Err(Unparsable("the file is not a JSON object".into()));
  }
  Ok((bom, body, s, e))
}

/// The leading spaces or tabs of the line that holds byte `at`.
fn indent_at(text: &str, at: usize) -> &str {
  let line_start = text[..at].rfind('\n').map_or(0, |i| i + 1);
  let line = &text[line_start..];
  &line[..line.len() - line.trim_start_matches([' ', '\t']).len()]
}

fn json_string(s: &str) -> String {
  serde_json::to_string(s).expect("a string always serializes")
}

/// `{"command": …, "args": ["--mcp"]}`, laid out for a member indented by `indent`
/// (`None` = one line). Written by hand so `command` comes first.
fn entry_text(binary: &str, indent: Option<&str>) -> String {
  match indent {
    None => format!("{{\"command\": {}, \"args\": [\"{ARG}\"]}}", json_string(binary)),
    Some(i) => format!("{{\n{i}  \"command\": {},\n{i}  \"args\": [\"{ARG}\"]\n{i}}}", json_string(binary)),
  }
}

/// A member to add to the object at `text[start..end]`, after its last member (or into
/// an empty one), in the object's own layout.
fn add_member(text: &str, start: usize, end: usize, list: &[Member], key: &str, value: impl Fn(Option<&str>) -> String) -> String {
  let multiline = text[start..end].contains('\n');
  let mut out = String::with_capacity(text.len() + 200);
  match list.last() {
    Some(last) => {
      let pos = last.end;
      out.push_str(&text[..pos]);
      if multiline {
        let ind = indent_at(text, last.start).to_string();
        out.push_str(&format!(",\n{ind}{}: {}", json_string(key), value(Some(&ind))));
      } else {
        out.push_str(&format!(", {}: {}", json_string(key), value(None)));
      }
      out.push_str(&text[pos..]);
    }
    None => {
      // `{` … `}`: replace whatever space is inside.
      let outer = indent_at(text, start).to_string();
      let inner = format!("{outer}  ");
      out.push_str(&text[..start + 1]);
      out.push_str(&format!("\n{inner}{}: {}\n{outer}", json_string(key), value(Some(&inner))));
      out.push_str(&text[end - 1..]);
    }
  }
  out
}

/// Remove member `i` of the object at `text[start..end]`, with its comma.
fn remove_member(text: &str, start: usize, end: usize, list: &[Member], i: usize) -> String {
  if list.len() == 1 {
    return format!("{}{}", &text[..start + 1], &text[end - 1..]);
  }
  if i > 0 {
    return format!("{}{}", &text[..list[i - 1].end], &text[list[i].end..]);
  }
  // The first of several: through the comma and space after it, keeping the space that
  // followed `{` so the next member lands where this one was.
  let after = &text[start + 1..];
  let lead = &after[..after.len() - after.trim_start().len()];
  let comma = text[list[0].end..].find(',').map_or(list[0].end, |c| list[0].end + c + 1);
  let rest = &text[comma..];
  let next = comma + (rest.len() - rest.trim_start().len());
  format!("{}{}{}", &text[..start + 1], lead, &text[next..])
}

fn entry_of(raw: &str) -> Entry {
  let value: serde_json::Value = serde_json::from_str(raw).unwrap_or(serde_json::Value::Null);
  let command = value.get("command").and_then(|c| c.as_str()).map(str::to_owned);
  let args_ok = value.get("args").and_then(|a| a.as_array()).is_some_and(|a| a.len() == 1 && a[0] == ARG);
  Entry::Present { command, args_ok }
}

/// The `mcpServers` member of the top object, if any (the last, as JSON readers take).
fn servers(body: &str, s: usize, e: usize) -> Result<(Vec<Member>, Option<(usize, usize, Vec<Member>)>), Unparsable> {
  let outer = if e > s { members(body, s, e)? } else { Vec::new() };
  let found = outer.iter().rev().find(|m| m.key == "mcpServers");
  let inner = match found {
    Some(m) => {
      if !body[m.start..m.end].starts_with('{') {
        return Err(Unparsable("\"mcpServers\" is not an object".into()));
      }
      Some((m.start, m.end, members(body, m.start, m.end)?))
    }
    None => None,
  };
  Ok((outer, inner))
}

pub fn json_entry(text: &str) -> Result<Entry, Unparsable> {
  let (_, body, s, e) = top(text)?;
  let (_, inner) = servers(body, s, e)?;
  Ok(match inner.and_then(|(_, _, list)| list.into_iter().rev().find(|m| m.key == SERVER_NAME).map(|m| (m.start, m.end))) {
    Some((a, b)) => entry_of(&body[a..b]),
    None => Entry::Absent,
  })
}

/// The text with `mcpServers.econ-studio` launching `binary --mcp`; everything else as it was.
pub fn json_connect(text: &str, binary: &str) -> Result<String, Unparsable> {
  let (bom, body, s, e) = top(text)?;
  if e == s {
    let fresh = format!(
      "{{\n  \"mcpServers\": {{\n    {}: {}\n  }}\n}}\n",
      json_string(SERVER_NAME),
      entry_text(binary, Some("    "))
    );
    return Ok(format!("{bom}{}{fresh}", &body[..body.len() - body.trim_start().len()]));
  }
  let (outer, inner) = servers(body, s, e)?;
  let out = match inner {
    None => add_member(body, s, e, &outer, "mcpServers", |ind| {
      let entry_ind = ind.map(|i| format!("{i}  "));
      match &ind {
        Some(i) => format!(
          "{{\n{i}  {}: {}\n{i}}}",
          json_string(SERVER_NAME),
          entry_text(binary, entry_ind.as_deref())
        ),
        None => format!("{{{}: {}}}", json_string(SERVER_NAME), entry_text(binary, None)),
      }
    }),
    Some((ms, me, list)) => match list.iter().rposition(|m| m.key == SERVER_NAME) {
      Some(i) => {
        let m = &list[i];
        let multiline = body[m.start..m.end].contains('\n') || body[ms..me].contains('\n');
        let ind = indent_at(body, m.start);
        let value = entry_text(binary, multiline.then_some(ind));
        format!("{}{}{}", &body[..m.start], value, &body[m.end..])
      }
      None => add_member(body, ms, me, &list, SERVER_NAME, |ind| entry_text(binary, ind)),
    },
  };
  Ok(format!("{bom}{out}"))
}

/// The text without any `econ-studio` server; `None` when there was none (nothing to write).
pub fn json_disconnect(text: &str) -> Result<Option<String>, Unparsable> {
  let (bom, body, s, e) = top(text)?;
  let mut current = body.to_string();
  let mut changed = false;
  loop {
    let (s2, e2) = if changed { top(&current).map(|(_, _, a, b)| (a, b))? } else { (s, e) };
    let (_, inner) = servers(&current, s2, e2)?;
    let Some((ms, me, list)) = inner else { break };
    let Some(i) = list.iter().position(|m| m.key == SERVER_NAME) else { break };
    current = remove_member(&current, ms, me, &list, i);
    changed = true;
  }
  Ok(changed.then(|| format!("{bom}{current}")))
}

// ---------------------------------------------------------------- TOML

fn toml_doc(text: &str) -> Result<toml_edit::DocumentMut, Unparsable> {
  text.strip_prefix(BOM).unwrap_or(text).parse::<toml_edit::DocumentMut>().map_err(|e| Unparsable(e.to_string()))
}

pub fn toml_entry(text: &str) -> Result<Entry, Unparsable> {
  let doc = toml_doc(text)?;
  let Some(entry) = doc.get("mcp_servers").and_then(|t| t.get(SERVER_NAME)) else {
    return Ok(Entry::Absent);
  };
  let command = entry.get("command").and_then(|c| c.as_str()).map(str::to_owned);
  let args_ok = entry
    .get("args")
    .and_then(|a| a.as_array())
    .is_some_and(|a| a.len() == 1 && a.get(0).and_then(|v| v.as_str()) == Some(ARG));
  Ok(Entry::Present { command, args_ok })
}

/// `[mcp_servers.econ-studio]` with `command` and `args`. Other keys a teacher added to
/// our table (`env`, `startup_timeout_sec`…) are kept.
pub fn toml_connect(text: &str, binary: &str) -> Result<String, Unparsable> {
  let mut doc = toml_doc(text)?;
  let servers = doc.entry("mcp_servers").or_insert_with(|| {
    let mut t = toml_edit::Table::new();
    t.set_implicit(true);
    toml_edit::Item::Table(t)
  });
  let Some(servers) = servers.as_table_like_mut() else {
    return Err(Unparsable("mcp_servers is not a table".into()));
  };
  if servers.get(SERVER_NAME).is_some_and(|e| !e.is_table_like()) {
    servers.remove(SERVER_NAME);
  }
  let entry = servers.entry(SERVER_NAME).or_insert(toml_edit::Item::Table(toml_edit::Table::new()));
  let entry = entry.as_table_like_mut().expect("made a table above");
  entry.insert("command", toml_edit::value(binary));
  let mut args = toml_edit::Array::new();
  args.push(ARG);
  entry.insert("args", toml_edit::value(args));
  let bom = if text.starts_with(BOM) { BOM } else { "" };
  Ok(format!("{bom}{doc}"))
}

pub fn toml_disconnect(text: &str) -> Result<Option<String>, Unparsable> {
  let mut doc = toml_doc(text)?;
  let removed = doc
    .get_mut("mcp_servers")
    .and_then(|t| t.as_table_like_mut())
    .and_then(|t| t.remove(SERVER_NAME))
    .is_some();
  let bom = if text.starts_with(BOM) { BOM } else { "" };
  Ok(removed.then(|| format!("{bom}{doc}")))
}

#[cfg(test)]
mod tests {
  use super::*;

  const MAC: &str = "/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet";
  const WIN: &str = r"C:\Program Files\Econ Studio\econ-worksheet.exe";

  fn reparsed(text: &str) -> serde_json::Value {
    serde_json::from_str(text.strip_prefix(BOM).unwrap_or(text)).unwrap()
  }

  // ---- JSON: golden files

  #[test]
  fn json_adds_beside_other_servers_keeping_every_other_byte() {
    let before = r#"{
  "preferences": {"theme": "dark"},
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Desktop"]
    }
  },
  "zeta": 1
}
"#;
    let after = json_connect(before, MAC).unwrap();
    assert_eq!(
      after,
      r#"{
  "preferences": {"theme": "dark"},
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Desktop"]
    },
    "econ-studio": {
      "command": "/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet",
      "args": ["--mcp"]
    }
  },
  "zeta": 1
}
"#
    );
    assert!(json_entry(&after).unwrap().launches(MAC));
    // Disconnect gives back the very same bytes.
    assert_eq!(json_disconnect(&after).unwrap().as_deref(), Some(before));
  }

  #[test]
  fn json_without_mcp_servers_gets_one_at_the_end() {
    let before = "{\n  \"globalShortcut\": \"\",\n  \"preferences\": {\n    \"menuBarEnabled\": false\n  }\n}";
    let after = json_connect(before, MAC).unwrap();
    assert_eq!(
      after,
      "{\n  \"globalShortcut\": \"\",\n  \"preferences\": {\n    \"menuBarEnabled\": false\n  },\n  \"mcpServers\": {\n    \"econ-studio\": {\n      \"command\": \"/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet\",\n      \"args\": [\"--mcp\"]\n    }\n  }\n}"
    );
    // Removing ours leaves an empty list, which every client reads as no servers.
    let back = json_disconnect(&after).unwrap().unwrap();
    assert_eq!(reparsed(&back)["preferences"]["menuBarEnabled"], false);
    assert_eq!(reparsed(&back)["mcpServers"], serde_json::json!({}));
  }

  #[test]
  fn json_missing_or_empty_file_becomes_just_our_entry() {
    for before in ["", "\n", "{}", "{ }\n"] {
      let after = json_connect(before, MAC).unwrap();
      assert_eq!(reparsed(&after)["mcpServers"]["econ-studio"]["command"], MAC, "from {before:?}");
      assert!(json_entry(&after).unwrap().launches(MAC));
    }
    assert_eq!(
      json_connect("", MAC).unwrap(),
      "{\n  \"mcpServers\": {\n    \"econ-studio\": {\n      \"command\": \"/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet\",\n      \"args\": [\"--mcp\"]\n    }\n  }\n}\n"
    );
  }

  #[test]
  fn json_empty_server_list_is_filled_in_place() {
    let after = json_connect("{\n  \"mcpServers\": {}\n}\n", MAC).unwrap();
    assert_eq!(
      after,
      "{\n  \"mcpServers\": {\n    \"econ-studio\": {\n      \"command\": \"/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet\",\n      \"args\": [\"--mcp\"]\n    }\n  }\n}\n"
    );
  }

  #[test]
  fn json_replaces_an_old_entry_of_ours_in_place() {
    let before = "{\n  \"mcpServers\": {\n    \"econ-studio\": {\n      \"command\": \"/Volumes/Econ Studio/old\",\n      \"args\": [\"--mcp\"],\n      \"env\": {}\n    },\n    \"other\": {\"command\": \"x\"}\n  }\n}\n";
    assert_eq!(
      json_entry(before).unwrap(),
      Entry::Present { command: Some("/Volumes/Econ Studio/old".into()), args_ok: true }
    );
    let after = json_connect(before, MAC).unwrap();
    assert_eq!(
      after,
      "{\n  \"mcpServers\": {\n    \"econ-studio\": {\n      \"command\": \"/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet\",\n      \"args\": [\"--mcp\"]\n    },\n    \"other\": {\"command\": \"x\"}\n  }\n}\n"
    );
  }

  #[test]
  fn json_windows_path_is_escaped_and_reads_back() {
    let after = json_connect("{}", WIN).unwrap();
    assert!(after.contains(r#""command": "C:\\Program Files\\Econ Studio\\econ-worksheet.exe""#), "{after}");
    assert!(json_entry(&after).unwrap().launches(WIN));
  }

  #[test]
  fn json_one_line_file_stays_one_line_style() {
    let before = r#"{"mcpServers":{"a":{"command":"a"}},"b":true}"#;
    let after = json_connect(before, MAC).unwrap();
    assert_eq!(
      after,
      r#"{"mcpServers":{"a":{"command":"a"}, "econ-studio": {"command": "/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet", "args": ["--mcp"]}},"b":true}"#
    );
    assert_eq!(json_disconnect(&after).unwrap().as_deref(), Some(before));
  }

  #[test]
  fn json_removes_ours_first_middle_or_only() {
    let first = "{\"mcpServers\": {\n  \"econ-studio\": {\"command\": \"x\"},\n  \"b\": {\"command\": \"b\"}\n}}";
    let out = json_disconnect(first).unwrap().unwrap();
    assert_eq!(out, "{\"mcpServers\": {\n  \"b\": {\"command\": \"b\"}\n}}");
    let only = "{\"mcpServers\": {\"econ-studio\": {\"command\": \"x\"}}, \"k\": 2}";
    assert_eq!(json_disconnect(only).unwrap().unwrap(), "{\"mcpServers\": {}, \"k\": 2}");
    // Two copies (a hand edit): both go.
    let twice = "{\"mcpServers\": {\"econ-studio\": {}, \"a\": {}, \"econ-studio\": {}}}";
    assert_eq!(json_disconnect(twice).unwrap().unwrap(), "{\"mcpServers\": {\"a\": {}}}");
    assert_eq!(json_disconnect("{\"mcpServers\": {\"a\": {}}}").unwrap(), None);
    assert_eq!(json_disconnect("").unwrap(), None);
  }

  #[test]
  fn json_keeps_a_byte_order_mark() {
    let before = format!("{BOM}{{\"a\": 1}}");
    let after = json_connect(&before, MAC).unwrap();
    assert!(after.starts_with(BOM));
    assert_eq!(reparsed(&after)["a"], 1);
    assert_eq!(json_disconnect(&after).unwrap().unwrap(), format!("{BOM}{{\"a\": 1, \"mcpServers\": {{}}}}"));
  }

  #[test]
  fn json_refuses_what_it_cannot_parse() {
    for bad in [
      "{\"mcpServers\": {,}}",
      "{\"a\": 1,}",
      "// comment\n{}",
      "[1, 2]",
      "{\"mcpServers\": [\"x\"]}",
      "{\"a\": 1} trailing",
      "\"text\"",
    ] {
      assert!(json_connect(bad, MAC).is_err(), "connect accepted {bad:?}");
      assert!(json_disconnect(bad).is_err(), "disconnect accepted {bad:?}");
      assert!(json_entry(bad).is_err(), "entry accepted {bad:?}");
    }
  }

  #[test]
  fn json_entry_reads_a_foreign_or_odd_entry() {
    assert_eq!(json_entry("{\"mcpServers\": {\"a\": {}}}").unwrap(), Entry::Absent);
    assert_eq!(
      json_entry("{\"mcpServers\": {\"econ-studio\": {\"command\": \"x\", \"args\": []}}}").unwrap(),
      Entry::Present { command: Some("x".into()), args_ok: false }
    );
    assert_eq!(
      json_entry("{\"mcpServers\": {\"econ-studio\": 5}}").unwrap(),
      Entry::Present { command: None, args_ok: false }
    );
  }

  #[test]
  fn json_keys_with_escapes_and_unicode_survive() {
    let before = "{\n  \"名\\\"字\": \"老師 ✓\",\n  \"mcpServers\": {\n    \"x\\ny\": {\"command\": \"é\"}\n  }\n}";
    let after = json_connect(before, MAC).unwrap();
    assert!(after.starts_with("{\n  \"名\\\"字\": \"老師 ✓\",\n  \"mcpServers\": {\n    \"x\\ny\": {\"command\": \"é\"},\n    \"econ-studio\": {"));
    assert_eq!(json_disconnect(&after).unwrap().as_deref(), Some(before));
  }

  // ---- TOML

  #[test]
  fn toml_adds_a_table_keeping_comments_and_other_servers() {
    let before = "# my Codex settings\nmodel = \"gpt-5.5\"  # fast\n\n[mcp_servers.docs]\ncommand = \"npx\"\nargs = [\"-y\", \"docs-mcp\"]\n\n[profiles.home]\nmodel = \"o4\"\n";
    let after = toml_connect(before, MAC).unwrap();
    // Placed beside the other server, before the next table.
    assert_eq!(
      after,
      "# my Codex settings\nmodel = \"gpt-5.5\"  # fast\n\n[mcp_servers.docs]\ncommand = \"npx\"\nargs = [\"-y\", \"docs-mcp\"]\n\n[mcp_servers.econ-studio]\ncommand = \"/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet\"\nargs = [\"--mcp\"]\n\n[profiles.home]\nmodel = \"o4\"\n"
    );
    assert!(toml_entry(&after).unwrap().launches(MAC));
    assert_eq!(toml_disconnect(&after).unwrap().as_deref(), Some(before));
  }

  #[test]
  fn toml_empty_file_and_windows_path() {
    let after = toml_connect("", WIN).unwrap();
    assert_eq!(
      after,
      "[mcp_servers.econ-studio]\ncommand = 'C:\\Program Files\\Econ Studio\\econ-worksheet.exe'\nargs = [\"--mcp\"]\n"
    );
    assert!(toml_entry(&after).unwrap().launches(WIN));
    let back = toml_disconnect(&after).unwrap().unwrap();
    assert_eq!(toml_entry(&back).unwrap(), Entry::Absent);
    assert!(back.trim().is_empty(), "{back:?}");
  }

  #[test]
  fn toml_updates_ours_keeping_extra_keys() {
    let before = "[mcp_servers.econ-studio]\ncommand = \"/old/path\"\nargs = [\"--mcp\"]\nstartup_timeout_sec = 30\n";
    let after = toml_connect(before, MAC).unwrap();
    assert_eq!(
      after,
      "[mcp_servers.econ-studio]\ncommand = \"/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet\"\nargs = [\"--mcp\"]\nstartup_timeout_sec = 30\n"
    );
  }

  #[test]
  fn toml_inline_server_table_is_edited_inline() {
    let before = "mcp_servers = { other = { command = \"o\" } }\n";
    let after = toml_connect(before, MAC).unwrap();
    assert!(toml_entry(&after).unwrap().launches(MAC), "{after}");
    let back = toml_disconnect(&after).unwrap().unwrap();
    assert_eq!(toml_entry(&back).unwrap(), Entry::Absent);
    assert!(back.contains("other"), "{back}");
  }

  #[test]
  fn toml_refuses_what_it_cannot_parse() {
    for bad in ["model = ", "[mcp_servers\ncommand = 1", "mcp_servers = 3\n", "a = 1\na = 2\n"] {
      let connect = toml_connect(bad, MAC);
      assert!(connect.is_err(), "connect accepted {bad:?}: {connect:?}");
    }
    assert!(toml_disconnect("model = ").is_err());
    assert!(toml_entry("[x").is_err());
  }
}
