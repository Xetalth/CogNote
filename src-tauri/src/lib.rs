use keyring::Entry;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[cfg(desktop)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

/// Sistem tepsisi simgesi başarıyla oluşturulduysa true (pencere ancak o zaman güvenle gizlenebilir)
struct TrayState(AtomicBool);

/// Şu an istenen genel hızlı-not kısayolu (örn. "Control+Shift+Alt+N"); None ise kapalı
struct QuickShortcut(Mutex<Option<String>>);

// API anahtarı düz dosyada ya da tarayıcı hafızasında değil, işletim sisteminin
// güvenli deposunda (Windows'ta Kimlik Bilgisi Yöneticisi) tutulur.
const SERVICE: &str = "CogNote";
const ACCOUNT: &str = "groq_api_key";

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_set(value: String) -> Result<(), String> {
    entry()?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_delete() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn tray_ready(state: tauri::State<'_, TrayState>) -> bool {
    state.0.load(Ordering::Relaxed)
}

/// Pencereyi başka uygulamaların önüne getirir (Windows odak çalmayı engellediği için kısa süre "her zaman üstte" yapılır)
fn bring_to_front(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
        let w = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(900));
            let _ = w.set_always_on_top(false);
        });
    }
}

/// Kısayolu Rust tarafında kaydeder: pencere gizli/küçültülmüş olsa da, web arayüzü uyusa da çalışır
fn register_quick(app: &tauri::AppHandle, accel: &str) -> Result<(), String> {
    let shortcut: Shortcut = accel
        .parse()
        .map_err(|_| format!("Geçersiz kısayol: {accel}"))?;
    let gs = app.global_shortcut();
    if gs.is_registered(shortcut) {
        return Ok(());
    }
    gs.on_shortcut(shortcut, |app, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            bring_to_front(app);
            let _ = app.emit("quick-note", ());
        }
    })
    .map_err(|_| "Bu kısayol başka bir uygulama tarafından kullanılıyor.".to_string())
}

/// Arayüzden: kısayolu değiştir (Some) ya da kapat (None)
#[tauri::command]
fn set_quick_shortcut(
    app: tauri::AppHandle,
    state: tauri::State<'_, QuickShortcut>,
    accel: Option<String>,
) -> Result<(), String> {
    let mut current = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(old) = current.take() {
        if let Ok(shortcut) = old.parse::<Shortcut>() {
            let _ = app.global_shortcut().unregister(shortcut);
        }
    }
    if let Some(new) = accel {
        register_quick(&app, &new)?;
        *current = Some(new);
    }
    Ok(())
}

/// Her 15 sn'de kısayolun hâlâ kayıtlı olduğunu denetler; düşmüşse yeniden kaydeder
fn spawn_shortcut_watchdog(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut conflict_reported = false;
        loop {
            std::thread::sleep(Duration::from_secs(15));
            let wanted = app
                .state::<QuickShortcut>()
                .0
                .lock()
                .ok()
                .and_then(|g| g.clone());
            let Some(accel) = wanted else {
                conflict_reported = false;
                continue;
            };
            match register_quick(&app, &accel) {
                Ok(()) => conflict_reported = false,
                Err(_) if !conflict_reported => {
                    conflict_reported = true;
                    let _ = app.emit("quick-shortcut-conflict", accel);
                }
                Err(_) => {}
            }
        }
    });
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Windows'ta saatin yanındaki "gizli simgeler" (^) alanına CogNote simgesi koyar.
/// Sol tık: pencereyi aç. Sağ tık: menü (Aç / Çıkış).
#[cfg(desktop)]
fn build_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "CogNote'u Aç", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::new()
        .tooltip("CogNote")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quit" => {
                // Kaydetme ve "aktif alarm var" sorusu arayüzde yapılır; o yüzden çıkışı arayüze bildiriyoruz
                show_main(app);
                let _ = app.emit("tray-quit", ());
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());

    builder
        .setup(|app| {
            app.manage(TrayState(AtomicBool::new(false)));
            app.manage(QuickShortcut(Mutex::new(None)));
            spawn_shortcut_watchdog(app.handle().clone());
            #[cfg(desktop)]
            {
                // Tepsi oluşturulamazsa uygulama yine açılır; yalnızca "arka planda çalış" devre dışı kalır
                let ok = build_tray(app.handle()).is_ok();
                app.state::<TrayState>().0.store(ok, Ordering::Relaxed);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![secret_get, secret_set, secret_delete, tray_ready, set_quick_shortcut])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
