#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod google;

use std::{
    cell::RefCell,
    env,
    error::Error,
    path::PathBuf,
    sync::mpsc::{self, TryRecvError},
    thread,
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Icon, WindowBuilder},
};
use url::Url;
use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

const DEFAULT_SERVER: &str = "https://grupo.srv1113578.stayx.cloud/";
const APP_NAME: &str = "Sofá On";

struct GoogleResult {
    challenge: String,
    ticket: Option<String>,
}

fn main() {
    if let Err(error) = run() {
        let title: Vec<u16> = format!("{APP_NAME}\0").encode_utf16().collect();
        let message: Vec<u16> = format!("Não foi possível abrir o {APP_NAME}.\n\n{error}\0")
            .encode_utf16()
            .collect();
        // Both buffers are null-terminated and owned until the dialog closes.
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                message.as_ptr(),
                title.as_ptr(),
                MB_OK | MB_ICONERROR,
            )
        };
    }
}

fn run() -> Result<(), Box<dyn Error>> {
    let mut args = env::args().skip(1);
    let server = match (args.next().as_deref(), args.next(), args.next()) {
        (None, None, None) => DEFAULT_SERVER.to_owned(),
        (Some("--server"), Some(server), None) => server,
        _ => return Err("Use --server https://endereço/ para selecionar outro servidor.".into()),
    };
    let url = Url::parse(&server)?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err(
            "O servidor deve usar HTTPS. HTTP é permitido apenas no próprio computador.".into(),
        );
    }
    if url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() {
        return Err("Digite o endereço do servidor sem credenciais.".into());
    }
    let allowed_origin = url.origin();
    let data_dir = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("Pasta de dados indisponível")?)
        .join("PiikGrupo")
        .join("WebView2");
    let mut context = WebContext::new(Some(data_dir));
    let event_loop = EventLoopBuilder::<GoogleResult>::with_user_event().build();
    let icon = Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new()
        .with_title(APP_NAME)
        .with_window_icon(icon.clone())
        .with_taskbar_icon(icon)
        .with_inner_size(LogicalSize::new(1150, 780))
        .with_min_inner_size(LogicalSize::new(360, 480))
        .build(&event_loop)?;
    let google_url = url.join("/auth/google/windows")?;
    let google_origin = allowed_origin.clone();
    let google_events = event_loop.create_proxy();
    let google_login = RefCell::new(None);
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(url.as_str())
        .with_navigation_handler(move |next| {
            Url::parse(&next).is_ok_and(|target| target.origin() == allowed_origin)
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_initialization_script(
            "Object.defineProperty(window, 'sofaOnWindowsGoogle', { value: true });",
        )
        .with_ipc_handler(move |request| {
            if !Url::parse(&request.uri().to_string())
                .is_ok_and(|caller| caller.origin() == google_origin)
            {
                return;
            }
            if request.body() == "cancel-google" {
                google_login.replace(None);
                return;
            }
            let Some(challenge) = request
                .body()
                .strip_prefix("sign-in-google:")
                .filter(|value| google::is_secret(value))
            else {
                return;
            };
            let (active, cancelled) = mpsc::channel();
            google_login.replace(Some(active));
            let listener = google::open_browser(google_url.clone(), challenge);
            let challenge = challenge.to_owned();
            let events = google_events.clone();
            thread::spawn(move || {
                let ticket = listener
                    .and_then(|listener| google::wait_for_return(listener, &challenge, &cancelled));
                if matches!(cancelled.try_recv(), Err(TryRecvError::Empty)) {
                    let _ = events.send_event(GoogleResult { challenge, ticket });
                }
            });
        })
        .with_clipboard(true)
        .with_background_color((10, 9, 13, 255))
        .build(&window)?;

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(GoogleResult { challenge, ticket }) => {
                // Both values have been validated as base64url by the native bridge.
                let ticket = ticket.map_or_else(|| "null".to_owned(), |value| format!("'{value}'"));
                let _ = webview.evaluate_script(&format!(
                    "window.dispatchEvent(new CustomEvent('sofa-on-google-result', {{ detail: {{ challenge: '{challenge}', ticket: {ticket} }} }}));"
                ));
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            _ => {}
        }
    });
}
