use std::{
    io::{Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    ptr::{null, null_mut},
    sync::mpsc::{Receiver, RecvTimeoutError},
    time::{Duration, Instant},
};
use url::Url;
use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

pub fn is_secret(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

pub fn open_browser(mut url: Url, challenge: &str) -> Option<TcpListener> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
    listener.set_nonblocking(true).ok()?;
    let port = listener.local_addr().ok()?.port().to_string();
    url.query_pairs_mut()
        .append_pair("port", &port)
        .append_pair("challenge", challenge);
    let address: Vec<u16> = url.as_str().encode_utf16().chain([0]).collect();
    // The fixed HTTPS endpoint comes from the configured WebView origin.
    let opened = unsafe {
        ShellExecuteW(
            null_mut(),
            null(),
            address.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    (opened as isize > 32).then_some(listener)
}

enum BrowserReply {
    Ticket(String),
    Rejected,
}

pub fn wait_for_return(
    listener: TcpListener,
    challenge: &str,
    cancelled: &Receiver<()>,
) -> Option<String> {
    let address = listener.local_addr().ok()?.to_string();
    let callback = format!("/sofa-on/google/{challenge}?");
    let deadline = Instant::now() + Duration::from_secs(10 * 60);
    while Instant::now() < deadline {
        if !matches!(
            cancelled.recv_timeout(Duration::from_millis(80)),
            Err(RecvTimeoutError::Timeout)
        ) {
            return None;
        }
        let (mut stream, _) = match listener.accept() {
            Ok(connection) => connection,
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => continue,
            Err(_) => return None,
        };
        if stream.set_nonblocking(false).is_err() {
            continue;
        }
        let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
        match read_reply(&mut stream, &address, &callback) {
            Some(BrowserReply::Ticket(ticket)) => {
                send_page(
                    &mut stream,
                    "Conta confirmada",
                    "Volte para o Sofá On. Você pode fechar esta aba.",
                );
                return Some(ticket);
            }
            Some(BrowserReply::Rejected) => {
                send_page(
                    &mut stream,
                    "Login não concluído",
                    "Volte para o Sofá On para tentar novamente.",
                );
                return None;
            }
            None => {
                let _ = stream.write_all(
                    b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
                );
            }
        }
    }
    None
}

fn read_reply(stream: &mut TcpStream, address: &str, callback: &str) -> Option<BrowserReply> {
    let mut buffer = [0; 8192];
    let mut used = 0;
    let deadline = Instant::now() + Duration::from_secs(1);
    while used < buffer.len() {
        stream
            .set_read_timeout(Some(deadline.checked_duration_since(Instant::now())?))
            .ok()?;
        let read = stream.read(&mut buffer[used..]).ok()?;
        if read == 0 {
            return None;
        }
        used += read;
        if buffer[..used].ends_with(b"\r\n\r\n") {
            break;
        }
    }
    let request = std::str::from_utf8(&buffer[..used])
        .ok()?
        .strip_suffix("\r\n\r\n")?;
    let (line, headers) = request.split_once("\r\n")?;
    if !headers.lines().any(|line| {
        line.split_once(':').is_some_and(|(name, value)| {
            name.eq_ignore_ascii_case("host") && value.trim() == address
        })
    }) {
        return None;
    }
    let target = line.strip_prefix("GET ")?.strip_suffix(" HTTP/1.1")?;
    let result = target.strip_prefix(callback)?;
    if result == "erro=1" {
        return Some(BrowserReply::Rejected);
    }
    let ticket = result
        .strip_prefix("ticket=")
        .filter(|value| is_secret(value))?;
    Some(BrowserReply::Ticket(ticket.to_owned()))
}

fn send_page(stream: &mut TcpStream, title: &str, message: &str) {
    let style = ":root{color-scheme:light dark;font:1rem/1.5 system-ui} main{max-width:32rem;margin:15vh auto;padding:1.5rem} h1{margin:.5rem 0}";
    let body = format!(
        "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Sofá On</title><style>{style}</style><main><strong>Sofá On</strong><h1>{title}</h1><p>{message}</p></main></html>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}
