// Native Windows diagnostics use built-in CIM counters without new dependencies.
// Only the fixed bundled script runs; no user text is interpreted by PowerShell.
#[tauri::command]
pub async fn native_diagnostics() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(sample).await.map_err(|e| format!("Diagnostics task failed: {e}"))?
}

#[cfg(not(target_os = "windows"))]
fn sample() -> Result<serde_json::Value, String> {
    Err("Native counters are currently supported on Windows only".into())
}

#[cfg(target_os = "windows")]
fn sample() -> Result<serde_json::Value, String> {
    use std::{io::Read, os::windows::process::CommandExt, process::{Command, Stdio}, sync::atomic::{AtomicBool, Ordering}, time::{Duration, Instant}};
    static RUNNING: AtomicBool = AtomicBool::new(false);
    if RUNNING.swap(true, Ordering::AcqRel) { return Err("Native diagnostics already sampling".into()); }
    struct Release;
    impl Drop for Release { fn drop(&mut self) { RUNNING.store(false, Ordering::Release); } }
    let _release = Release;
    // Resolve under the Windows system directory, not the current directory or PATH.
    let system = std::env::var_os("SystemRoot").ok_or("Windows system directory unavailable")?;
    let executable = std::path::PathBuf::from(system).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
    let mut child = Command::new(executable).args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", include_str!("diagnostics.ps1")])
        .env("RBRWX_DIAGNOSTIC_PID", std::process::id().to_string())
        .creation_flags(0x08000000).stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped())
        .spawn().map_err(|e| format!("Windows diagnostics unavailable: {e}"))?;
    let deadline = Instant::now() + Duration::from_secs(12);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(status)) => return Err(format!("Windows counters returned {status}")),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
            _ => { let _ = child.kill(); let _ = child.wait(); return Err("Windows diagnostics timed out".into()); }
        }
    }
    let mut output = Vec::new();
    child.stdout.take().ok_or("No counter output")?.take(8192).read_to_end(&mut output).map_err(|e| e.to_string())?;
    serde_json::from_slice(&output).map_err(|e| format!("Invalid diagnostic sample: {e}"))
}
