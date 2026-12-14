/// What Nix, and so devenv's shell, sets `SOURCE_DATE_EPOCH` to when it has no real date:
/// 1980-01-01, the earliest a zip file can hold
const NIX_NO_DATE: &str = "315532800";

fn main() {
    println!("cargo:rerun-if-changed=migrations");
    println!("cargo:rerun-if-changed=web/build");

    // `built` takes the build time from `SOURCE_DATE_EPOCH` when it's set, for builds that
    // come out the same each time. Nix's stand-in isn't a date anyone chose, so the time
    // the build actually ran is used instead. A real date is still honoured.
    if std::env::var("SOURCE_DATE_EPOCH").as_deref() == Ok(NIX_NO_DATE) {
        std::env::remove_var("SOURCE_DATE_EPOCH");
    }

    built::write_built_file().expect("Failed to acquire build-time information");
}
