fn main() {
    // Include newly added migrations in SQLx's embedded migrator on incremental builds.
    println!("cargo:rerun-if-changed=migrations");
}
