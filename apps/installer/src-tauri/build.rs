use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::{env, fs, process::Command};

use flate2::Compression;
use flate2::write::ZlibEncoder;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if env::var("PROFILE").as_deref() == Ok("release")
        && env::var_os("CARGO_FEATURE_CUSTOM_PROTOCOL").is_none()
    {
        return Err(
            "Release requires --features custom-protocol to embed the production frontend.".into(),
        );
    }

    println!("cargo:rerun-if-env-changed=NOEL_PAYLOAD_EXE");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=../ui");

    let out_dir = PathBuf::from(std::env::var("OUT_DIR")?);
    let payload_out = out_dir.join("noel.zlib");
    let loader_out = out_dir.join("noel-webview2-loader.dll");

    if let Ok(exe_path) = std::env::var("NOEL_PAYLOAD_EXE") {
        let src = PathBuf::from(exe_path.trim());
        println!("cargo:rerun-if-changed={}", src.display());
        // The GNU build imports the SDK loader dynamically. Embed the matching
        // redistributable next to the app payload for the installed launcher.
        let loader = src.with_file_name("WebView2Loader.dll");
        println!("cargo:rerun-if-changed={}", loader.display());
        if std::env::var("TARGET")?.ends_with("-gnu") {
            let bytes = std::fs::read(&loader)?;
            if !bytes.starts_with(b"MZ") {
                return Err("WebView2Loader.dll inválida".into());
            }
            std::fs::write(&loader_out, bytes)?;
        } else {
            std::fs::write(&loader_out, [])?;
        }
        let mut input = File::open(&src)?;
        let mut raw = Vec::new();
        input.read_to_end(&mut raw)?;

        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
        encoder.write_all(&raw)?;
        let compressed = encoder.finish()?;

        std::fs::write(&payload_out, compressed)?;
        println!(
            "cargo:rustc-env=NOEL_PAYLOAD_UNCOMPRESSED_SIZE={}",
            raw.len()
        );
    } else {
        // Dev/clippy stub when NOEL_PAYLOAD_EXE is not provided
        std::fs::write(&payload_out, [])?;
        std::fs::write(&loader_out, [])?;
        println!("cargo:rustc-env=NOEL_PAYLOAD_UNCOMPRESSED_SIZE=0");
    }

    tauri_build::build();
    if env::var("TARGET").as_deref() != Ok("x86_64-pc-windows-gnu") {
        return Ok(());
    }
    // Some MinGW GCC distributions inject an additional RT_MANIFEST via *endfile.
    // Keep all other target-specific CRT objects and the manifest embedded by Tauri.
    let linker = env::var_os("RUSTC_LINKER").unwrap_or_else(|| "gcc".into());
    let Ok(output) = Command::new(linker).arg("-dumpspecs").output() else {
        return Ok(());
    };
    if !output.status.success() {
        return Ok(());
    }
    let specs = String::from_utf8_lossy(&output.stdout);
    let mut lines = specs.lines();
    let endfile = lines
        .by_ref()
        .find(|line| *line == "*endfile:")
        .and_then(|_| lines.next());
    const IMPLICIT_MANIFEST: &str = "%{!shared:%:if-exists(default-manifest.o%s)}";
    if let Some(rule) = endfile.filter(|line| line.contains(IMPLICIT_MANIFEST)) {
        let path = PathBuf::from(env::var_os("OUT_DIR").ok_or("missing Cargo OUT_DIR")?)
            .join("noel-setup-endfile.specs");
        fs::write(
            &path,
            format!("*endfile:\n{}\n\n", rule.replace(IMPLICIT_MANIFEST, "")),
        )?;
        println!("cargo:rustc-link-arg-bins=-specs={}", path.display());
    }
    Ok(())
}
