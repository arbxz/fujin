//! fujin desktop: a window around `fujin ui`.
//!
//! The app starts the bundled CLI's dashboard server with the user's own
//! Node (fujin needs Node anyway, to drive npm, pnpm and yarn), waits for
//! it on a free loopback port, then points the window at it. The dashboard
//! page may only use the title bar controls, the folder picker and the update
//! commands below (capabilities/dashboard.json). Quitting the app stops the
//! server.

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

/// How long discovery plus the first git pass may take before giving up.
const START_TIMEOUT: Duration = Duration::from_secs(120);

/// The server process, and the write end of its stdin. Nothing is ever
/// written: holding it open is what keeps the server alive (`--exit-with-stdin`),
/// and the OS closes it when this process ends, however it ends.
struct Server(Mutex<Option<(Child, ChildStdin)>>);

/// `settings.json` in the app's config folder. Every field is optional.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    /// Folders to scan. Default: ~/projects if it exists, else the home folder.
    roots: Vec<String>,
    /// A fujin config file, for ignore rules, excludes and scan depth.
    config: Option<String>,
    /// Port to serve on. Default: a free one.
    port: Option<u16>,
    /// Whether the dashboard looks for a newer fujin each time it opens.
    /// Default: yes. Help > Updates turns it off.
    check_for_updates: Option<bool>,
}

/// Sets one key of settings.json and keeps every other key as it was. A
/// file that isn't a JSON object is left alone, so a hand-edited file with a
/// typo is never overwritten.
fn write_setting(path: &Path, key: &str, value: serde_json::Value) -> Result<(), String> {
    let mut object = match fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<serde_json::Value>(&raw) {
            Ok(serde_json::Value::Object(map)) => map,
            _ => return Err(format!("{} is not a JSON object, so it was left as it is", path.display())),
        },
        Err(_) => serde_json::Map::new(),
    };
    object.insert(key.to_owned(), value);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&serde_json::Value::Object(object)).map_err(|e| e.to_string())?;
    fs::write(path, text + "\n").map_err(|e| format!("{}: {e}", path.display()))
}

// ---------- Updates ----------
//
// arbxz, 2026-12-18: the app had no way to find a newer release. These four
// commands are the dashboard's Help > Updates tab. The updater plugin only
// installs a build whose signature matches the public key in tauri.conf.json,
// fetched from this repository's latest GitHub release.

/// The update found by the last check, kept so "Install" installs exactly
/// what was shown.
struct PendingUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateStatus {
    current: String,
    check_at_launch: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    notes: Option<String>,
    date: Option<String>,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("settings.json"))
}

#[tauri::command]
fn update_status(app: AppHandle) -> Result<UpdateStatus, String> {
    let settings = read_settings(&settings_path(&app)?)?;
    Ok(UpdateStatus {
        current: app.package_info().version.to_string(),
        check_at_launch: settings.check_for_updates.unwrap_or(true),
    })
}

#[tauri::command]
fn set_check_at_launch(app: AppHandle, enabled: bool) -> Result<(), String> {
    write_setting(&settings_path(&app)?, "checkForUpdates", serde_json::Value::Bool(enabled))
}

/// The newer release, or None when this is the latest.
#[tauri::command]
async fn check_update(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Result<Option<UpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.date().to_string()),
    });
    *pending.0.lock().unwrap() = update;
    Ok(info)
}

/// Downloads and installs the update the last check found, then restarts
/// into it. Quitting stops the dashboard server, as it always does.
#[tauri::command]
async fn install_update(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Result<(), String> {
    let update = pending.0.lock().unwrap().take().ok_or("Check for updates first.")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}

fn read_settings(path: &Path) -> Result<Settings, String> {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", path.display())),
        Err(_) => Ok(Settings::default()),
    }
}

/// The app was called depstorm (`com.arbxz.depstorm`) until 2.0.0. Its
/// settings.json is copied into the new config folder once, when that folder
/// has none yet, so the roots and port someone set keep working. The old file
/// stays where it was.
const LEGACY_IDENTIFIER: &str = "com.arbxz.depstorm";

fn adopt_legacy_settings(config_dir: &Path) {
    let new = config_dir.join("settings.json");
    let Some(parent) = config_dir.parent() else { return };
    let old = parent.join(LEGACY_IDENTIFIER).join("settings.json");
    if new.exists() || !old.exists() {
        return;
    }
    if fs::create_dir_all(config_dir).is_ok() {
        // A failed copy only means the settings are set up again.
        let _ = fs::copy(&old, &new);
    }
}

fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

