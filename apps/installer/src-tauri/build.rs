use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;

use flate2::Compression;
use flate2::write::ZlibEncoder;

fn main() {
    println!("cargo:rerun-if-env-changed=NOEL_PAYLOAD_EXE");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=../dist/index.html");

    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let payload_out = out_dir.join("noel.zlib");

    if let Ok(exe_path) = std::env::var("NOEL_PAYLOAD_EXE") {
        let src = PathBuf::from(exe_path.trim());
        println!("cargo:rerun-if-changed={}", src.display());
        let mut input = File::open(&src).expect("Failed to open NOEL_PAYLOAD_EXE");
        let mut raw = Vec::new();
        input
            .read_to_end(&mut raw)
            .expect("Failed to read NOEL_PAYLOAD_EXE");

        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
        encoder
            .write_all(&raw)
            .expect("Failed to compress NOEL_PAYLOAD_EXE");
        let compressed = encoder.finish().expect("Failed to finish compression");

        std::fs::write(&payload_out, compressed).expect("Failed to write noel.zlib");
        println!("cargo:rustc-env=NOEL_PAYLOAD_UNCOMPRESSED_SIZE={}", raw.len());
    } else {
        // Dev/clippy stub when NOEL_PAYLOAD_EXE is not provided
        std::fs::write(&payload_out, []).expect("Failed to write stub noel.zlib");
        println!("cargo:rustc-env=NOEL_PAYLOAD_UNCOMPRESSED_SIZE=0");
    }

    tauri_build::build();
}
