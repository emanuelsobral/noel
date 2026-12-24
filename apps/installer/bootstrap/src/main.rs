#![windows_subsystem = "windows"]

use std::ffi::c_void;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const SETUP: &[u8] = include_bytes!(env!("NOEL_SETUP_EXE"));
const LOADER: &[u8] = include_bytes!(env!("NOEL_LOADER_DLL"));

#[link(name = "user32")]
unsafe extern "system" {
    fn MessageBoxW(hwnd: *mut c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
}

fn report_error(message: &str) {
    let text: Vec<u16> = message.encode_utf16().chain([0]).collect();
    let caption: Vec<u16> = "NOEL — Instalador".encode_utf16().chain([0]).collect();
    // SAFETY: both buffers are NUL-terminated and live for the duration of the call.
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), 0x10) };
}

fn create_private_directory() -> io::Result<PathBuf> {
    let base = std::env::temp_dir();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    for attempt in 0..32 {
        let dir = base.join(format!("noel-setup-{}-{now}-{attempt}", std::process::id()));
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "Pasta temporária indisponível",
    ))
}

fn write_payload(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn run_setup() -> io::Result<i32> {
    let dir = create_private_directory()?;
    let setup = dir.join("NoelSetup.exe");
    let loader = dir.join("WebView2Loader.dll");
    let result = (|| {
        write_payload(&setup, SETUP)?;
        write_payload(&loader, LOADER)?;
        let status = Command::new(&setup).current_dir(&dir).status()?;
        Ok(status.code().unwrap_or(1))
    })();
    // Never remove anything other than the exact files and directory created above.
    let _ = fs::remove_file(&setup);
    let _ = fs::remove_file(&loader);
    let _ = fs::remove_dir(&dir);
    result
}

fn main() {
    match run_setup() {
        Ok(code) => std::process::exit(code),
        Err(error) => {
            report_error(&format!(
                "Não foi possível iniciar o instalador do NOEL: {error}"
            ));
            std::process::exit(1);
        }
    }
}
