#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{env, error::Error, path::PathBuf};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Icon, WindowBuilder},
};
use url::Url;
use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

const DEFAULT_SERVER: &str = "https://grupo.srv1113578.stayx.cloud/";
const APP_NAME: &str = "Sofá On";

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
    let event_loop = EventLoop::new();
    let icon = Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new()
        .with_title(APP_NAME)
        .with_window_icon(icon.clone())
        .with_taskbar_icon(icon)
        .with_inner_size(LogicalSize::new(1150, 780))
        .with_min_inner_size(LogicalSize::new(360, 480))
        .build(&event_loop)?;
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(url.as_str())
        .with_navigation_handler(move |next| {
            Url::parse(&next).is_ok_and(|target| target.origin() == allowed_origin)
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_clipboard(true)
        .with_background_color((10, 9, 13, 255))
        .build(&window)?;

    event_loop.run(move |event, _, flow| {
        let _keep_webview_alive = &webview;
        *flow = ControlFlow::Wait;
        if matches!(
            event,
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            }
        ) {
            *flow = ControlFlow::Exit;
        }
    });
}
