//! Newline-delimited JSON, the framing of MCP's stdio transport and of the local channel.
//! A line longer than [`MAX_LINE`] is an error, never an unbounded buffer.

use tokio::io::{AsyncBufRead, AsyncBufReadExt};

/// 16 MB: far above any tool reply (diagram_inputs keeps its pictures under 8 MB), far below trouble.
pub const MAX_LINE: usize = 16 * 1024 * 1024;

/// The next line without its `\n` (and `\r`), `None` at end of stream.
pub async fn read_line<R: AsyncBufRead + Unpin>(reader: &mut R, max: usize) -> std::io::Result<Option<String>> {
  let mut buf: Vec<u8> = Vec::new();
  loop {
    let available = reader.fill_buf().await?;
    if available.is_empty() {
      if buf.is_empty() {
        return Ok(None);
      }
      break;
    }
    if let Some(at) = available.iter().position(|&b| b == b'\n') {
      buf.extend_from_slice(&available[..at]);
      reader.consume(at + 1);
      break;
    }
    let n = available.len();
    buf.extend_from_slice(available);
    reader.consume(n);
    if buf.len() > max {
      return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "line too long"));
    }
  }
  if buf.len() > max {
    return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "line too long"));
  }
  if buf.last() == Some(&b'\r') {
    buf.pop();
  }
  String::from_utf8(buf).map(Some).map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidData, "not UTF-8"))
}

#[cfg(test)]
mod tests {
  use super::*;
  use tokio::io::BufReader;

  fn block<F: std::future::Future>(f: F) -> F::Output {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
  }

  #[test]
  fn splits_lines_and_strips_cr() {
    block(async {
      let mut r = BufReader::new(&b"{\"a\":1}\r\n{\"b\":2}\nlast"[..]);
      assert_eq!(read_line(&mut r, 100).await.unwrap().as_deref(), Some("{\"a\":1}"));
      assert_eq!(read_line(&mut r, 100).await.unwrap().as_deref(), Some("{\"b\":2}"));
      assert_eq!(read_line(&mut r, 100).await.unwrap().as_deref(), Some("last"));
      assert_eq!(read_line(&mut r, 100).await.unwrap(), None);
    });
  }

  #[test]
  fn refuses_a_line_over_the_cap() {
    block(async {
      let long = vec![b'x'; 50];
      let mut r = BufReader::with_capacity(8, &long[..]);
      assert!(read_line(&mut r, 20).await.is_err());
    });
  }
}
