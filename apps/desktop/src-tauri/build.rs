use std::{env, fs, path::PathBuf, process::Command};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if env::var("PROFILE").as_deref() == Ok("release")
        && env::var_os("CARGO_FEATURE_CUSTOM_PROTOCOL").is_none()
    {
        return Err(
            "Release requires --features custom-protocol to embed the production frontend.".into(),
        );
    }

    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/128x128.png");
    println!("cargo:rerun-if-changed=icons/32x32.png");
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
            .join("nexus-endfile.specs");
        fs::write(
            &path,
            format!("*endfile:\n{}\n\n", rule.replace(IMPLICIT_MANIFEST, "")),
        )?;
        println!("cargo:rustc-link-arg-bins=-specs={}", path.display());
    }
    Ok(())
}
