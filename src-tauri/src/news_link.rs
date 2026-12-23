//! Reads one news page the teacher named (k-1028, DRQ from news), from the teacher's own
//! computer. One command:
//!
//! - `news_read_link`, `{ url }` → `{ finalUrl, contentType, body }`, the page's bytes in base64.
//!   The page decodes them and picks the article out (`src/news/article.ts`); nothing is written
//!   to disk here or there.
//!
//! The guards (plan k-0830 § 3, as `dse-reels` `reels news` has them):
//! - one GET of that page, following at most 5 redirects; never asked again, never under another name;
//! - http and https on their own ports, no user name or password in the link;
//! - public addresses only. The host is looked up here, every address it has must be public, and
//!   the connection goes to those very addresses, so a second lookup can't swap in another. The
//!   same is done again for every redirect. No proxy, which would do its own lookup;
//! - at most 4 MB and 20 seconds, look-ups and redirects included;
//! - no cookies, no logins, our own User-Agent.
//!
//! Errors are strings `<kind>: <detail>`: `badLink`, `notPublic`, `notFound` (no such site),
//! `refused` (a status: a login, a paywall, a bot wall), `missing` (no such page), `redirects`,
//! `notPage`, `tooBig`, `timeout`, `unreachable`.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

use base64::Engine as _;
use reqwest::{header, redirect, Client, Url};
use serde::Serialize;

const MAX_BYTES: usize = 4_000_000;
const MAX_REDIRECTS: usize = 5;
const TIMEOUT: Duration = Duration::from_secs(20);
/// Says what this is, and nothing about the teacher.
const USER_AGENT: &str = concat!("EconStudio/", env!("CARGO_PKG_VERSION"), " (one page, opened by a teacher)");

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewsPage {
  final_url: String,
  content_type: String,
  body: String,
}

/// What may be reached. The app only ever uses `Rules::default()`; the tests' own server is on loopback.
struct Rules {
  allowed: fn(IpAddr) -> bool,
  any_port: bool,
  max_bytes: usize,
  timeout: Duration,
}

impl Default for Rules {
  fn default() -> Self {
    Self { allowed: is_public, any_port: false, max_bytes: MAX_BYTES, timeout: TIMEOUT }
  }
}

#[tauri::command]
pub async fn news_read_link(url: String) -> Result<NewsPage, String> {
  read(&url, &Rules::default()).await
}

async fn read(url: &str, rules: &Rules) -> Result<NewsPage, String> {
  match tokio::time::timeout(rules.timeout, follow(url, rules)).await {
    Ok(result) => result,
    Err(_) => Err("timeout: no answer in time".into()),
  }
}

