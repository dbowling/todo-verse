const COMMANDS: &[&str] = &[
    "authorization_status",
    "request_access",
    "lists",
    "fetch",
    "save",
    "remove",
    "open",
    "open_privacy_settings",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
