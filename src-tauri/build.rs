fn main() {
    // İkonlar değişince Windows exe/pencere ikonunun yeniden gömülmesi için
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    tauri_build::build()
}
