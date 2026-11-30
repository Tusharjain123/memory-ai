fn main() {
    // ScreenCaptureKit's Swift bridge links the system Swift runtime; binaries
    // built from this crate (tests included) must be able to find it.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    }
}