async fn follow(url: &str, rules: &Rules) -> Result<NewsPage, String> {
  let mut at = Url::parse(url.trim()).map_err(|e| format!("badLink: {e}"))?;
  for _ in 0..=MAX_REDIRECTS {
    let mut res = get(&at, rules).await?;
    let status = res.status();
    if status.is_redirection() {
      let to = res
        .headers()
        .get(header::LOCATION)
        .and_then(|v| std::str::from_utf8(v.as_bytes()).ok())
        .ok_or_else(|| format!("refused: {}", status.as_u16()))?;
      at = at.join(to).map_err(|e| format!("badLink: {e}"))?;
      continue;
    }
    match status.as_u16() {
      200..=299 => {}
      code @ (401 | 402 | 403 | 407 | 429 | 451 | 500..=599) => return Err(format!("refused: {code}")),
      code => return Err(format!("missing: {code}")),
    }
    let text = |name| res.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let content_type = text(header::CONTENT_TYPE);
    if !content_type.to_ascii_lowercase().contains("html") {
      return Err(format!("notPage: {content_type}"));
    }
    // None was asked for; a site that packs the page anyway can't be read here.
    let packed = text(header::CONTENT_ENCODING);
    if !packed.is_empty() && !packed.eq_ignore_ascii_case("identity") {
      return Err(format!("notPage: {packed}"));
    }
    if res.content_length().is_some_and(|n| n > rules.max_bytes as u64) {
      return Err("tooBig: declared".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(unreachable)? {
      if body.len() + chunk.len() > rules.max_bytes {
        return Err("tooBig: read".into());
      }
      body.extend_from_slice(&chunk);
    }
    return Ok(NewsPage {
      final_url: at.into(),
      content_type,
      body: base64::engine::general_purpose::STANDARD.encode(body),
    });
  }
  Err("redirects: too many".into())
}

/// One GET, to an address checked a moment before. A fresh client each time: nothing is carried
/// from one hop to the next.
async fn get(url: &Url, rules: &Rules) -> Result<reqwest::Response, String> {
  let (host, addrs) = checked_addresses(url, rules).await?;
  // As tauri-plugin-updater does: `ring`, unless the app already chose.
  if rustls::crypto::CryptoProvider::get_default().is_none() {
    let _ = rustls::crypto::ring::default_provider().install_default();
  }
  Client::builder()
    .user_agent(USER_AGENT)
    .redirect(redirect::Policy::none())
    .retry(reqwest::retry::never())
    .no_proxy()
    .referer(false)
    .resolve_to_addrs(&host, &addrs)
    .build()
    .map_err(unreachable)?
    .get(url.clone())
    .header(header::ACCEPT, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5")
    .header(header::ACCEPT_LANGUAGE, "zh-HK,zh;q=0.9,en;q=0.8")
    .send()
    .await
    .map_err(unreachable)
}

/// The host and every address it has, all of them allowed; an error otherwise.
async fn checked_addresses(url: &Url, rules: &Rules) -> Result<(String, Vec<SocketAddr>), String> {
  if !matches!(url.scheme(), "http" | "https") {
    return Err("badLink: not a web address".into());
  }
  if !url.username().is_empty() || url.password().is_some() {
    return Err("badLink: holds a user name or password".into());
  }
  // `port()` is None for the scheme's own port.
  if url.port().is_some() && !rules.any_port {
    return Err("notPublic: port".into());
  }
  let host = url.host_str().unwrap_or("").to_string();
  let port = url.port_or_known_default().unwrap_or(443);
  let bare = host.trim_start_matches('[').trim_end_matches(']');
  let addrs: Vec<SocketAddr> = match bare.parse::<IpAddr>() {
    Ok(ip) => vec![SocketAddr::new(ip, port)],
    Err(_) => tokio::net::lookup_host((bare, port)).await.map_err(|_| "notFound: no such site".to_string())?.collect(),
  };
  if addrs.is_empty() {
    return Err("notFound: no address".into());
  }
  if !addrs.iter().all(|a| (rules.allowed)(a.ip())) {
    return Err("notPublic: address".into());
  }
  Ok((host, addrs))
}

/// The error without the link (it can carry a private token).
fn unreachable(error: reqwest::Error) -> String {
  format!("unreachable: {}", error.without_url())
}

/// An address on the public internet: not this computer, its network, or a reserved range.
fn is_public(ip: IpAddr) -> bool {
  match ip {
    IpAddr::V4(v4) => is_public_v4(v4),
    IpAddr::V6(v6) => is_public_v6(v6),
  }
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
  let [a, b, c, _] = ip.octets();
  !(a == 0
    || a >= 224 // multicast, reserved, broadcast
    || ip.is_private()
    || ip.is_loopback()
    || ip.is_link_local()
    || ip.is_documentation()
    || (a == 100 && (64..128).contains(&b)) // carrier NAT
    || (a == 192 && b == 0 && c == 0)
    || (a == 192 && b == 88 && c == 99) // old 6to4 relays
    || (a == 198 && (b == 18 || b == 19))) // benchmarks; some VPNs' stand-in addresses
}

fn is_public_v6(ip: Ipv6Addr) -> bool {
  let s = ip.segments();
  // An IPv4 address inside: mapped, or a NAT64 network's.
  if let Some(v4) = ip.to_ipv4_mapped() {
    return is_public_v4(v4);
  }
  if s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
    let [a, b] = s[6].to_be_bytes();
    let [c, d] = s[7].to_be_bytes();
    return is_public_v4(Ipv4Addr::new(a, b, c, d));
  }
  // Global unicast is 2000::/3, less what is set aside in it.
  (s[0] & 0xe000) == 0x2000
    && !(s[0] == 0x2001 && s[1] < 0x0200) // Teredo and protocol assignments
    && !(s[0] == 0x2001 && s[1] == 0x0db8) // documentation
    && s[0] != 0x2002 // 6to4: an IPv4 address inside
    && !(s[0] == 0x3fff && s[1] < 0x1000) // documentation
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::{Arc, Mutex};
  use tokio::io::{AsyncReadExt, AsyncWriteExt};
  use tokio::net::TcpListener;

  /// `#[tokio::test]` would bring in another crate.
  fn run(test: impl std::future::Future<Output = ()>) {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(test);
  }

  /// A server on loopback answering each request with `answer(path)`; returns its port and the requests it got.
  async fn serve(answer: fn(&str) -> Vec<u8>) -> (u16, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    tokio::spawn(async move {
      while let Ok((mut socket, _)) = listener.accept().await {
        let log = log.clone();
        tokio::spawn(async move {
          let mut request = Vec::new();
          let mut buffer = [0u8; 2048];
          while !request.windows(4).any(|w| w == b"\r\n\r\n") {
            match socket.read(&mut buffer).await {
              Ok(n) if n > 0 => request.extend_from_slice(&buffer[..n]),
              _ => return,
            }
          }
          let request = String::from_utf8_lossy(&request).into_owned();
          let path = request.split(' ').nth(1).unwrap_or("").to_string();
          log.lock().unwrap().push(request);
          if path == "/slow" {
            tokio::time::sleep(Duration::from_secs(30)).await;
          }
          let _ = socket.write_all(&answer(&path)).await;
        });
      }
    });
    (port, seen)
  }

  fn local() -> Rules {
    Rules { allowed: |ip| ip == IpAddr::V4(Ipv4Addr::LOCALHOST), any_port: true, ..Rules::default() }
  }

  fn html(status: &str, headers: &str, body: &str) -> Vec<u8> {
    format!("HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).into_bytes()
  }

  const PAGE: &str = "Content-Type: text/html; charset=utf-8\r\n";

  fn answers(path: &str) -> Vec<u8> {
    match path {
      "/news" => html("200 OK", &format!("{PAGE}Set-Cookie: id=1\r\n"), "<p>Harbour fares rise</p>"),
      "/moved" => html("302 Found", "Set-Cookie: id=1\r\nLocation: /news\r\n", ""),
      "/loop" => html("302 Found", "Location: /loop\r\n", ""),
      "/router" => html("302 Found", "Location: http://192.168.0.1/\r\n", ""),
      "/metadata" => html("302 Found", "Location: http://169.254.169.254/latest/\r\n", ""),
      "/file" => html("302 Found", "Location: file:///etc/passwd\r\n", ""),
      "/login" => html("403 Forbidden", PAGE, "log in"),
      "/busy" => html("429 Too Many Requests", PAGE, ""),
      "/pdf" => html("200 OK", "Content-Type: application/pdf\r\n", "%PDF"),
      "/packed" => html("200 OK", &format!("{PAGE}Content-Encoding: gzip\r\n"), "x"),
      "/declared" => format!("HTTP/1.1 200 OK\r\n{PAGE}Content-Length: 5000001\r\n\r\n").into_bytes(),
      // No length said: only counting finds it out.
      "/endless" => [format!("HTTP/1.1 200 OK\r\n{PAGE}Connection: close\r\n\r\n").into_bytes(), vec![b'a'; 4_000_001]].concat(),
      _ => html("404 Not Found", PAGE, ""),
    }
  }

  fn kind(result: Result<NewsPage, String>) -> String {
    result.map(|p| format!("read {}", p.final_url)).unwrap_or_else(|e| e.split(':').next().unwrap().to_string())
  }

  #[test]
  fn only_public_addresses() {
    for ok in ["1.1.1.1", "203.80.1.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2404:6800::1", "::ffff:8.8.8.8", "64:ff9b::808:808"] {
      assert!(is_public(ok.parse().unwrap()), "{ok} is public");
    }
    for bad in [
      "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.0.0.1", "192.0.2.1", "192.168.1.1", "198.18.0.7",
      "224.0.0.1", "240.0.0.1", "255.255.255.255", "::", "::1", "::7f00:1", "fe80::1", "fc00::1", "fd12::1", "ff02::1", "2001:db8::1", "2001::1",
      "2002:7f00:1::", "::ffff:127.0.0.1", "::ffff:192.168.0.1", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe",
    ] {
      assert!(!is_public(bad.parse().unwrap()), "{bad} is not public");
    }
  }

  #[test]
  fn links_the_app_never_opens() {
    run(async {
      let rules = Rules::default();
      for (url, want) in [
        ("harbour fares", "badLink"),
        ("file:///etc/passwd", "badLink"),
        ("javascript:alert(1)", "badLink"),
        ("https://teacher:secret@example.com/", "badLink"),
        ("http://127.0.0.1/", "notPublic"),
        ("http://localhost/", "notPublic"),
        ("http://2130706433/", "notPublic"),
        ("http://0x7f.1/", "notPublic"),
        ("http://[::1]/", "notPublic"),
        ("http://[::ffff:10.0.0.1]/", "notPublic"),
        ("http://1.1.1.1:8080/", "notPublic"),
      ] {
        assert_eq!(kind(read(url, &rules).await), want, "{url}");
      }
    });
  }

  #[test]
  fn reads_the_page_once_with_no_cookie() {
    run(async {
      let (port, seen) = serve(answers).await;
      let page = read(&format!("http://127.0.0.1:{port}/moved"), &local()).await.unwrap();
      assert_eq!(page.final_url, format!("http://127.0.0.1:{port}/news"));
      assert_eq!(page.content_type, "text/html; charset=utf-8");
      assert_eq!(base64::engine::general_purpose::STANDARD.decode(page.body).unwrap(), b"<p>Harbour fares rise</p>");
      let seen = seen.lock().unwrap();
      assert_eq!(seen.len(), 2);
      for request in seen.iter() {
        let low = request.to_lowercase();
        assert!(request.starts_with("GET "));
        assert!(low.contains("user-agent: econstudio/"));
        for header in ["cookie:", "authorization:", "referer:"] {
          assert!(!low.contains(header), "{header} was sent");
        }
      }
    });
  }

  #[test]
  fn each_redirect_is_checked_again() {
    run(async {
      let (port, seen) = serve(answers).await;
      for path in ["/router", "/metadata"] {
        assert_eq!(kind(read(&format!("http://127.0.0.1:{port}{path}"), &local()).await), "notPublic", "{path}");
      }
      assert_eq!(kind(read(&format!("http://127.0.0.1:{port}/file"), &local()).await), "badLink");
      seen.lock().unwrap().clear();
      assert_eq!(kind(read(&format!("http://127.0.0.1:{port}/loop"), &local()).await), "redirects");
      assert_eq!(seen.lock().unwrap().len(), 1 + MAX_REDIRECTS);
    });
  }

  #[test]
  fn a_refusal_is_final() {
    run(async {
      let (port, seen) = serve(answers).await;
      for (path, want) in [("/login", "refused: 403"), ("/busy", "refused: 429"), ("/gone", "missing: 404")] {
        seen.lock().unwrap().clear();
        assert_eq!(read(&format!("http://127.0.0.1:{port}{path}"), &local()).await.unwrap_err(), want);
        assert_eq!(seen.lock().unwrap().len(), 1, "{path} was asked more than once");
      }
    });
  }

  #[test]
  fn only_a_page_of_a_sane_size_in_time() {
    run(async {
      let (port, _) = serve(answers).await;
      let at = |path: &str| format!("http://127.0.0.1:{port}{path}");
      for (path, want) in [("/pdf", "notPage"), ("/packed", "notPage"), ("/declared", "tooBig"), ("/endless", "tooBig")] {
        assert_eq!(kind(read(&at(path), &local()).await), want, "{path}");
      }
      let hurried = Rules { timeout: Duration::from_millis(200), ..local() };
      assert_eq!(kind(read(&at("/slow"), &hurried).await), "timeout");
    });
  }
}
