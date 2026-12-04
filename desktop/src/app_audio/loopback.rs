use std::{
    collections::{BTreeMap, HashMap, HashSet, VecDeque},
    os::windows::io::{FromRawHandle, OwnedHandle},
};

use wasapi::{
    AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, Handle, SampleType, SessionState,
    StreamMode, WaveFormat,
};
use windows_sys::Win32::{
    Foundation::INVALID_HANDLE_VALUE,
    System::{
        Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
            TH32CS_SNAPPROCESS,
        },
        Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    },
};

const SAMPLE_RATE: usize = 48_000;
const MAX_PACKET_BYTES: usize = SAMPLE_RATE * 4 / 10;

struct Process {
    pid: u32,
    handle: OwnedHandle,
}

pub struct App {
    pub name: String,
    processes: Vec<Process>,
}

#[derive(Default)]
pub struct Catalog {
    pub apps: BTreeMap<String, App>,
    parents: HashMap<u32, u32>,
}

pub fn scan_apps() -> Option<Catalog> {
    let devices = DeviceEnumerator::new()
        .ok()?
        .get_device_collection(Direction::Render)
        .ok()?;
    let mut sounds = HashSet::new();
    for device in (&devices).into_iter().flatten() {
        let Ok(manager) = device.get_iaudiosessionmanager() else {
            continue;
        };
        let Ok(sessions) = manager.get_audiosessionenumerator() else {
            continue;
        };
        for session in (&sessions).into_iter().flatten() {
            if session
                .get_state()
                .is_ok_and(|state| state != SessionState::Expired)
                && let Ok(pid) = session.get_process_id()
                && pid != 0
                && pid != std::process::id()
            {
                sounds.insert(pid);
            }
        }
    }
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot == INVALID_HANDLE_VALUE {
        return None;
    }
    let _snapshot = unsafe { OwnedHandle::from_raw_handle(snapshot) };
    let mut catalogue = Catalog::default();
    let mut discord_processes = HashSet::new();
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    if unsafe { Process32FirstW(snapshot, &mut entry) } == 0 {
        return None;
    }
    loop {
        let pid = entry.th32ProcessID;
        catalogue.parents.insert(pid, entry.th32ParentProcessID);
        let name_end = entry
            .szExeFile
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(entry.szExeFile.len());
        let name = String::from_utf16_lossy(&entry.szExeFile[..name_end]);
        let id = name.to_lowercase();
        if matches!(
            id.as_str(),
            "discord.exe" | "discordptb.exe" | "discordcanary.exe" | "discorddevelopment.exe"
        ) {
            discord_processes.insert(pid);
        } else if sounds.contains(&pid) {
            if !matches!(id.as_str(), "" | "msedgewebview2.exe" | "svchost.exe") {
                let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
                if !handle.is_null() {
                    // Keep the process object alive so a stale selection cannot point to a reused PID.
                    let handle = unsafe { OwnedHandle::from_raw_handle(handle) };
                    let name = name.trim_end_matches(".exe").to_owned();
                    catalogue
                        .apps
                        .entry(id)
                        .or_insert_with(|| App {
                            name,
                            processes: Vec::new(),
                        })
                        .processes
                        .push(Process { pid, handle });
                }
            }
        }
        if unsafe { Process32NextW(snapshot, &mut entry) } == 0 {
            break;
        }
    }

    // WASAPI includes child processes, so neither Discord's ancestors nor its descendants are safe to open.
    let parents = &catalogue.parents;
    let discord_ancestors: HashSet<_> = discord_processes
        .iter()
        .flat_map(|&pid| ancestors(pid, parents))
        .collect();
    catalogue.apps.retain(|_, app| {
        app.processes.retain(|process| {
            !discord_ancestors.contains(&process.pid)
                && !ancestors(process.pid, parents).any(|pid| discord_processes.contains(&pid))
        });
        !app.processes.is_empty()
    });
    Some(catalogue)
}

fn ancestors(pid: u32, parents: &HashMap<u32, u32>) -> impl Iterator<Item = u32> + '_ {
    std::iter::successors(parents.get(&pid).copied(), move |parent| {
        parents.get(parent).copied()
    })
    .take(64)
}

pub fn open_apps(
    catalogue: &Catalog,
    apps: Option<&[String]>,
    mut previous: Vec<Loopback>,
) -> (Vec<Loopback>, bool) {
    let (selected, excluded): (Vec<_>, Vec<_>) = catalogue
        .apps
        .iter()
        .partition(|(id, _)| apps.is_none_or(|apps| apps.contains(id)));
    let selected: Vec<_> = selected
        .into_iter()
        .flat_map(|(_, app)| &app.processes)
        .collect();
    let blocked: HashSet<_> = excluded
        .into_iter()
        .flat_map(|(_, app)| &app.processes)
        .flat_map(|process| ancestors(process.pid, &catalogue.parents))
        .collect();
    let eligible: HashSet<_> = selected
        .iter()
        .map(|process| process.pid)
        .filter(|pid| !blocked.contains(pid))
        .collect();
    let mut incomplete = apps
        .is_some_and(|apps| apps.iter().any(|id| !catalogue.apps.contains_key(id)))
        || eligible.len() != selected.len();
    let mut opened = Vec::new();
    for process in selected {
        // Including a parent's tree already includes its child; skip duplicate capture.
        if !eligible.contains(&process.pid)
            || ancestors(process.pid, &catalogue.parents).any(|pid| eligible.contains(&pid))
        {
            continue;
        }
        if opened.len() >= 24 {
            incomplete = true;
            break;
        }
        let stream = previous
            .iter()
            .position(|stream| stream.pid == process.pid)
            .map(|index| previous.swap_remove(index))
            .or_else(|| Loopback::open(process));
        if let Some(stream) = stream {
            opened.push(stream);
        } else {
            incomplete = true;
        }
    }
    (opened, incomplete)
}

pub struct Loopback {
    pub pid: u32,
    client: AudioClient,
    capture: AudioCaptureClient,
    _event: Handle,
    _process: OwnedHandle,
    samples: VecDeque<u8>,
}

impl Loopback {
    fn open(process: &Process) -> Option<Self> {
        let handle = process.handle.try_clone().ok()?;
        let mut client = AudioClient::new_application_loopback_client(process.pid, true).ok()?;
        let format = WaveFormat::new(16, 16, SampleType::Int, SAMPLE_RATE, 2, None)
            .to_waveformatex()
            .ok()?;
        let mode = StreamMode::EventsShared {
            autoconvert: true,
            buffer_duration_hns: 200_000,
        };
        client
            .initialize_client(&format, Direction::Capture, mode, None)
            .ok()?;
        let event = client.set_get_eventhandle().ok()?;
        let capture = client.get_audiocaptureclient().ok()?;
        client.start_stream().ok()?;
        Some(Self {
            pid: process.pid,
            client,
            capture,
            _event: event,
            _process: handle,
            samples: VecDeque::with_capacity(MAX_PACKET_BYTES),
        })
    }

    pub fn packets(&mut self) -> Result<&[u8], wasapi::WasapiError> {
        self.samples.clear();
        for _ in 0..12 {
            if self.capture.get_next_packet_size()?.unwrap_or(0) == 0 {
                break;
            }
            self.capture.read_from_device_to_deque(&mut self.samples)?;
            let excess = self.samples.len().saturating_sub(MAX_PACKET_BYTES);
            self.samples.drain(..excess);
        }
        Ok(self.samples.make_contiguous())
    }
}

impl Drop for Loopback {
    fn drop(&mut self) {
        let _ = self.client.stop_stream();
    }
}
