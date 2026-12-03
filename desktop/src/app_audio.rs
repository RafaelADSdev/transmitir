mod loopback;

use std::{
    sync::{Arc, Mutex, mpsc},
    thread,
    time::Duration,
};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use windows_sys::{
    Wdk::System::SystemServices::RtlGetVersion,
    Win32::{
        Foundation::HWND,
        System::SystemInformation::OSVERSIONINFOW,
        UI::WindowsAndMessaging::{IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_YESNO, MessageBoxW},
    },
};

use self::loopback::{Catalog, Loopback, open_apps, scan_apps};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Request {
    List {
        id: u32,
    },
    Start {
        id: u32,
        apps: Vec<String>,
    },
    Update {
        id: u32,
        revision: u32,
        apps: Vec<String>,
    },
    Stop {
        id: u32,
    },
}

enum Command {
    List(u32),
    Tune {
        id: u32,
        revision: u32,
        apps: Vec<String>,
    },
    Stop,
}

pub enum Output {
    Message(Value),
    Confirm { id: u32, apps: Vec<String> },
    SamplesReady,
}

pub struct Bridge {
    commands: mpsc::Sender<Command>,
    samples: Arc<Mutex<Option<Value>>>,
    pending: Option<u32>,
    approved: Option<u32>,
}

impl Bridge {
    pub fn new(deliver: impl Fn(Output) + Send + 'static) -> Self {
        let (commands, receiver) = mpsc::channel();
        let samples = Arc::new(Mutex::new(None));
        let shared_samples = Arc::clone(&samples);
        thread::spawn(move || capture_loop(receiver, shared_samples, deliver));
        Self {
            commands,
            samples,
            pending: None,
            approved: None,
        }
    }

    pub fn request(&mut self, body: &str) -> Option<Output> {
        if body.len() > 4096 {
            return None;
        }
        match serde_json::from_str(body).ok()? {
            Request::List { id } => {
                let _ = self.commands.send(Command::List(id));
            }
            Request::Start { id, apps }
                if self.pending.is_none() && self.approved.is_none() && apps.len() <= 16 =>
            {
                self.pending = Some(id);
                return Some(Output::Confirm { id, apps });
            }
            Request::Update { id, revision, apps }
                if self.approved == Some(id) && apps.len() <= 16 =>
            {
                let _ = self.commands.send(Command::Tune { id, revision, apps });
            }
            Request::Stop { id } if self.approved == Some(id) || self.pending == Some(id) => {
                self.stop()
            }
            _ => {}
        }
        None
    }

    pub fn stop(&mut self) {
        self.pending = None;
        if self.approved.take().is_some() {
            let _ = self.commands.send(Command::Stop);
        }
    }

    pub fn awaiting(&self, id: u32) -> bool {
        self.pending == Some(id)
    }

    pub fn authorize(&mut self, id: u32, apps: Vec<String>, allowed: bool) -> Option<Value> {
        if !self.awaiting(id) {
            return None;
        }
        self.pending = None;
        if !allowed {
            return Some(json!({ "type": "status", "id": id, "state": "declined" }));
        }
        self.approved = Some(id);
        let _ = self.commands.send(Command::Tune {
            id,
            revision: 0,
            apps,
        });
        None
    }

    pub fn sample_queue(&self) -> Arc<Mutex<Option<Value>>> {
        Arc::clone(&self.samples)
    }
}

pub fn supported() -> bool {
    let mut version = OSVERSIONINFOW {
        dwOSVersionInfoSize: size_of::<OSVERSIONINFOW>() as u32,
        ..Default::default()
    };
    // Process loopback is available starting with Windows build 20348.
    (unsafe { RtlGetVersion(&mut version) }) == 0 && version.dwBuildNumber >= 20348
}

pub fn confirm_audio(owner: HWND) -> bool {
    let title: Vec<u16> = "Sofá On · Som da transmissão\0".encode_utf16().collect();
    let message: Vec<u16> = "Compartilhar o som dos aplicativos selecionados com quem está na sala?\n\nVocê pode mudar a seleção durante a transmissão. O som do seu computador e o microfone continuam com os controles de sempre.\0"
        .encode_utf16().collect();
    (unsafe {
        MessageBoxW(
            owner,
            message.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2,
        )
    }) == IDYES
}

fn capture_loop(
    receiver: mpsc::Receiver<Command>,
    samples: Arc<Mutex<Option<Value>>>,
    deliver: impl Fn(Output),
) {
    let ready = wasapi::initialize_mta().is_ok();
    let mut catalogue = Catalog::default();
    let mut streams = Vec::<Loopback>::new();
    let mut share = (0, 0);
    loop {
        let command = if streams.is_empty() {
            receiver.recv().ok()
        } else {
            match receiver.recv_timeout(Duration::from_millis(20)) {
                Ok(command) => Some(command),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(data) = next_samples(&mut streams, share) {
                        let mut pending = samples.lock().expect("audio samples");
                        let wake = pending.is_none();
                        *pending = Some(data);
                        drop(pending);
                        if wake {
                            deliver(Output::SamplesReady);
                        }
                    }
                    continue;
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => None,
            }
        };
        match command {
            Some(Command::List(id)) => {
                let discovered = ready.then(scan_apps).flatten();
                let ok = discovered.is_some();
                if let Some(apps) = discovered {
                    catalogue = apps;
                }
                let apps: Vec<_> = catalogue
                    .apps
                    .iter()
                    .map(|(id, app)| json!({ "id": id, "name": app.name }))
                    .collect();
                deliver(Output::Message(
                    json!({ "type": "apps", "id": id, "apps": apps, "ok": ok }),
                ));
            }
            Some(Command::Tune { id, revision, apps }) => {
                share = (id, revision);
                let (next, incomplete) = open_apps(&catalogue, &apps, streams);
                streams = next;
                deliver(Output::Message(json!({
                    "type": "status", "id": id, "revision": revision,
                    "state": if !ready || incomplete { "partial" } else { "ready" },
                })));
            }
            Some(Command::Stop) => streams.clear(),
            None => break,
        }
    }
    drop(streams);
    drop(catalogue);
    if ready {
        // This worker owns the COM apartment and all audio clients in it.
        unsafe { wasapi::deinitialize() };
    }
}

fn next_samples(streams: &mut Vec<Loopback>, (id, revision): (u32, u32)) -> Option<Value> {
    let mut chunks = Vec::new();
    streams.retain_mut(|stream| {
        let pid = stream.pid;
        match stream.packets() {
            Ok(pcm) => {
                if !pcm.is_empty() {
                    chunks.push(json!({ "pid": pid, "pcm": STANDARD.encode(pcm) }));
                }
                true
            }
            Err(_) => false,
        }
    });
    (!chunks.is_empty())
        .then(|| json!({ "type": "samples", "id": id, "revision": revision, "chunks": chunks }))
}
