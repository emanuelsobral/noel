use std::path::PathBuf;
use std::{env, fs};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    println!("cargo:rerun-if-env-changed=NOEL_SETUP_EXE");
    println!("cargo:rerun-if-env-changed=NOEL_LOADER_DLL");

    let is_release = env::var("PROFILE").as_deref() == Ok("release");
    let out_dir = PathBuf::from(env::var("OUT_DIR")?);

    for (var, stub_name) in [
        ("NOEL_SETUP_EXE", "setup.exe"),
        ("NOEL_LOADER_DLL", "WebView2Loader.dll"),
    ] {
        let path = match env::var(var) {
            Ok(value) => PathBuf::from(value.trim()),
            Err(_) if is_release => {
                return Err(format!("{var} é obrigatório em build release").into());
            }
            Err(_) => {
                // Dev/clippy stub so the workspace compiles without the release payloads.
                let stub = out_dir.join(stub_name);
                fs::write(&stub, [])?;
                stub
            }
        };
        println!("cargo:rerun-if-changed={}", path.display());
        println!("cargo:rustc-env={var}={}", path.display());
    }
    Ok(())
}
