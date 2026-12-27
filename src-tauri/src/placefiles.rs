// Isolated public HTTPS transport. No changes to official NOAA requests or CSP.
// User provides a source URL; relative images are additionally same-origin checked in the module.
use std::net::Ipv4Addr;
fn public_ipv4(ip: Ipv4Addr) -> bool {
    let [a,b,c,_] = ip.octets();
    !(a == 0 || a == 10 || a == 127 || a >= 224 ||
      (a == 100 && (64..=127).contains(&b)) ||
      (a == 169 && b == 254) || (a == 172 && (16..=31).contains(&b)) ||
      (a == 192 && (b == 168 || (b == 0 && (c == 0 || c == 2)) || (b == 88 && c == 99))) ||
      (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100))) ||
      (a == 203 && b == 0 && c == 113))
}
fn valid_url(raw: &str) -> Result<tauri::Url, String> {
    if raw.len() > 2048 || raw.chars().any(|c| c.is_control()) { return Err("Invalid placefile URL".into()); }
    let url=tauri::Url::parse(raw).map_err(|_| "Invalid placefile URL")?;
    let host=url.domain().ok_or("Use a public DNS hostname (not an IP address)")?;
    let final_label=host.rsplit('.').next().unwrap_or("");
    if url.scheme()!="https" || !url.username().is_empty() || url.password().is_some() ||
       url.port().is_some() || url.fragment().is_some() || !host.contains('.') ||
       !host.bytes().all(|b| b.is_ascii_alphanumeric() || b==b'-' || b==b'.') ||
       !final_label.as_bytes().first().is_some_and(|b| b.is_ascii_alphabetic()) ||
       ["localhost","local","internal","test","invalid","onion"].contains(&final_label) {
        return Err("Only public HTTPS DNS names on port 443 are supported".into());
    }
    Ok(url)
}
#[tauri::command]
pub async fn fetch_placefile(url: String) -> Result<String, String> {
    let url=valid_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || fetch(url)).await.map_err(|e| format!("Placefile request failed: {e}"))?
}
#[cfg(not(target_os="windows"))]
fn fetch(_url: tauri::Url) -> Result<String,String> { Err("Remote placefile transport currently supports Windows. Local imports still work.".into()) }
#[cfg(target_os="windows")]
fn fetch(url: tauri::Url) -> Result<String,String> {
    use std::{io::Read, net::{IpAddr,ToSocketAddrs}, os::windows::process::CommandExt, process::{Command,Stdio}, sync::atomic::{AtomicUsize,Ordering}};
    use base64::Engine;
    const LIMIT: usize=2_000_000;
    static ACTIVE: AtomicUsize=AtomicUsize::new(0);
    if ACTIVE.fetch_update(Ordering::AcqRel,Ordering::Acquire,|n|if n<2{Some(n+1)}else{None}).is_err(){return Err("Placefile request limit reached; retry later".into());}
    struct Slot;
    impl Drop for Slot {fn drop(&mut self){ACTIVE.fetch_sub(1,Ordering::AcqRel);}}
    let _slot=Slot;
    let host=url.domain().ok_or("Missing host")?;
    // Pin a checked IPv4 address into the connection. Prevent DNS rebinding,
    // local/private hosts, implicit proxy use, redirects and curl config files.
    let addresses=(host,443).to_socket_addrs().map_err(|_|"Placefile DNS lookup failed")?;
    let mut selected=None;
    for addr in addresses {
        match addr.ip() {
            IpAddr::V4(ip) if public_ipv4(ip) => {selected.get_or_insert(ip);},
            IpAddr::V4(_) => return Err("Placefile hostname resolves to a non-public network".into()),
            IpAddr::V6(_) => {} // IPv4-only transport; never connect to unchecked IPv6.
        }
    }
    let ip=selected.ok_or("No supported public IPv4 address for placefile host")?;
    let resolve=format!("{host}:443:{ip}");
    let system=std::env::var_os("SystemRoot").ok_or("Windows system directory unavailable")?;
    let exe=std::path::PathBuf::from(system).join("System32").join("curl.exe");
    let mut child=Command::new(exe).args(["--disable","--globoff","--fail","--silent","--show-error","--max-time","20","--connect-timeout","8","--max-filesize","2000000","--max-redirs","0","--proto","=https","--noproxy","*","--ipv4","--resolve",&resolve,"--user-agent","RBRWX-NEXT-Placefiles/1.0","--write-out","%{http_code}","--url",url.as_str()])
      .creation_flags(0x08000000).stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped()).spawn().map_err(|e|format!("Windows HTTPS client unavailable: {e}"))?;
    let mut bytes=Vec::new();
    let read=child.stdout.take().ok_or("No placefile data").and_then(|stdout|stdout.take((LIMIT+4) as u64).read_to_end(&mut bytes).map_err(|_|"Placefile response read failed"));
    if read.is_err() || bytes.len()>LIMIT+3 {let _=child.kill();let _=child.wait();return Err("Placefile response exceeded limit or failed".into());}
    let status=child.wait().map_err(|_|"Placefile HTTPS client failed")?;
    if !status.success(){return Err(format!("Placefile feed unavailable (HTTPS client exit {:?})",status.code()));}
    if bytes.len()<3 {return Err("No placefile HTTP status".into());}
    let code=bytes.split_off(bytes.len()-3);
    if code.len()!=3 || code[0]!=b'2' || !code.iter().all(u8::is_ascii_digit) {return Err("Placefile response was not successful (redirects are disabled)".into());}
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn validate_public_https_only(){
        assert!(valid_url("https://placefilenation.com/path?lat=29.4").is_ok());
        for raw in ["http://example.com", "https://localhost", "https://127.0.0.1", "https://[::1]", "https://foo.local", "https://user:pw@example.com", "https://example.com:444", "https://example.com/#x"] {assert!(valid_url(raw).is_err(), "{raw}");}
    }
    #[test] fn public_ip_filter(){
        for ip in ["10.1.2.3","127.0.0.1","169.254.169.254","192.168.1.1","100.64.0.1","172.31.0.1","198.19.5.2","224.1.1.1","203.0.113.3","192.0.2.5"]{assert!(!public_ipv4(ip.parse().unwrap()),"{ip}");}
        assert!(public_ipv4("8.8.8.8".parse().unwrap()));
    }
}