/// Whether nothing is listening on this loopback port yet. The start-up wait
/// takes any accepted connection as fujin being ready, so a port another
/// server already holds would open that server in the window.
fn port_is_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

/// The PATH a terminal would have. Apps opened from the Finder or Dock get a
/// bare PATH without nvm, Homebrew or pnpm, which would hide both Node and
/// the package managers fujin drives.
#[cfg(unix)]
fn login_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let out = Command::new(shell)
        .args(["-ilc", "printf '__FUJIN_PATH__%s__FUJIN_PATH__' \"$PATH\""])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut parts = text.split("__FUJIN_PATH__");
    parts.next()?;
    parts.next().map(str::to_owned).filter(|p| !p.is_empty())
}

#[cfg(not(unix))]
fn login_path() -> Option<String> {
    None
}

fn search_path() -> String {
    let inherited = std::env::var("PATH").unwrap_or_default();
    match login_path() {
        Some(login) if !inherited.is_empty() => {
            let sep = if cfg!(windows) { ";" } else { ":" };
            format!("{login}{sep}{inherited}")
        }
        Some(login) => login,
        None => inherited,
    }
}

fn find_node(path: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::split_paths(path)
        .map(|dir| dir.join(exe))
        .find(|candidate| candidate.is_file())
}

/// fujin desktop, 2026-12-14: on Windows the resource folder comes back as
/// a verbatim path (`\\?\C:\...`). Node cannot load a script from one and
/// exits at once ("EISDIR: illegal operation on a directory, lstat 'C:'"), so
/// the dashboard never started. Hand Node the ordinary form.
fn plain_path(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

fn tail(path: &Path, bytes: u64) -> String {
    let Ok(mut file) = File::open(path) else {
        return String::new();
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(len.saturating_sub(bytes)));
    let mut out = String::new();
    let _ = file.read_to_string(&mut out);
    // consola colours its output; the loading page shows plain text.
    strip_ansi(&out)
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' && chars.peek() == Some(&'[') {
            chars.next();
            for c in chars.by_ref() {
                if c.is_ascii_alphabetic() {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn show_error(app: &AppHandle, title: &str, detail: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let call = format!(
            "window.showError && window.showError({}, {})",
            serde_json::to_string(title).unwrap_or_default(),
            serde_json::to_string(detail).unwrap_or_default()
        );
        let _ = window.eval(&call);
    }
}

/// Start the server and return its port once it accepts connections.
fn start(app: &AppHandle) -> Result<u16, (String, String)> {
    let paths = app.path();
    let fail = |title: &str, detail: String| (title.to_owned(), detail);

    let runtime = paths
        .resource_dir()
        .map_err(|e| fail("Could not find the app's files", e.to_string()))?
        .join("runtime");
    let cli = plain_path(&runtime.join("cli").join("index.mjs"));
    if !cli.is_file() {
        return Err(fail(
            "The bundled CLI is missing",
            format!(
                "Expected {}.\nRun `pnpm run bundle` at the repository root, then start the app again.",
                cli.display()
            ),
        ));
    }

    let config_dir = paths
        .app_config_dir()
        .map_err(|e| fail("Could not find the settings folder", e.to_string()))?;
    adopt_legacy_settings(&config_dir);
    let settings_file = config_dir.join("settings.json");
    let settings = read_settings(&settings_file).map_err(|e| fail("settings.json is not valid", e))?;

    let home = paths
        .home_dir()
        .map_err(|e| fail("Could not find your home folder", e.to_string()))?;
    let roots: Vec<String> = if settings.roots.is_empty() {
        let projects = home.join("projects");
        let root = if projects.is_dir() { projects } else { home.clone() };
        vec![root.to_string_lossy().into_owned()]
    } else {
        settings.roots.clone()
    };

    let path = search_path();
    let node = find_node(&path).ok_or_else(|| {
        fail(
            "Node.js was not found",
            format!(
                "fujin runs on Node 22.18 or newer, and needs it to drive npm, pnpm and yarn.\nInstall it, or check that your shell's PATH includes it.\n\nSearched:\n{path}"
            ),
        )
    })?;

    let port = match settings.port {
        Some(p) if !port_is_free(p) => {
            return Err(fail(
                "The dashboard port is in use",
                format!(
                    "Another program is already listening on port {p}, set as \"port\" in {}.\nStop it, pick another port, or remove \"port\" to use a free one.",
                    settings_file.display()
                ),
            ))
        }
        Some(p) => p,
        None => free_port().map_err(|e| fail("No free port", e.to_string()))?,
    };

    let log_dir = paths
        .app_log_dir()
        .map_err(|e| fail("Could not find the log folder", e.to_string()))?;
    fs::create_dir_all(&log_dir).map_err(|e| fail("Could not create the log folder", e.to_string()))?;
    let log_path = log_dir.join("server.log");
    let log = File::create(&log_path).map_err(|e| fail("Could not write the log", e.to_string()))?;
    let log_err = log
        .try_clone()
        .map_err(|e| fail("Could not write the log", e.to_string()))?;

    let mut cmd = Command::new(&node);
    cmd.arg(&cli)
        .args(["ui", "--no-open", "--exit-with-stdin", "--port", &port.to_string()])
        .arg("--root")
        .args(&roots)
        // A config in the home folder (.fujinrc.json and friends) is found
        // the same way the CLI finds it from there.
        .current_dir(&home)
        .env("PATH", &path)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(log)
        .stderr(log_err);
    if let Some(config) = &settings.config {
        cmd.args(["--config", config]);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| fail("Could not start fujin", format!("{}: {e}", node.display())))?;
    let lifeline = child.stdin.take().expect("stdin is piped");
    let state = app.state::<Server>();
    *state.0.lock().unwrap() = Some((child, lifeline));

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let started = Instant::now();
    loop {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
            return Ok(port);
        }
        let exited = state
            .0
            .lock()
            .unwrap()
            .as_mut()
            .and_then(|(c, _)| c.try_wait().ok().flatten());
        if let Some(status) = exited {
            return Err(fail(
                "fujin stopped while starting",
                format!("{status}\n\n{}\nLog: {}", tail(&log_path, 4000), log_path.display()),
            ));
        }
        if started.elapsed() > START_TIMEOUT {
            return Err(fail(
                "fujin took too long to start",
                format!("{}\nLog: {}", tail(&log_path, 4000), log_path.display()),
            ));
        }
        thread::sleep(Duration::from_millis(200));
    }
}

/// Open a web link in the user's browser. Only http(s): the dashboard links
/// to GitHub and advisory pages, and nothing else should leave the app.
fn open_external(url: &Url) {
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    let url = url.as_str();
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let result = Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(url).spawn();
    let _ = result;
}

/// The window may show the bundled loading page and the local dashboard;
/// any other address goes to the browser instead.
fn stays_in_app(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "asset" => true,
        "http" | "https" => matches!(url.host_str(), Some("127.0.0.1") | Some("tauri.localhost")),
        _ => false,
    }
}

fn stop(app: &AppHandle) {
    if let Some((mut child, lifeline)) = app.state::<Server>().0.lock().unwrap().take() {
        drop(lifeline);
        let _ = child.kill();
        let _ = child.wait();
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        // The folder picker behind the dashboard's "Browse" button.
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Server(Mutex::new(None)))
        .manage(PendingUpdate(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![update_status, set_check_at_launch, check_update, install_update])
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("fujin")
                .inner_size(1240.0, 820.0)
                .min_inner_size(420.0, 560.0)
                .center()
                .on_navigation(|url| {
                    let stay = stays_in_app(url);
                    if !stay {
                        open_external(url);
                    }
                    stay
                })
                .on_new_window(|url, _features| {
                    open_external(&url);
                    NewWindowResponse::Deny
                });
            // macOS keeps its frame and draws the traffic lights over the page's
            // title bar, centred in its 52px; elsewhere the frame is off and the
            // page draws the caption buttons (ui/window-chrome.js).
            #[cfg(target_os = "macos")]
            let window = window
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(tauri::LogicalPosition::new(16.0, 28.0));
            #[cfg(not(target_os = "macos"))]
            let window = window.decorations(false);
            window.build()?;

            let handle = app.handle().clone();
            thread::spawn(move || match start(&handle) {
                Ok(port) => {
                    let url = Url::parse(&format!("http://127.0.0.1:{port}/")).expect("valid URL");
                    if let Some(window) = handle.get_webview_window("main") {
                        let _ = window.navigate(url);
                    }
                }
                Err((title, detail)) => show_error(&handle, &title, &detail),
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building fujin desktop");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop(handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_dashboard_and_loader_stay_in_the_window() {
        let ok = |s: &str| stays_in_app(&Url::parse(s).unwrap());
        assert!(ok("http://127.0.0.1:4710/"));
        assert!(ok("tauri://localhost/index.html"));
        assert!(ok("http://tauri.localhost/index.html"));
        assert!(!ok("https://github.com/arbxz/fujin"));
        assert!(!ok("http://localhost.evil.example/"));
        assert!(!ok("file:///etc/passwd"));
    }

    // The dashboard runs on 127.0.0.1 at a port picked at launch. Its
    // capability has to match any such port, and nothing else.
    #[test]
    fn the_dashboard_capability_covers_the_dashboard_only() {
        let file: serde_json::Value = serde_json::from_str(include_str!("../capabilities/dashboard.json")).unwrap();
        let patterns: Vec<tauri::utils::url::UrlPattern> = file["remote"]["urls"]
            .as_array()
            .unwrap()
            .iter()
            .map(|u| u.as_str().unwrap().parse().unwrap())
            .collect();
        let allowed = |s: &str| patterns.iter().any(|p| p.test(&Url::parse(s).unwrap()));
        assert!(allowed("http://127.0.0.1:4710/"));
        assert!(allowed("http://127.0.0.1:64794/"));
        assert!(!allowed("http://localhost:4710/"));
        assert!(!allowed("https://github.com/arbxz/fujin"));
        assert!(!allowed("http://127.0.0.1.evil.example/"));
    }

    // arbxz, 2026-12-18: "Add folder" gained a folder picker. The dashboard may
    // open that one dialog; it gets no file access and nothing else new.
    #[test]
    fn the_dashboard_may_pick_a_folder_and_nothing_more() {
        let file: serde_json::Value = serde_json::from_str(include_str!("../capabilities/dashboard.json")).unwrap();
        let permissions: Vec<&str> = file["permissions"].as_array().unwrap().iter().map(|p| p.as_str().unwrap()).collect();
        assert!(permissions.contains(&"dialog:allow-open"));
        assert!(permissions.contains(&"core:window:allow-start-dragging"));
        let updates = ["allow-update-status", "allow-set-check-at-launch", "allow-check-update", "allow-install-update"];
        for p in &permissions {
            assert!(
                p.starts_with("core:window:allow-") || *p == "dialog:allow-open" || updates.contains(p),
                "unexpected dashboard permission {p}"
            );
        }
    }

    // arbxz, 2026-12-18: the updater must point at this repository's signed
    // releases, or the app would install nothing (no key) or the wrong thing.
    #[test]
    fn updates_come_signed_from_fujins_own_releases() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["bundle"]["createUpdaterArtifacts"], true);
        let updater = &conf["plugins"]["updater"];
        assert!(updater["pubkey"].as_str().is_some_and(|k| !k.is_empty()));
        assert_eq!(
            updater["endpoints"],
            serde_json::json!(["https://github.com/arbxz/fujin/releases/latest/download/latest.json"])
        );
    }

    // The installers stretch or refuse an image of the wrong size or format,
    // and only on the Windows runner, so check them here. Re-render them with
    // apps/desktop/installer/render.mjs.
    #[test]
    fn installer_images_exist_at_the_sizes_the_installers_want() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let size = |key: &str, path: &serde_json::Value| -> (u32, u32) {
            let bytes = fs::read(root.join(path.as_str().unwrap_or_else(|| panic!("{key} is not set"))))
                .unwrap_or_else(|e| panic!("{key}: {e}"));
            let u32_at = |at: usize, be: bool| {
                let b: [u8; 4] = bytes[at..at + 4].try_into().unwrap();
                if be { u32::from_be_bytes(b) } else { u32::from_le_bytes(b) }
            };
            if bytes.starts_with(b"BM") {
                assert_eq!(u16::from_le_bytes([bytes[28], bytes[29]]), 24, "{key} is not a 24-bit BMP");
                (u32_at(18, false), u32_at(22, false))
            } else {
                assert!(bytes.starts_with(b"\x89PNG"), "{key} is neither BMP nor PNG");
                (u32_at(16, true), u32_at(20, true))
            }
        };
        let (nsis, wix, dmg) = (&conf["bundle"]["windows"]["nsis"], &conf["bundle"]["windows"]["wix"], &conf["bundle"]["macOS"]["dmg"]);
        assert_eq!(size("nsis.headerImage", &nsis["headerImage"]), (150, 57));
        assert_eq!(size("nsis.uninstallerHeaderImage", &nsis["uninstallerHeaderImage"]), (150, 57));
        assert_eq!(size("nsis.sidebarImage", &nsis["sidebarImage"]), (164, 314));
        assert_eq!(size("wix.bannerPath", &wix["bannerPath"]), (493, 58));
        assert_eq!(size("wix.dialogImagePath", &wix["dialogImagePath"]), (493, 312));
        assert_eq!(size("dmg.background", &dmg["background"]), (660, 400));
        // Finder counts its 28-point title bar in the window size.
        assert_eq!((dmg["windowSize"]["width"].as_u64(), dmg["windowSize"]["height"].as_u64()), (Some(660), Some(428)));
        for key in ["installerIcon", "uninstallerIcon"] {
            assert!(root.join(nsis[key].as_str().unwrap()).is_file(), "nsis.{key} is missing");
        }
    }

    #[test]
    fn writing_a_setting_keeps_the_others() {
        let dir = std::env::temp_dir().join(format!("fujin-write-setting-{}", std::process::id()));
        let file = dir.join("settings.json");
        let _ = fs::remove_dir_all(&dir);
        // No file yet: it is created with the one key.
        write_setting(&file, "checkForUpdates", serde_json::Value::Bool(false)).unwrap();
        assert_eq!(read_settings(&file).unwrap().check_for_updates, Some(false));
        // An existing file keeps its other keys.
        fs::write(&file, r#"{"port":4810,"roots":["~/work"]}"#).unwrap();
        write_setting(&file, "checkForUpdates", serde_json::Value::Bool(true)).unwrap();
        let s = read_settings(&file).unwrap();
        assert_eq!((s.port, s.roots, s.check_for_updates), (Some(4810), vec!["~/work".to_owned()], Some(true)));
        // A file that isn't valid JSON is never overwritten.
        fs::write(&file, "{ port: oops").unwrap();
        assert!(write_setting(&file, "checkForUpdates", serde_json::Value::Bool(false)).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "{ port: oops");
        let _ = fs::remove_dir_all(&dir);
    }

    // Code review, 2026-12-10: with "port" set and another server already on
    // it, the window opened that server, since any accepted connection counted
    // as fujin being ready.
    #[test]
    fn a_port_someone_holds_is_not_free() {
        let held = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = held.local_addr().unwrap().port();
        assert!(!port_is_free(port));
        drop(held);
        assert!(port_is_free(port));
    }

    #[test]
    fn strips_colour_codes() {
        assert_eq!(strip_ansi("\u{1b}[32m✔\u{1b}[39m ready"), "✔ ready");
    }

    #[test]
    fn settings_default_when_missing() {
        let s = read_settings(Path::new("/nonexistent/settings.json")).unwrap();
        assert!(s.roots.is_empty() && s.config.is_none() && s.port.is_none());
    }

    #[test]
    fn settings_read_camel_case() {
        let dir = std::env::temp_dir().join(format!("fujin-desktop-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        fs::write(&file, r#"{"roots":["/a","/b"],"config":"/c.json","port":4810}"#).unwrap();
        let s = read_settings(&file).unwrap();
        assert_eq!(s.roots, vec!["/a", "/b"]);
        assert_eq!(s.config.as_deref(), Some("/c.json"));
        assert_eq!(s.port, Some(4810));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_settings_are_an_error_not_a_silent_default() {
        let dir = std::env::temp_dir().join(format!("fujin-desktop-bad-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        fs::write(&file, "{ roots: nope").unwrap();
        assert!(read_settings(&file).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn settings_from_before_the_rename_come_along_once() {
        let root = std::env::temp_dir().join(format!("fujin-legacy-{}", std::process::id()));
        let old = root.join(LEGACY_IDENTIFIER);
        let new = root.join("com.arbxz.fujin");
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("settings.json"), r#"{"port":4810}"#).unwrap();

        adopt_legacy_settings(&new);
        assert_eq!(read_settings(&new.join("settings.json")).unwrap().port, Some(4810));

        // Never over settings made since.
        fs::write(new.join("settings.json"), r#"{"port":4900}"#).unwrap();
        adopt_legacy_settings(&new);
        assert_eq!(read_settings(&new.join("settings.json")).unwrap().port, Some(4900));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finds_node_on_a_path() {
        let dir = std::env::temp_dir().join(format!("fujin-node-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let exe = if cfg!(windows) { "node.exe" } else { "node" };
        fs::write(dir.join(exe), "").unwrap();
        let path = std::env::join_paths([Path::new("/nonexistent"), dir.as_path()]).unwrap();
        assert_eq!(find_node(path.to_str().unwrap()), Some(dir.join(exe)));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn hands_node_an_ordinary_path() {
        assert_eq!(
            plain_path(Path::new(r"\\?\C:\Program Files\fujin\runtime\cli\index.mjs")),
            PathBuf::from(r"C:\Program Files\fujin\runtime\cli\index.mjs")
        );
        assert_eq!(
            plain_path(Path::new(r"\\?\UNC\server\share\cli\index.mjs")),
            PathBuf::from(r"\\server\share\cli\index.mjs")
        );
        assert_eq!(
            plain_path(Path::new("/Applications/fujin.app/cli/index.mjs")),
            PathBuf::from("/Applications/fujin.app/cli/index.mjs")
        );
    }
}
