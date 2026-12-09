//! Panel que se despliega desde el notch: chat, música, agentes, Claude, Dota, Discord, audio, GitHub, mercado y foco.
use crate::dota::{self, Catalog, Hero};
use crate::services::*;
use crate::vision::{Scanner, Seen, enemy_on_right};
use crate::{Notch, OPEN_H, OPEN_W, FLARE, answer, close_all, refresh_labels, sprite};
use gtk::prelude::*;
use indexmap::IndexMap;
use serde_json::{Value, json};
use std::cell::{Cell, OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::process::{Command, Stdio};
use std::rc::Rc;
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

pub const CSS: &str = r#"
window { background: transparent; }
* { font-family: system-ui, sans-serif; }
.pill, .pill:hover { background: transparent; border: none; padding: 0; min-height: 0; box-shadow: none; }
.pill { color: #a3a3a3; font-size: 12px; font-weight: 700; }
.pill:hover { color: #ffffff; }
.panel { color: #f5f5f5; font-size: 13px; }
.panel button {
  background: transparent; border: none; box-shadow: none; border-radius: 10px;
  color: #a3a3a3; padding: 6px 10px; min-height: 0; min-width: 0; font-weight: 700;
}
.panel button:hover { background: #181818; color: #ffffff; }
.panel button:disabled { color: #3a3a3a; }
.panel button.tab { font-size: 12px; padding: 5px 5px; }
.panel button.small { font-size: 11px; padding: 3px 8px; border: 1px solid #2a2a2a; }
.panel button.mute { font-family: "JetBrainsMono Nerd Font"; font-size: 16px; padding: 2px 8px; }
.panel button.mute.on { color: #ef4444; }
.time { color: #f5f5f5; font-weight: 800; }
.panel button.voice { font-family: "JetBrainsMono Nerd Font"; font-size: 34px; padding: 10px 30px; border: 1px solid #2a2a2a; }
.panel button.voice.off { background: #991b1b; color: #ffffff; border-color: #dc2626; }
.panel button.tab.active { background: #991b1b; color: #ffffff; }
.panel button.solid { background: #dc2626; color: #ffffff; }
.panel button.solid:hover { background: #ef4444; }
.panel button.line { border: 1px solid #2a2a2a; }
.panel button.icon { font-family: "JetBrainsMono Nerd Font"; font-size: 20px; padding: 6px 12px; }
.panel button.icon.on { color: #ef4444; }
.panel button.toggle.on { background: #7f1d1d; color: #ffffff; }
.panel button.row { padding: 3px 8px; }
.panel entry {
  background: #181818; color: #f5f5f5; border: 1px solid #2a2a2a; border-radius: 10px;
  padding: 7px 10px; box-shadow: none; min-height: 0; caret-color: #ef4444;
}
.panel entry:focus { border-color: #dc2626; }
.tile { color: #a3a3a3; font-size: 10px; }
.big { font-size: 19px; font-weight: 800; }
.huge { font-size: 44px; font-weight: 800; color: #f5f5f5; }
.dim { color: #8a8a8a; font-size: 12px; }
.up { color: #f5f5f5; font-weight: 800; }
.down { color: #ef4444; font-weight: 800; }
.k-card {
  background-image: linear-gradient(144deg, rgba(70,70,70,0.22), transparent 66%); background-color: rgba(22,22,22,0.62);
  border: 1px solid rgba(255,255,255,0.16); border-radius: 14px; padding: 7px 10px; color: #f7f7f7;
  box-shadow: inset 0 1px 1px rgba(255,255,255,0.3), inset 0 -1px 1px rgba(0,0,0,0.5);
}
.k-card.ink { background-image: none; background-color: #f7f7f7; color: #0b0b0b; }
.k-card.red { background-image: linear-gradient(145deg, #c4000f, #6a0008); color: #ffffff; border-color: rgba(255,140,140,0.5); }
.k-t { font-size: 10px; font-weight: 700; }
.k-v { font-size: 20px; font-weight: 800; }
.k-c { font-size: 9px; opacity: 0.7; }
.k-arrow { background-color: #f7f7f7; color: #0b0b0b; border-radius: 12px; font-size: 26px; font-weight: 900; padding: 2px 12px; }
.k-arrow.down { background-color: #ff2b3a; color: #ffffff; }
.k-word { font-size: 30px; font-weight: 800; color: #f7f7f7; }
.k-word.down { color: #ff2b3a; }
.k-vote { background-color: rgba(40,40,40,0.5); border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 2px 6px; font-size: 10px; font-weight: 700; }
.k-vote.down { color: #ff2b3a; }
.k-vote.none { opacity: 0.55; }
.k-pill { background-color: #f7f7f7; color: #0b0b0b; border-radius: 999px; padding: 2px 6px; font-size: 9px; font-weight: 800; }
.k-pill.no { background-color: #ff2b3a; color: #ffffff; }
.k-pill.backfill { opacity: 0.45; }
progressbar.ink progress { background: #f7f7f7; }
progressbar.k trough { background: rgba(255,255,255,0.12); min-height: 8px; border-radius: 4px; }
progressbar.k progress { min-height: 8px; border-radius: 4px; }
progressbar.k progress { background: #ff2b3a; }
progressbar.k.ink progress { background: #f7f7f7; }
.head { color: #dc2626; font-size: 12px; font-weight: 800; }
.cmd {
  background: #181818; color: #f5f5f5; border-radius: 8px; padding: 7px 9px;
  font-family: "JetBrainsMono Nerd Font", monospace; font-size: 12px;
}
progressbar trough { background: #2a2a2a; border: none; border-radius: 3px; min-height: 6px; }
progressbar progress { background: #dc2626; border: none; border-radius: 3px; min-height: 6px; }
scale trough { background: #2a2a2a; border: none; border-radius: 3px; min-height: 4px; }
scale highlight { background: #dc2626; border: none; border-radius: 3px; }
scale slider { background: #f5f5f5; border: none; min-width: 11px; min-height: 11px; margin: -4px; box-shadow: none; }
"#;

const I_PREV: &str = "\u{F04AE}";
const I_PLAY: &str = "\u{F040A}";
const I_PAUSE: &str = "\u{F03E4}";
const I_NEXT: &str = "\u{F04AD}";
const I_SHUFFLE: &str = "\u{F049D}";
const I_LOOP: &str = "\u{F0456}";
const I_CLOSE: &str = "\u{F0156}";
const I_MIC: &str = "\u{F036C}";
const I_MIC_OFF: &str = "\u{F036D}";
const I_EARS: &str = "\u{F02CB}";
const I_EARS_OFF: &str = "\u{F07CE}";
const I_VOLUME: &str = "\u{F057E}";
const I_VOLUME_OFF: &str = "\u{F0581}";
const I_CLEAR: &str = "\u{F00E2}";
const I_WEB: &str = "\u{F03CC}";

const TABS: &[(&str, &str)] = &[
    ("demon", "Demon"), ("music", "Música"), ("agents", "Agentes"), ("claude", "Claude"), ("dota", "Dota"),
    ("discord", "Discord"), ("audio", "Audio"), ("github", "GitHub"), ("market", "Mercado"), ("focus", "Foco"),
];

pub enum Ev {
    Island(Value),
    Say(String),
    Done,
}

pub static EVENTS: OnceLock<async_channel::Sender<Ev>> = OnceLock::new();
static RECEIVER: OnceLock<async_channel::Receiver<Ev>> = OnceLock::new();
static SCANNER: OnceLock<Scanner> = OnceLock::new();
static HISTORY: Mutex<Vec<Value>> = Mutex::new(vec![]);

type Job = Box<dyn FnOnce() + Send>;
static IMAGES: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();
static AUDIO: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();

fn worker_pool(threads: usize) -> Mutex<Sender<Job>> {
    let (tx, rx) = channel::<Job>();
    let rx = Arc::new(Mutex::new(rx));
    for _ in 0..threads {
        let rx = rx.clone();
        std::thread::spawn(move || {
            loop {
                let job = rx.lock().ok().and_then(|r| r.recv().ok());
                match job {
                    Some(job) => job(),
                    None => return,
                }
            }
        });
    }
    Mutex::new(tx)
}

fn submit(pool: &'static OnceLock<Mutex<Sender<Job>>>, threads: usize, job: Job) {
    if let Ok(tx) = pool.get_or_init(|| worker_pool(threads)).lock() {
        let _ = tx.send(job);
    }
}

fn audio_job(job: impl FnOnce() + Send + 'static) {
    submit(&AUDIO, 1, Box::new(job)); // uno solo: el último valor del deslizador debe llegar el último
}

pub fn events() -> async_channel::Receiver<Ev> {
    RECEIVER.get().expect("canal creado").clone()
}

pub fn scanner() -> &'static Scanner {
    SCANNER.get_or_init(Scanner::default)
}

fn emit(event: Ev) {
    if let Some(tx) = EVENTS.get() {
        let _ = tx.send_blocking(event);
    }
}

struct ListBox {
    root: gtk::Box,
    shown: RefCell<Option<String>>,
}

#[derive(Default)]
pub struct DraftState {
    enemies: Vec<i64>,
    allies: Vec<i64>,
    bans: Vec<i64>,
    owned: Vec<String>,
    me: Option<i64>,
}

struct AudioRow {
    scale: gtk::Scale,
    percent: gtk::Label,
    button: gtk::Button,
    mute: Rc<Cell<bool>>,
}

type Refresh = Rc<dyn Fn(i64) -> String>;

pub struct Ui {
    pub panel: gtk::Box,
    demo: bool,
    pub notches: RefCell<Vec<&'static Notch>>,
    pub sprites: RefCell<Vec<gtk::DrawingArea>>,
    pub frame: Cell<u64>,
    pub state: RefCell<String>,
    pub server_label: RefCell<String>,
    pub commands: RefCell<Vec<String>>,
    pub claude_req: RefCell<Option<Value>>,
    pub claude_sessions: RefCell<Vec<Value>>,
    pub approval_view: RefCell<Option<String>>,
    pub ask_id: Cell<i64>,
    pub pinned: Cell<bool>,
    pub auto_opened: Cell<bool>,
    pub game_model: RefCell<Option<String>>,
    pub game_window: RefCell<Option<GameWindow>>,
    pub discord: RefCell<Option<Discord>>,
    pub want_mic: Cell<Option<bool>>,
    pub want_deaf: Cell<Option<bool>>,
    pub return_tab: RefCell<Option<String>>,
    busy: RefCell<HashSet<String>>,

    pub current: RefCell<String>,
    tab_buttons: Vec<(&'static str, gtk::Button)>,
    stack: gtk::Stack,
    last_refresh: RefCell<HashMap<String, Instant>>,
    lists: HashMap<&'static str, ListBox>,

    scroller: gtk::ScrolledWindow,
    transcript: gtk::Label,
    approval: gtk::Box,
    approval_title: gtk::Label,
    approval_cmds: gtk::Box,
    code_mode: Cell<bool>,
    code_button: gtk::Button,
    pub entry: gtk::Entry,
    send_button: gtk::Button,

    pub music: RefCell<Option<Music>>,
    art_url: RefCell<Option<String>>,
    pub seeking: Cell<bool>,
    art: gtk::Image,
    m_title: gtk::Label,
    m_artist: gtk::Label,
    m_seek: gtk::Scale,
    m_time: gtk::Label,
    m_shuffle: gtk::Button,
    m_prev: gtk::Button,
    m_play: gtk::Button,
    m_next: gtk::Button,
    m_loop: gtk::Button,
    m_volume: gtk::Scale,
    m_open: gtk::Button,

    a_rows: RefCell<HashMap<String, AudioRow>>,
    a_drag: RefCell<Option<gtk::Scale>>,

    v_mic: gtk::Button,
    v_deaf: gtk::Button,
    v_status: gtk::Label,
    v_note: gtk::Label,

    d_catalog: RefCell<Catalog>,
    d_state: RefCell<DraftState>,
    d_mode: RefCell<String>,
    d_current: RefCell<String>,
    d_role: Cell<usize>,
    d_generation: Cell<u64>,
    d_pending: Cell<bool>,
    d_live: RefCell<Option<Value>>,
    d_auto: RefCell<HashSet<i64>>,
    d_rejected: RefCell<HashSet<i64>>,
    d_pixbufs: RefCell<HashMap<(String, String, i32, i32), gdk_pixbuf::Pixbuf>>,
    d_clock: Cell<Option<i64>>,
    d_roshan: Cell<Option<i64>>,
    d_buybacks: RefCell<HashMap<i64, i64>>,
    d_times: RefCell<Vec<(gtk::Label, Refresh)>>,
    d_entry: gtk::Entry,
    d_side: gtk::Box,
    d_modes: Vec<(&'static str, gtk::Button)>,
    d_views: Vec<(&'static str, gtk::Button)>,
    d_role_button: gtk::Button,

    pub focus_left: Cell<i64>,
    focus_total: Cell<i64>,
    pub focus_running: Cell<bool>,
    f_time: gtk::Label,
    f_start: gtk::Button,
}

thread_local! {
    static UI: OnceCell<&'static Ui> = const { OnceCell::new() };
}

pub fn ui() -> &'static Ui {
    UI.with(|c| *c.get().expect("interfaz creada"))
}

// ── Piezas de interfaz ──

pub fn label(text: &str, css: Option<&str>) -> gtk::Label {
    let w = gtk::Label::new(None);
    w.set_xalign(0.0);
    w.set_text(text); // set_text: nada externo se interpreta como markup
    if let Some(css) = css {
        w.style_context().add_class(css);
    }
    w
}

fn ellipsized(text: &str, css: Option<&str>) -> gtk::Label {
    let w = label(text, css);
    w.set_ellipsize(pango::EllipsizeMode::End);
    w
}

fn wrapped(text: &str, css: Option<&str>) -> gtk::Label {
    let w = label(text, css);
    w.set_line_wrap(true);
    w
}

fn button(text: &str, css: &[&str], tip: Option<&str>, callback: impl Fn() + 'static) -> gtk::Button {
    let b = gtk::Button::with_label(text);
    css.iter().for_each(|c| b.style_context().add_class(c));
    b.set_tooltip_text(tip);
    b.connect_clicked(move |_| callback());
    b
}

fn css_toggle(widget: &impl IsA<gtk::Widget>, name: &str, on: bool) {
    let ctx = widget.style_context();
    if on { ctx.add_class(name) } else { ctx.remove_class(name) }
}

fn hbox(spacing: i32) -> gtk::Box {
    gtk::Box::new(gtk::Orientation::Horizontal, spacing)
}

fn vbox(spacing: i32) -> gtk::Box {
    gtk::Box::new(gtk::Orientation::Vertical, spacing)
}

fn fixed(parent: &gtk::Box, child: &impl IsA<gtk::Widget>) {
    parent.pack_start(child, false, false, 0);
}

fn grow(parent: &gtk::Box, child: &impl IsA<gtk::Widget>) {
    parent.pack_start(child, true, true, 0);
}

fn scroller() -> gtk::ScrolledWindow {
    let s = gtk::ScrolledWindow::new(None::<&gtk::Adjustment>, None::<&gtk::Adjustment>);
    s.set_policy(gtk::PolicyType::Never, gtk::PolicyType::Automatic);
    s
}

fn clear(container: &gtk::Box) {
    container.children().iter().for_each(|c| container.remove(c));
}

fn slider(min: f64, max: f64, step: f64) -> gtk::Scale {
    let s = gtk::Scale::with_range(gtk::Orientation::Horizontal, min, max, step);
    s.set_draw_value(false);
    s
}

pub fn sprite_area(size: i32) -> gtk::DrawingArea {
    let area = gtk::DrawingArea::new();
    area.set_size_request(size, size);
    let start = Instant::now();
    area.connect_draw(move |_, cr| {
        let u = ui();
        sprite::paint(cr, f64::from(size), &u.state.borrow(), start.elapsed().as_secs_f64(), headphones());
        glib::Propagation::Proceed
    });
    SPRITES.with(|s| s.borrow_mut().push(area.clone()));
    area
}

thread_local! {
    static SPRITES: RefCell<Vec<gtk::DrawingArea>> = const { RefCell::new(vec![]) };
}

fn headphones() -> bool {
    ui().music.borrow().as_ref().is_some_and(|m| m.status == "Playing")
}

/// Trabajo en otro hilo; el resultado vuelve al hilo de la interfaz. Una clave no se solapa consigo misma.
pub fn bg<T: Send + 'static>(key: &str, work: impl FnOnce() -> T + Send + 'static, done: impl FnOnce(Option<T>) + 'static) {
    let u = ui();
    if u.demo || !u.busy.borrow_mut().insert(key.to_string()) {
        return;
    }
    let key = key.to_string();
    let (tx, rx) = async_channel::bounded(1);
    std::thread::spawn(move || {
        let _ = tx.send_blocking(work());
    });
    glib::spawn_future_local(async move {
        let result = rx.recv().await.ok(); // si el hilo falla, llega como "sin datos"
        ui().busy.borrow_mut().remove(&key);
        done(result);
    });
}

fn detached(program: &str, args: &[&str]) {
    use std::os::unix::process::CommandExt;
    let started = Command::new(program).args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).process_group(0).spawn();
    if let Ok(mut child) = started {
        std::thread::spawn(move || child.wait());
    }
}

const KALSHI_PANEL: &str = "http://127.0.0.1:5173/";

fn open_url(url: &str) {
    if url.starts_with("https://github.com/") || url.starts_with("https://dotapicks.com/") || url == KALSHI_PANEL {
        detached("xdg-open", &[url]);
    }
}

fn focus_window(address: &str) {
    let hex = address.strip_prefix("0x").is_some_and(|h| !h.is_empty() && h.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    if hex {
        run(&["hyprctl", "dispatch", &format!("hl.dsp.focus({{ window = \"address:{address}\" }})")], 4.0);
    }
}

fn open_app() {
    detached(&home().join(".config/hypr/scripts/demon-gpt.sh").to_string_lossy(), &[]);
}

fn state_file() -> std::path::PathBuf {
    home().join(".cache/demon-gpt/notch.json")
}

fn saved_tab() -> String {
    let saved: Option<Value> = std::fs::read_to_string(state_file()).ok().and_then(|s| serde_json::from_str(&s).ok());
    saved
        .and_then(|v| v["tab"].as_str().map(str::to_string))
        .filter(|t| TABS.iter().any(|(k, _)| k == t))
        .unwrap_or_else(|| "demon".into())
}

// ── Construcción ──

fn build_list(key: &'static str, lists: &mut HashMap<&'static str, ListBox>) -> gtk::ScrolledWindow {
    let scroll = scroller();
    let root = vbox(2);
    fixed(&root, &label("Cargando…", Some("dim")));
    scroll.add(&root);
    lists.insert(key, ListBox { root, shown: RefCell::new(None) });
    scroll
}

pub fn build_ui(demo: bool) -> &'static Ui {
    let (tx, rx) = async_channel::unbounded();
    let _ = EVENTS.set(tx);
    let _ = RECEIVER.set(rx);
    let mut lists = HashMap::new();
    let panel = vbox(10);
    panel.style_context().add_class("panel");

    let bar = hbox(4);
    let mut tab_buttons = vec![];
    for (key, name) in TABS {
        let b = button(name, &["tab"], None, move || select_tab(key));
        fixed(&bar, &b);
        tab_buttons.push((*key, b));
    }
    bar.pack_end(&button(I_CLOSE, &["icon"], Some("Cerrar (Esc)"), close_all), false, false, 0);
    fixed(&panel, &bar);
    let stack = gtk::Stack::new();
    stack.set_transition_type(gtk::StackTransitionType::Crossfade);
    stack.set_transition_duration(120);
    grow(&panel, &stack);

    // Demon
    let demon_root = hbox(14);
    let face = sprite_area(72);
    face.set_valign(gtk::Align::Start);
    fixed(&demon_root, &face);
    let col = vbox(8);
    grow(&demon_root, &col);
    let chat_scroll = scroller();
    let transcript = wrapped("Pregúntame algo, o activa Code para pedirme que haga algo en tu PC.", None);
    transcript.set_line_wrap_mode(pango::WrapMode::WordChar);
    transcript.set_valign(gtk::Align::Start);
    transcript.set_selectable(true);
    chat_scroll.add(&transcript);
    transcript.connect_size_allocate(|_, _| {
        let adj = ui().scroller.vadjustment();
        adj.set_value(adj.upper());
    });
    grow(&col, &chat_scroll);
    let approval = vbox(5);
    approval.set_no_show_all(true);
    let approval_title = ellipsized("", Some("head"));
    approval_title.show();
    fixed(&approval, &approval_title);
    let approval_cmds = vbox(4);
    let cmd_scroll = scroller(); // se lee entero con la rueda
    cmd_scroll.add(&approval_cmds);
    cmd_scroll.show_all();
    grow(&approval, &cmd_scroll);
    let actions = hbox(8);
    actions.set_halign(gtk::Align::End);
    fixed(&actions, &button("Rechazar", &["line"], None, || answer(false)));
    fixed(&actions, &button("Aprobar", &["solid"], None, || answer(true)));
    actions.show_all();
    fixed(&approval, &actions);
    grow(&col, &approval);
    let line = hbox(6);
    let code_button = button("Code", &["line", "toggle"], Some("Code propone comandos y los ejecuta si los apruebas"), toggle_code);
    let entry = gtk::Entry::new();
    entry.set_placeholder_text(Some("Escribe a Demon…"));
    entry.connect_activate(|_| send());
    let send_button = button("Enviar", &["solid"], None, send);
    fixed(&line, &code_button);
    grow(&line, &entry);
    fixed(&line, &send_button);
    fixed(&line, &button("Abrir app", &["line"], None, open_app));
    fixed(&col, &line);

    // Música
    let music_root = hbox(18);
    let art = gtk::Image::new();
    art.set_size_request(128, 128);
    art.set_valign(gtk::Align::Start);
    fixed(&music_root, &art);
    let col = vbox(5);
    grow(&music_root, &col);
    let m_title = ellipsized("Nada sonando", Some("big"));
    let m_artist = ellipsized("", Some("dim"));
    fixed(&col, &m_title);
    fixed(&col, &m_artist);
    let m_seek = slider(0.0, 1.0, 0.01);
    m_seek.connect_button_press_event(|_, _| {
        ui().seeking.set(true);
        glib::Propagation::Proceed
    });
    m_seek.connect_button_release_event(|scale, _| {
        let u = ui();
        u.seeking.set(false);
        let position = u.music.borrow().as_ref().map(|m| m.position);
        if let Some(position) = position {
            // relativo: los reproductores de Chromium no aceptan posición absoluta
            let delta = scale.value() - position;
            player(&["position".into(), format!("{:.2}{}", delta.abs(), if delta >= 0.0 { '+' } else { '-' })]);
        }
        glib::Propagation::Proceed
    });
    fixed(&col, &m_seek);
    let m_time = label("", Some("dim"));
    fixed(&col, &m_time);
    let row = hbox(2);
    row.set_halign(gtk::Align::Center);
    let m_shuffle = button(I_SHUFFLE, &["icon"], Some("Aleatorio"), || {
        let shuffle = ui().music.borrow().as_ref().and_then(|m| m.shuffle.clone());
        if let Some(s) = shuffle {
            player(&["shuffle".into(), if s == "On" { "Off" } else { "On" }.into()]);
        }
    });
    let m_prev = button(I_PREV, &["icon"], Some("Anterior"), || player(&["previous".into()]));
    let m_play = button(I_PLAY, &["icon"], Some("Reproducir o pausar"), || player(&["play-pause".into()]));
    let m_next = button(I_NEXT, &["icon"], Some("Siguiente"), || player(&["next".into()]));
    let m_loop = button(I_LOOP, &["icon"], Some("Repetir"), || {
        let order = ["None", "Playlist", "Track"];
        let looping = ui().music.borrow().as_ref().and_then(|m| m.looping.clone());
        if let Some(i) = looping.and_then(|l| order.iter().position(|o| *o == l)) {
            player(&["loop".into(), order[(i + 1) % 3].into()]);
        }
    });
    for b in [&m_shuffle, &m_prev, &m_play, &m_next, &m_loop] {
        fixed(&row, b);
    }
    fixed(&col, &row);
    let volume = hbox(8);
    fixed(&volume, &label("Volumen", Some("dim")));
    let m_volume = slider(0.0, 1.0, 0.02);
    m_volume.connect_change_value(|_, _, value| {
        player(&["volume".into(), format!("{:.2}", value.clamp(0.0, 1.0))]);
        glib::Propagation::Proceed
    });
    grow(&volume, &m_volume);
    let m_open = button("Abrir Spotify", &["line"], None, || detached("spotify-launcher", &[]));
    fixed(&volume, &m_open);
    fixed(&col, &volume);

    // Discord
    let discord_root = vbox(10);
    discord_root.set_valign(gtk::Align::Center);
    let row = hbox(14);
    row.set_halign(gtk::Align::Center);
    let v_mic = button(I_MIC, &["voice"], Some("Silenciar o activar tu micrófono en Discord"), toggle_mic);
    let v_deaf = button(I_EARS, &["voice"], Some("Ensordecer Discord"), toggle_deaf);
    fixed(&row, &v_mic);
    fixed(&row, &v_deaf);
    fixed(&discord_root, &row);
    let v_status = label("", None);
    v_status.set_halign(gtk::Align::Center);
    let v_note = wrapped("", Some("dim"));
    v_note.set_halign(gtk::Align::Center);
    fixed(&discord_root, &v_status);
    fixed(&discord_root, &v_note);

    // Dota
    let dota_root = hbox(12);
    let left = vbox(5);
    left.set_size_request(165, -1);
    fixed(&dota_root, &left);
    let d_entry = gtk::Entry::new();
    d_entry.set_placeholder_text(Some("am, pa, axe…"));
    d_entry.set_width_chars(6);
    d_entry.connect_changed(|_| dota_side());
    d_entry.connect_activate(|_| {
        if let Some(hero) = dota_matches().first() {
            dota_add(hero.id);
        }
    });
    fixed(&left, &d_entry);
    let modes = hbox(2);
    let mut d_modes = vec![];
    for (key, text) in [("enemies", "Rival"), ("allies", "Aliado"), ("me", "Yo")] {
        let b = button(text, &["small", "toggle"], None, move || dota_mode(key));
        modes.pack_start(&b, true, true, 0);
        d_modes.push((key, b));
    }
    fixed(&left, &modes);
    let side_scroll = scroller();
    let d_side = vbox(1);
    side_scroll.add(&d_side);
    grow(&left, &side_scroll);
    let right = vbox(5);
    grow(&dota_root, &right);
    let bar = hbox(3);
    let mut d_views = vec![];
    for (key, text) in [("picks", "Counters"), ("items", "Objetos"), ("timers", "Tiempos")] {
        let b = button(text, &["small", "toggle"], None, move || dota_view(key, true));
        fixed(&bar, &b);
        d_views.push((key, b));
    }
    let d_role_button = button("Rol: Todos", &["small"], None, dota_next_role);
    fixed(&bar, &d_role_button);
    bar.pack_end(&button(I_WEB, &["mute"], Some("Abrir DotaPicks"), || open_url("https://dotapicks.com/")), false, false, 0);
    bar.pack_end(&button(I_CLEAR, &["mute"], Some("Limpiar el draft"), || dota_clear(true)), false, false, 0);
    fixed(&right, &bar);
    grow(&right, &build_list("dota", &mut lists));

    // Foco
    let focus_root = vbox(10);
    focus_root.set_halign(gtk::Align::Center);
    focus_root.set_valign(gtk::Align::Center);
    let f_time = label(&clock(1500.0), Some("huge"));
    f_time.set_halign(gtk::Align::Center);
    fixed(&focus_root, &f_time);
    let row = hbox(6);
    row.set_halign(gtk::Align::Center);
    let f_start = button("Empezar", &["solid"], None, focus_toggle);
    fixed(&row, &f_start);
    for minutes in [25, 50, 5] {
        fixed(&row, &button(&format!("{minutes} min"), &["line"], None, move || focus_set(minutes)));
    }
    fixed(&focus_root, &row);

    stack.add_named(&demon_root, "demon");
    stack.add_named(&music_root, "music");
    for key in ["agents", "claude"] {
        stack.add_named(&build_list(key, &mut lists), key);
    }
    stack.add_named(&dota_root, "dota");
    stack.add_named(&discord_root, "discord");
    for key in ["audio", "github", "market"] {
        stack.add_named(&build_list(key, &mut lists), key);
    }
    stack.add_named(&focus_root, "focus");

    let u: &'static Ui = Box::leak(Box::new(Ui {
        panel,
        demo,
        notches: RefCell::new(vec![]),
        sprites: RefCell::new(vec![]),
        frame: Cell::new(0),
        state: RefCell::new("greet".into()),
        server_label: RefCell::new("Demon GPT".into()),
        commands: RefCell::new(vec![]),
        claude_req: RefCell::new(None),
        claude_sessions: RefCell::new(vec![]),
        approval_view: RefCell::new(None),
        ask_id: Cell::new(0),
        pinned: Cell::new(false),
        auto_opened: Cell::new(false),
        game_model: RefCell::new(None),
        game_window: RefCell::new(None),
        discord: RefCell::new(None),
        want_mic: Cell::new(None),
        want_deaf: Cell::new(None),
        return_tab: RefCell::new(None),
        busy: RefCell::new(HashSet::new()),
        current: RefCell::new("demon".into()),
        tab_buttons,
        stack,
        last_refresh: RefCell::new(HashMap::new()),
        lists,
        scroller: chat_scroll,
        transcript,
        approval,
        approval_title,
        approval_cmds,
        code_mode: Cell::new(false),
        code_button,
        entry,
        send_button,
        music: RefCell::new(None),
        art_url: RefCell::new(None),
        seeking: Cell::new(false),
        art,
        m_title,
        m_artist,
        m_seek,
        m_time,
        m_shuffle,
        m_prev,
        m_play,
        m_next,
        m_loop,
        m_volume,
        m_open,
        a_rows: RefCell::new(HashMap::new()),
        a_drag: RefCell::new(None),
        v_mic,
        v_deaf,
        v_status,
        v_note,
        d_catalog: RefCell::new(Arc::new(IndexMap::new())),
        d_state: RefCell::new(DraftState::default()),
        d_mode: RefCell::new("enemies".into()),
        d_current: RefCell::new("picks".into()),
        d_role: Cell::new(0),
        d_generation: Cell::new(0),
        d_pending: Cell::new(false),
        d_live: RefCell::new(None),
        d_auto: RefCell::new(HashSet::new()),
        d_rejected: RefCell::new(HashSet::new()),
        d_pixbufs: RefCell::new(HashMap::new()),
        d_clock: Cell::new(None),
        d_roshan: Cell::new(None),
        d_buybacks: RefCell::new(HashMap::new()),
        d_times: RefCell::new(vec![]),
        d_entry,
        d_side,
        d_modes,
        d_views,
        d_role_button,
        focus_left: Cell::new(1500),
        focus_total: Cell::new(1500),
        focus_running: Cell::new(false),
        f_time,
        f_start,
    }));
    UI.with(|c| c.set(u)).ok().expect("una sola interfaz");
    dota_mode("enemies");
    dota_view("picks", false);
    u.panel.show_all();
    u.approval.hide();
    show_tab(&if demo { "demon".to_string() } else { saved_tab() });
    u
}

fn sync_sprites() {
    let mut mine = ui().sprites.borrow_mut();
    SPRITES.with(|s| mine.append(&mut s.borrow_mut()));
}

pub fn show_tab(key: &str) {
    let u = ui();
    sync_sprites();
    *u.current.borrow_mut() = key.to_string();
    u.stack.set_visible_child_name(key);
    for (name, b) in &u.tab_buttons {
        css_toggle(b, "active", *name == key);
    }
    u.last_refresh.borrow_mut().remove(key);
    if key == "dota" {
        dota_load();
    }
    refresh();
}

fn select_tab(key: &str) {
    show_tab(key);
    let file = state_file();
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(file, json!({"tab": key}).to_string());
}

pub fn next_tab() {
    let current = ui().current.borrow().clone();
    let i = TABS.iter().position(|(k, _)| *k == current).unwrap_or(0);
    select_tab(TABS[(i + 1) % TABS.len()].0);
}

pub fn refresh() {
    let u = ui();
    sync_sprites();
    let current = u.current.borrow().clone();
    let every = match current.as_str() {
        "music" => 1.0,
        "agents" => 3.0,
        "claude" => 15.0,
        "audio" => 2.0,
        "market" => 5.0,
        "github" => 60.0,
        _ => return,
    };
    let due = u.last_refresh.borrow().get(&current).is_none_or(|t| t.elapsed().as_secs_f64() >= every - 0.05);
    if !due {
        return;
    }
    u.last_refresh.borrow_mut().insert(current.clone(), Instant::now());
    match current.as_str() {
        "music" => refresh_music(),
        "agents" => bg("agents", || agents_state().ok(), |d| show_agents(d.flatten())),
        "audio" => bg("audio", || mixer_state().ok(), |d| show_audio(d.flatten())),
        "claude" => bg("claude", || claude_usage().ok(), |d| show_claude(d.flatten())),
        "github" => bg("github", || github_state().ok(), |d| show_github(d.flatten())),
        _ => bg("market", || Some(json!({"coins": market_cached(), "kalshi": kalshi_state().ok()})), |d| show_market(d.flatten())),
    }
}

fn fill(key: &str, signature: String, rows: Vec<gtk::Widget>) {
    let list = &ui().lists[key];
    if list.shown.borrow().as_deref() == Some(signature.as_str()) {
        return;
    }
    *list.shown.borrow_mut() = Some(signature);
    clear(&list.root);
    rows.iter().for_each(|r| fixed(&list.root, r));
    list.root.show_all();
}

fn fill_note(key: &str, signature: &str, text: &str) {
    fill(key, signature.into(), vec![wrapped(text, Some("dim")).upcast()]);
}

#[derive(Default)]
struct Row {
    detail: String,
    action: Option<Box<dyn Fn()>>,
    right: String,
    right_css: Option<&'static str>,
    image: Option<gtk::Image>,
}

fn row(title: &str, opts: Row) -> gtk::Widget {
    let line = hbox(10);
    if let Some(image) = &opts.image {
        fixed(&line, image);
    }
    grow(&line, &ellipsized(title, None));
    if !opts.detail.is_empty() {
        let d = ellipsized(&opts.detail, Some("dim"));
        d.set_max_width_chars(34);
        fixed(&line, &d);
    }
    if !opts.right.is_empty() {
        fixed(&line, &label(&opts.right, Some(opts.right_css.unwrap_or("dim"))));
    }
    let Some(action) = opts.action else {
        line.set_margin_start(10);
        line.set_margin_end(10);
        line.set_margin_top(3);
        line.set_margin_bottom(3);
        return line.upcast();
    };
    let b = gtk::Button::new();
    b.style_context().add_class("row");
    b.add(&line);
    b.connect_clicked(move |_| action());
    b.upcast()
}

fn head(text: &str) -> gtk::Widget {
    label(text, Some("head")).upcast()
}

fn dim(text: &str) -> gtk::Widget {
    label(text, Some("dim")).upcast()
}

fn joined(list: &Value) -> String {
    list.as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(" · ")
}

fn s<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}

// ── Demon: chat, Code y aprobaciones ──

fn toggle_code() {
    let u = ui();
    let on = !u.code_mode.get();
    u.code_mode.set(on);
    css_toggle(&u.code_button, "on", on);
    u.entry.set_placeholder_text(Some(if on { "Dime qué hacer en tu PC…" } else { "Escribe a Demon…" }));
}

fn tail(text: &str, n: usize) -> String {
    let count = text.chars().count();
    text.chars().skip(count.saturating_sub(n)).collect()
}

pub fn say(text: &str) {
    let t = &ui().transcript;
    t.set_text(&tail(format!("{}\n\n{text}", t.text()).trim(), 6000));
}

pub fn send_done() {
    let u = ui();
    u.send_button.set_sensitive(true);
    u.pinned.set(false);
}

fn send() {
    let u = ui();
    let text = u.entry.text().trim().to_string();
    if text.is_empty() || !u.send_button.is_sensitive() {
        return;
    }
    u.entry.set_text("");
    u.send_button.set_sensitive(false);
    u.pinned.set(true);
    say(&format!("Tú: {text}"));
    let code = u.code_mode.get();
    std::thread::spawn(move || {
        let result = ensure_server()
            .then_some(())
            .ok_or_else(|| "no arrancó".to_string())
            .and_then(|()| set_island("thinking", "Pensando"))
            .and_then(|()| if code { run_code(&text) } else { run_chat(&text) });
        if let Err(e) = result {
            emit(Ev::Say(format!("Error: {e}")));
            let _ = set_island("error", "Error");
        }
        emit(Ev::Done);
    });
}

fn set_island(state: &str, text: &str) -> Res<()> {
    api("/island", Some(json!({"state": state, "label": text})), 2.0).map(|_| ())
}

fn recent(n: usize) -> Vec<Value> {
    let h = HISTORY.lock().unwrap_or_else(|e| e.into_inner());
    h[h.len().saturating_sub(n)..].to_vec()
}

fn remember(text: &str, reply: &str) {
    let mut h = HISTORY.lock().unwrap_or_else(|e| e.into_inner());
    h.push(json!({"role": "user", "content": text}));
    h.push(json!({"role": "assistant", "content": reply}));
}

fn string_list(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(|c| Some(c.as_str()?.to_string())).collect()
}

fn run_chat(text: &str) -> Res<()> {
    let data = api("/chat", Some(json!({"message": text, "history": recent(10)})), 240.0)?;
    let response = data["response"].as_str().ok_or("respuesta vacía")?;
    remember(text, response);
    let commands = string_list(&data["commands"]);
    if !commands.is_empty() {
        return run_commands(text, &commands);
    }
    emit(Ev::Say(format!("Demon: {response}")));
    set_island("done", "Listo")
}

fn run_code(text: &str) -> Res<()> {
    let plan = api("/code/agent", Some(json!({"prompt": text, "history": recent(6)})), 240.0)?;
    let commands = string_list(&plan["commands"]);
    let reply = s(&plan, "text");
    remember(text, &if reply.is_empty() { commands.join("\n") } else { reply.to_string() });
    if commands.is_empty() {
        emit(Ev::Say(format!("Demon: {reply}")));
        return set_island("done", "Listo");
    }
    run_commands(text, &commands)
}

fn run_commands(text: &str, commands: &[String]) -> Res<()> {
    let ask_id = api("/island/ask", Some(json!({"commands": commands})), 2.0)?["ask_id"].clone();
    let state = loop {
        // el servidor da por rechazada la petición al caducar
        let s = api("/island", None, 2.0)?;
        if s["ask_id"] != ask_id || !s["answer"].is_null() {
            break s;
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    };
    if state["ask_id"] != ask_id || state["answer"] != true {
        emit(Ev::Say("Cancelado: no se ejecutó nada.".into()));
        return set_island("idle", "Demon GPT");
    }
    let mut results = vec![];
    for command in commands {
        set_island("running", "Ejecutando")?;
        let r = api("/code/exec", Some(json!({"command": command})), 610.0)?;
        let output = tail(format!("{}{}", s(&r, "stdout"), s(&r, "stderr")).trim(), 1200);
        emit(Ev::Say(format!("$ {command}\n{}", if output.is_empty() { "(sin salida)" } else { &output })));
        let failed = r["exit_code"] != 0;
        results.push(r);
        if failed {
            break;
        }
    }
    set_island("thinking", "Resumiendo")?;
    let summary = api("/code/summary", Some(json!({"prompt": text, "results": results})), 240.0)?;
    emit(Ev::Say(format!("Demon: {}", s(&summary, "text"))));
    if results.iter().any(|r| r["exit_code"] != 0) { set_island("error", "Un comando falló") } else { set_island("done", "Listo") }
}

pub fn show_approval(commands: &[String], title: Option<&str>) {
    let u = ui();
    u.approval_title.set_text(title.unwrap_or("Demon quiere ejecutar"));
    clear(&u.approval_cmds);
    for command in commands {
        let row = wrapped(&format!("$ {command}"), Some("cmd"));
        row.set_line_wrap_mode(pango::WrapMode::WordChar);
        row.show();
        fixed(&u.approval_cmds, &row);
    }
    u.approval.set_visible(!commands.is_empty());
    u.scroller.set_visible(commands.is_empty()); // la orden a aprobar necesita el espacio
}

// ── Música ──

pub fn refresh_music() {
    bg("music", music_state, |m| show_music(m.flatten()));
}

fn player(args: &[String]) {
    let Some(name) = ui().music.borrow().as_ref().map(|m| m.player.clone()) else { return };
    let args = args.to_vec();
    bg(&format!("cmd{}", args[0]), move || music_command(&name, &args), |_| {
        ui().last_refresh.borrow_mut().remove("music");
        refresh_music();
    });
}

pub fn show_music(m: Option<Music>) {
    let u = ui();
    for w in [u.m_prev.upcast_ref::<gtk::Widget>(), u.m_play.upcast_ref(), u.m_next.upcast_ref(), u.m_volume.upcast_ref()] {
        w.set_sensitive(m.is_some());
    }
    u.m_open.set_visible(m.as_ref().is_none_or(|m| !m.player.to_lowercase().contains("spotify")));
    *u.music.borrow_mut() = m.clone();
    let Some(m) = m else {
        u.m_title.set_text("Nada sonando");
        u.m_artist.set_text("");
        u.m_time.set_text("");
        u.m_seek.set_sensitive(false);
        u.m_shuffle.set_sensitive(false);
        u.m_loop.set_sensitive(false);
        u.art.clear();
        *u.art_url.borrow_mut() = None;
        refresh_labels();
        return;
    };
    u.m_title.set_text(if m.title.is_empty() { "Sin título" } else { &m.title });
    u.m_artist.set_text(&m.artist);
    u.m_play.set_label(if m.status == "Playing" { I_PAUSE } else { I_PLAY });
    u.m_time.set_text(&format!("{} / {}", clock(m.position), clock(m.length)));
    u.m_seek.set_sensitive(m.length > 0.0);
    if m.length > 0.0 && !u.seeking.get() {
        u.m_seek.set_range(0.0, m.length);
        u.m_seek.set_value(m.position.min(m.length));
    }
    u.m_volume.set_value(m.volume);
    u.m_shuffle.set_sensitive(m.shuffle.is_some());
    css_toggle(&u.m_shuffle, "on", m.shuffle.as_deref() == Some("On"));
    u.m_loop.set_sensitive(m.looping.is_some());
    css_toggle(&u.m_loop, "on", matches!(m.looping.as_deref(), Some("Playlist" | "Track")));
    if u.art_url.borrow().as_deref() != Some(m.art.as_str()) {
        *u.art_url.borrow_mut() = Some(m.art.clone());
        let url = m.art.clone();
        bg("art", move || art_bytes(&url), move |data| show_art(&m.art, data.flatten()));
    }
    refresh_labels();
}

fn show_art(url: &str, data: Option<Vec<u8>>) {
    let u = ui();
    if u.art_url.borrow().as_deref() != Some(url) {
        return;
    }
    let picture = data.and_then(|data| {
        let loader = gdk_pixbuf::PixbufLoader::new();
        loader.write(&data).ok()?;
        loader.close().ok()?;
        loader.pixbuf()?.scale_simple(128, 128, gdk_pixbuf::InterpType::Bilinear)
    });
    match picture {
        Some(p) => u.art.set_from_pixbuf(Some(&p)),
        None => u.art.clear(),
    }
}

// ── Listas ──

fn show_agents(data: Option<Value>) {
    let Some(data) = data else { return fill_note("agents", "error", "No pude leer los agentes.") };
    let u = ui();
    let mut rows = vec![];
    let live = u.claude_sessions.borrow().clone();
    if !live.is_empty() {
        rows.push(head("Claude Code ahora"));
        for l in &live {
            let state = s(l, "state");
            let right = match state {
                "working" => "Trabajando",
                "waiting" => "Espera tu respuesta",
                "done" => "Terminó",
                _ => "",
            };
            let detail = if state == "done" { "" } else { s(l, "tool") };
            rows.push(row(s(l, "folder"), Row { detail: detail.into(), right: right.into(), ..Row::default() }));
        }
    }
    rows.push(head("Sesiones activas"));
    let sessions = data["sessions"].as_array().cloned().unwrap_or_default();
    for session in &sessions {
        let address = session["window"].as_str().map(str::to_string);
        let right = if address.is_some() { "Ir a la ventana" } else { "Sin ventana" };
        let action = address.map(|a| Box::new(move || focus_window(&a)) as Box<dyn Fn()>);
        rows.push(row(s(session, "name"), Row { detail: s(session, "folder").into(), action, right: right.into(), ..Row::default() }));
    }
    if sessions.is_empty() {
        rows.push(dim("Ningún agente en marcha."));
    }
    for (title, key) in [("Modelos locales activos", "models"), ("Instalados, sin sesión", "idle")] {
        if data[key].as_array().is_some_and(|a| !a.is_empty()) {
            rows.push(head(title));
            rows.push(dim(&joined(&data[key])));
        }
    }
    if data["missing"].as_array().is_some_and(|a| !a.is_empty()) {
        rows.push(head("No instalados"));
        rows.push(wrapped(&joined(&data["missing"]), Some("dim")).upcast());
    }
    let view: Vec<Value> = live.iter().map(|l| json!([l["folder"], l["state"], l["tool"]])).collect();
    fill("agents", json!([data, view]).to_string(), rows);
}

fn limit_row(name: &str, window: &Value) -> gtk::Widget {
    let boxed = vbox(3);
    boxed.set_margin_start(10);
    boxed.set_margin_end(10);
    boxed.set_margin_bottom(5);
    let line = hbox(8);
    grow(&line, &label(name, None));
    let (pct, left) = (window["pct"].as_f64().unwrap_or(0.0), window["left"].as_f64().unwrap_or(0.0));
    let tail = if left > 0.0 { format!("se reinicia en {}", remaining(left)) } else { "ya se reinició".into() };
    fixed(&line, &label(&format!("{pct:.0} % usado · {tail}"), Some("dim")));
    fixed(&boxed, &line);
    let bar = gtk::ProgressBar::new();
    bar.set_fraction(pct / 100.0);
    fixed(&boxed, &bar);
    boxed.upcast()
}

fn show_claude(data: Option<Value>) {
    let Some(data) = data else { return fill_note("claude", "error", "No pude leer tu uso de Claude Code.") };
    let mut rows = vec![head("Límites del plan")];
    for (name, key) in [("Sesión de 5 horas", "five_hour"), ("Semana", "seven_day")] {
        if data[key].is_object() {
            rows.push(limit_row(name, &data[key]));
        }
    }
    if !data["five_hour"].is_object() && !data["seven_day"].is_object() {
        rows.push(wrapped("Aparecerán tras la próxima respuesta de Claude Code (planes Pro y Max).", Some("dim")).upcast());
    }
    rows.push(head("Tokens en este PC"));
    for (name, t) in data["totals"].as_object().into_iter().flatten() {
        let number = |k: &str| t[k].as_f64().unwrap_or(0.0);
        rows.push(row(name, Row {
            detail: format!("{} mensajes", t["messages"]),
            right: format!("{} · {} de caché leída", compact(number("tokens")), compact(number("cache"))),
            ..Row::default()
        }));
    }
    if data["models"].as_array().is_some_and(|m| !m.is_empty()) {
        rows.push(head("Modelos, últimos 7 días"));
        for m in data["models"].as_array().into_iter().flatten() {
            rows.push(row(m[0].as_str().unwrap_or("?"), Row { right: compact(m[1].as_f64().unwrap_or(0.0)), ..Row::default() }));
        }
    }
    fill("claude", data.to_string(), rows);
}

fn show_github(data: Option<Value>) {
    let Some(data) = data.filter(|d| d["error"] != true) else { return fill_note("github", "error", "No pude consultar GitHub con gh.") };
    let mut rows = vec![head("Pull requests abiertas")];
    let prs = data["rows"].as_array().cloned().unwrap_or_default();
    for pr in &prs {
        let url = s(pr, "url").to_string();
        rows.push(row(s(pr, "title"), Row {
            detail: s(pr, "repo").into(),
            action: Some(Box::new(move || open_url(&url))),
            right: s(pr, "kind").into(),
            ..Row::default()
        }));
    }
    if prs.is_empty() {
        rows.push(dim("No tienes pull requests abiertas ni revisiones pendientes."));
    }
    fill("github", data.to_string(), rows);
}

pub fn thousands(value: f64) -> String {
    let text = format!("{value:.2}");
    let (whole, cents) = text.split_once('.').unwrap_or((&text, "00"));
    let (sign, digits) = whole.strip_prefix('-').map_or(("", whole), |d| ("-", d));
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    format!("{sign}{out}.{cents}")
}

fn card(css: &[&str], spacing: i32) -> gtk::Box {
    let b = vbox(spacing);
    b.style_context().add_class("k-card");
    css.iter().for_each(|c| b.style_context().add_class(c));
    b
}

fn metric(title: &str, value: &str, caption: &str, tone: Option<&str>) -> gtk::Widget {
    let c = card(tone.as_slice(), 1);
    fixed(&c, &label(title, Some("k-t")));
    fixed(&c, &label(value, Some("k-v")));
    if !caption.is_empty() {
        fixed(&c, &ellipsized(caption, Some("k-c")));
    }
    c.upcast()
}

fn local_hhmm(iso: &str) -> String {
    chrono::DateTime::parse_from_rfc3339(iso).map(|t| t.with_timezone(&chrono::Local).format("%H:%M").to_string()).unwrap_or_default()
}

fn usd0(v: f64) -> String {
    let t = thousands(v.abs().round());
    format!("{}${}", if v < 0.0 { "-" } else { "" }, t.trim_end_matches(".00"))
}

/// Versión pequeña del panel React de ~/Projects/kalshi/panel (vista "En vivo").
fn kalshi_mini(d: &Value) -> gtk::Widget {
    let t = &d["live_tile"];
    let f = |k: &str| t[k].as_f64();
    let root = vbox(6);
    let top = hbox(8);
    grow(&top, &head("Kalshi BTC 15m · bot (demo)"));
    fixed(&top, &button("Abrir panel completo", &["small"], None, || open_url(KALSHI_PANEL)));
    fixed(&root, &top);
    let Some(p) = f("probability_yes") else {
        fixed(&root, &dim("Calculando predicción… (el modelo necesita unos 100 s de precios)"));
        return root.upcast();
    };
    let mid = f("yes_bid").zip(f("yes_ask")).map(|(b, a)| (b + a) / 2.0);
    let up = p >= 0.5;
    let word = |v: Option<bool>| match v { Some(true) => "SUBE", Some(false) => "BAJA", None => "—" };
    let sign = |v: Option<f64>| v.filter(|x| *x != 0.0).map(|x| x > 0.0);
    let trend = match t["trend_state"].as_str() { Some("bull") => Some(true), Some("bear") => Some(false), _ => None };
    let votes = [("Modelo", Some(up)), ("Mercado", mid.map(|m| m >= 0.5)), ("Mom 1m", sign(f("momentum_1m_pct"))),
                 ("Mom 15m", sign(f("momentum_15m_pct"))), ("EMA/RSI", trend)];
    let agree = votes.iter().filter(|v| v.1 == Some(up)).count();
    let counted = votes.iter().filter(|v| v.1.is_some()).count();

    // Señal principal + votos
    let call = card(&[], 4);
    let line = hbox(10);
    let arrow = label(if up { "↗" } else { "↘" }, Some("k-arrow"));
    css_toggle(&arrow, "down", !up);
    arrow.set_valign(gtk::Align::Center);
    fixed(&line, &arrow);
    let words = vbox(0);
    let w = label(word(Some(up)), Some("k-word"));
    css_toggle(&w, "down", !up);
    fixed(&words, &w);
    let sure = p.max(1.0 - p);
    let strong = (2.0 * p - 1.0).abs() >= 0.15;
    fixed(&words, &label(&format!("{:.0} % · {}", sure * 100.0, if strong { "señal clara" } else { "dudoso" }), Some("k-c")));
    fixed(&line, &words);
    let side = vbox(4);
    side.set_valign(gtk::Align::Center);
    let chips = gtk::FlowBox::new();
    chips.set_selection_mode(gtk::SelectionMode::None);
    chips.set_max_children_per_line(5);
    chips.set_min_children_per_line(2);
    chips.set_homogeneous(false);
    chips.set_column_spacing(4);
    chips.set_row_spacing(4);
    for (name, v) in votes {
        let c = label(&format!("{name}: {}", word(v)), Some("k-vote"));
        css_toggle(&c, "down", v == Some(false));
        css_toggle(&c, "none", v.is_none());
        chips.add(&c);
    }
    fixed(&side, &chips);
    let acc = &d["calibration"]["last"];
    let hist = match acc["n"].as_u64() {
        Some(n) if n > 0 => format!("acierto {:.0} % en {n}", acc["directional_accuracy"].as_f64().unwrap_or(0.0) * 100.0),
        _ => "sin ventanas cerradas".into(),
    };
    fixed(&side, &ellipsized(&format!("{agree} de {counted} señales dicen {} · {hist}", word(Some(up))), Some("k-c")));
    grow(&line, &side);
    fixed(&call, &line);
    fixed(&root, &call);

    // Cuatro tarjetas
    let left = t["close_time"].as_str().and_then(|c| chrono::DateTime::parse_from_rfc3339(c).ok())
        .map(|c| (c.timestamp() - chrono::Utc::now().timestamp()).max(0) as f64).unwrap_or(0.0);
    let edge = f("yes_ask").zip(f("no_ask")).map(|(ya, na)| if up { p - ya } else { (1.0 - p) - na });
    let cards = gtk::Box::new(gtk::Orientation::Horizontal, 6);
    cards.set_homogeneous(true);
    let vs = f("btc_price").zip(f("floor_strike"));
    for m in [
        metric("Cierra en", &clock(left), "", Some(if left < 60.0 { "red" } else { "ink" })),
        metric("BTC vs strike", &vs.map_or("—".into(), |(b, s)| usd0(b - s)),
               &vs.map_or(String::new(), |(b, s)| format!("strike {} · {}", usd0(s), if b >= s { "ARRIBA" } else { "ABAJO" })), None),
        metric("P(SUBE)", &format!("{:.1}%", p * 100.0), &format!("confianza {:.0}%", f("confidence").unwrap_or(0.0) * 100.0),
               edge.filter(|e| *e > 0.05).map(|_| "red")),
        metric("Ventaja", &edge.map_or("—".into(), |e| format!("{:+.1}¢", e * 100.0)),
               edge.map_or("", |e| if e > 0.0 { "el modelo ve valor" } else { "mercado caro" }), None),
    ] {
        cards.pack_start(&m, true, true, 0);
    }
    fixed(&root, &cards);

    // Gráfica + modelo vs mercado / libro / momentum
    let body = hbox(6);
    let prices: Vec<f64> = d["btc_series"].as_array().into_iter().flatten().filter_map(|x| x["btc_price"].as_f64()).collect();
    let chart = card(&["red"], 0);
    chart.set_size_request(200, -1);
    let area = gtk::DrawingArea::new();
    area.set_size_request(180, 62);
    let series = prices.clone();
    area.connect_draw(move |a, cr| {
        let (w, h) = (f64::from(a.allocated_width()), f64::from(a.allocated_height()));
        if series.len() >= 2 {
            let (lo, hi) = series.iter().fold((f64::MAX, f64::MIN), |(l, h), v| (l.min(*v), h.max(*v)));
            let span = (hi - lo).max(1.0);
            let pt = |i: usize, v: f64| (i as f64 / (series.len() - 1) as f64 * w, h - 4.0 - (v - lo) / span * (h - 8.0));
            cr.move_to(0.0, h);
            series.iter().enumerate().for_each(|(i, v)| { let (x, y) = pt(i, *v); cr.line_to(x, y) });
            cr.line_to(w, h);
            let g = cairo::LinearGradient::new(0.0, 0.0, 0.0, h);
            g.add_color_stop_rgba(0.0, 1.0, 0.6, 0.6, 0.35);
            g.add_color_stop_rgba(1.0, 1.0, 0.6, 0.6, 0.0);
            let _ = cr.set_source(&g);
            let _ = cr.fill();
            series.iter().enumerate().for_each(|(i, v)| { let (x, y) = pt(i, *v); cr.line_to(x, y) });
            cr.set_source_rgba(1.0, 0.85, 0.85, 0.95);
            cr.set_line_width(1.6);
            let _ = cr.stroke();
        }
        glib::Propagation::Proceed
    });
    fixed(&chart, &area);
    fixed(&chart, &label("BTC-USD (Coinbase)", Some("k-c")));
    fixed(&chart, &label(&f("btc_price").map_or("—".into(), |b| thousands(b.round()).trim_end_matches(".00").to_string()), Some("k-v")));
    fixed(&body, &chart);

    let right = vbox(6);
    let versus = card(&[], 3);
    fixed(&versus, &label("Modelo vs mercado", Some("k-t")));
    for (name, v, ink) in [("Modelo", Some(p), false), ("Mercado (medio)", mid, true)] {
        let r = hbox(8);
        let n = label(name, Some("k-c"));
        n.set_size_request(86, -1);
        fixed(&r, &n);
        let bar = gtk::ProgressBar::new();
        bar.style_context().add_class("k");
        css_toggle(&bar, "ink", ink);
        bar.set_fraction(v.unwrap_or(0.0).clamp(0.0, 1.0));
        bar.set_valign(gtk::Align::Center);
        grow(&r, &bar);
        fixed(&r, &label(&v.map_or("—".into(), |v| format!("{:.0}%", v * 100.0)), Some("k-t")));
        fixed(&versus, &r);
    }
    fixed(&right, &versus);
    let c = |v: Option<f64>| v.map_or("—".into(), |v| format!("{:.0}¢", v * 100.0));
    let pm = |v: Option<f64>, n: usize| v.map_or("—".into(), |v| format!("{:+.*}%", n, v * 100.0));
    for group in [
        vec![metric("SÍ bid / ask", &format!("{} / {}", c(f("yes_bid")), c(f("yes_ask"))), "", None),
             metric("NO bid / ask", &format!("{} / {}", c(f("no_bid")), c(f("no_ask"))), "", None)],
        vec![metric("Mom 1m", &pm(f("momentum_1m_pct"), 3), "", None),
             metric("Mom 15m", &pm(f("momentum_15m_pct"), 2), "", None),
             metric("Tendencia", t["trend_state"].as_str().unwrap_or("—"), &f("trend_rsi14").map_or(String::new(), |r| format!("RSI {r:.0}")), None)],
    ] {
        let small = gtk::Box::new(gtk::Orientation::Horizontal, 6);
        small.set_homogeneous(true);
        group.iter().for_each(|m| small.pack_start(m, true, true, 0));
        fixed(&right, &small);
    }
    grow(&body, &right);
    fixed(&root, &body);

    // Últimas ventanas cerradas
    let pills = hbox(4);
    fixed(&pills, &label("Últimas:", Some("k-c")));
    for x in d["recent_settled"].as_array().into_iter().flatten() {
        let l = label(&local_hhmm(s(x, "closed_at_utc")), Some("k-pill"));
        css_toggle(&l, "no", s(x, "result") == "no");
        css_toggle(&l, "backfill", s(x, "data_quality") == "backfill");
        l.set_tooltip_text(Some(s(x, "ticker")));
        fixed(&pills, &l);
    }
    fixed(&root, &pills);
    root.upcast()
}

fn show_market(data: Option<Value>) {
    let Some(data) = data else { return fill_note("market", "error", "Sin datos de mercado ahora mismo.") };
    let mut rows = vec![];
    if data["kalshi"].is_object() {
        rows.push(kalshi_mini(&data["kalshi"]));
    } else {
        rows.push(dim("Bot de Kalshi apagado (kalshi-panel en 5173)."));
    }
    rows.push(head("Últimas 24 horas · CoinGecko"));
    for c in data["coins"].as_array().into_iter().flatten() {
        let change = c["change"].as_f64().unwrap_or(0.0);
        rows.push(row(s(c, "symbol"), Row {
            detail: format!("{} USD", thousands(c["usd"].as_f64().unwrap_or(0.0))),
            right: format!("{change:+.2} %"),
            right_css: Some(if change >= 0.0 { "up" } else { "down" }),
            ..Row::default()
        }));
    }
    if data["coins"].is_null() {
        rows.push(dim("CoinGecko no responde ahora mismo."));
    }
    fill("market", data.to_string(), rows);
}

// ── Audio ──

type SetVolume = Arc<dyn Fn(f64) + Send + Sync>;
type SetMute = Arc<dyn Fn(bool) + Send + Sync>;

fn audio_row(key: &str, name: &str, volume: i64, mute: bool, on_volume: SetVolume, on_mute: SetMute) -> gtk::Widget {
    let line = hbox(8);
    let title = ellipsized(name, None);
    title.set_size_request(130, -1);
    fixed(&line, &title);
    let scale = slider(0.0, 100.0, 2.0);
    scale.set_value(volume as f64);
    scale.connect_button_press_event(|s, _| {
        *ui().a_drag.borrow_mut() = Some(s.clone());
        glib::Propagation::Proceed
    });
    scale.connect_button_release_event(|_, _| {
        *ui().a_drag.borrow_mut() = None;
        glib::Propagation::Proceed
    });
    scale.connect_change_value(move |_, _, v| {
        let f = on_volume.clone();
        audio_job(move || f(v));
        glib::Propagation::Proceed
    });
    grow(&line, &scale);
    let percent = label(&format!("{volume} %"), Some("dim"));
    percent.set_size_request(42, -1);
    fixed(&line, &percent);
    let muted = Rc::new(Cell::new(mute));
    let b = gtk::Button::with_label(if mute { I_VOLUME_OFF } else { I_VOLUME });
    b.style_context().add_class("mute");
    css_toggle(&b, "on", mute);
    b.set_tooltip_text(Some("Silenciar o activar"));
    let state = muted.clone();
    b.connect_clicked(move |b| {
        let on = !state.get();
        state.set(on);
        b.set_label(if on { I_VOLUME_OFF } else { I_VOLUME });
        css_toggle(b, "on", on);
        let f = on_mute.clone();
        audio_job(move || f(on));
    });
    fixed(&line, &b);
    ui().a_rows.borrow_mut().insert(key.into(), AudioRow { scale, percent, button: b, mute: muted });
    line.upcast()
}

fn show_audio(data: Option<Value>) {
    let Some(data) = data else { return fill_note("audio", "error", "No pude leer el audio.") };
    let u = ui();
    let master = &data["master"];
    let mut items: Vec<(String, String, i64, bool, SetVolume, SetMute)> = vec![(
        "master".into(), "General".into(), master["volume"].as_i64().unwrap_or(100), master["mute"] == true,
        Arc::new(|v| set_master(Some(v), None)), Arc::new(|m| set_master(None, Some(m))),
    )];
    for stream in data["streams"].as_array().into_iter().flatten() {
        let index = stream["index"].as_i64().unwrap_or(0);
        items.push((
            index.to_string(), s(stream, "name").into(), stream["volume"].as_i64().unwrap_or(100), stream["mute"] == true,
            Arc::new(move |v| set_stream(index, Some(v), None)), Arc::new(move |m| set_stream(index, None, Some(m))),
        ));
    }
    let signature = json!(items.iter().map(|i| [i.0.clone(), i.1.clone()]).collect::<Vec<_>>()).to_string();
    if u.lists["audio"].shown.borrow().as_deref() != Some(signature.as_str()) {
        u.a_rows.borrow_mut().clear();
        let rows = items.into_iter().map(|(k, n, v, m, on_v, on_m)| audio_row(&k, &n, v, m, on_v, on_m)).collect();
        return fill("audio", signature, rows);
    }
    let parts = u.a_rows.borrow();
    for (key, _, volume, mute, ..) in &items {
        let Some(p) = parts.get(key) else { continue };
        p.percent.set_text(&format!("{volume} %"));
        if u.a_drag.borrow().as_ref() != Some(&p.scale) {
            p.scale.set_value(*volume as f64);
        }
        p.mute.set(*mute);
        p.button.set_label(if *mute { I_VOLUME_OFF } else { I_VOLUME });
        css_toggle(&p.button, "on", *mute);
    }
}

// ── Discord ──

pub fn mic_is_muted() -> bool {
    let u = ui();
    if u.want_mic.get().is_some() || u.want_deaf.get().is_some() {
        return u.want_mic.get().unwrap_or(false) || u.want_deaf.get().unwrap_or(false);
    }
    u.discord.borrow().as_ref().is_some_and(|d| d.mic_muted)
}

fn deaf_is_on() -> bool {
    let u = ui();
    u.want_deaf.get().unwrap_or_else(|| u.discord.borrow().as_ref().is_some_and(|d| d.deaf))
}

pub fn discord_sync() {
    let u = ui();
    let mic = (u.want_mic.get().is_some() || u.want_deaf.get().is_some()).then(mic_is_muted);
    let deaf = u.want_deaf.get();
    bg("discord-set", move || discord_apply(mic, deaf), |state| {
        if let Some(state) = state {
            *ui().discord.borrow_mut() = Some(state);
        }
        show_discord();
    });
}

fn toggle_mic() {
    let u = ui();
    let muted = !mic_is_muted();
    u.want_mic.set(Some(muted));
    if !muted {
        u.want_deaf.set(Some(false));
    } else if u.want_deaf.get().is_none() {
        u.want_deaf.set(Some(deaf_is_on()));
    }
    show_discord();
    discord_sync();
}

fn toggle_deaf() {
    let u = ui();
    if u.want_mic.get().is_none() {
        u.want_mic.set(Some(u.discord.borrow().as_ref().is_some_and(|d| d.mic_muted)));
    }
    u.want_deaf.set(Some(!deaf_is_on()));
    show_discord();
    discord_sync();
}

pub fn show_discord() {
    let u = ui();
    let state = u.discord.borrow().clone();
    let in_call = state.as_ref().is_some_and(|d| !d.mics.is_empty());
    let (muted, deaf) = (mic_is_muted(), deaf_is_on());
    u.v_mic.set_sensitive(in_call);
    u.v_deaf.set_sensitive(state.as_ref().is_some_and(|d| !d.outputs.is_empty()));
    u.v_mic.set_label(if muted { I_MIC_OFF } else { I_MIC });
    u.v_deaf.set_label(if deaf { I_EARS_OFF } else { I_EARS });
    css_toggle(&u.v_mic, "off", muted);
    css_toggle(&u.v_deaf, "off", deaf);
    if !in_call {
        u.v_status.set_text("No estás en una llamada de voz");
        u.v_note.set_text("Los botones se activan al entrar en un canal.");
        return;
    }
    u.v_status.set_text(if deaf { "Ensordecido" } else if muted { "Micrófono silenciado" } else { "Micrófono activo" });
    u.v_note.set_text(if muted { "Nadie te oirá aunque Discord siga mostrando su icono normal." } else { "" });
}

// ── Dota: counters, objetos y tiempos ──

fn dota_image(kind: &'static str, key: String, path: Option<String>, width: i32, height: i32) -> gtk::Image {
    let u = ui();
    let image = gtk::Image::new();
    image.set_size_request(width, height);
    let cache_key = (kind.to_string(), key.clone(), width, height);
    if let Some(p) = u.d_pixbufs.borrow().get(&cache_key) {
        image.set_from_pixbuf(Some(p));
        return image;
    }
    if u.demo {
        return image;
    }
    let (tx, rx) = async_channel::bounded(1);
    submit(&IMAGES, 4, Box::new(move || {
        let _ = tx.send_blocking(dota::fetch_image(kind, &key, path.as_deref()).ok().flatten());
    }));
    let target = image.clone();
    glib::spawn_future_local(async move {
        let Ok(Some(file)) = rx.recv().await else { return };
        if let Ok(p) = gdk_pixbuf::Pixbuf::from_file_at_scale(file, width, height, false) {
            target.set_from_pixbuf(Some(&p));
            ui().d_pixbufs.borrow_mut().insert(cache_key, p);
        }
    });
    image
}

fn hero_image(hero: i64, width: i32, height: i32) -> gtk::Image {
    let img = ui().d_catalog.borrow().get(&hero).and_then(|h| h.img.clone());
    dota_image("hero", hero.to_string(), img, width, height)
}

fn hero_name(hero: i64, fallback: &str) -> String {
    ui().d_catalog.borrow().get(&hero).map_or_else(|| fallback.to_string(), |h| h.name.clone())
}

fn hero_button(text: &str, hero: i64, tip: Option<&str>, callback: impl Fn() + 'static) -> gtk::Button {
    let b = gtk::Button::new();
    b.style_context().add_class("row");
    b.set_tooltip_text(tip);
    let line = hbox(7);
    fixed(&line, &hero_image(hero, 37, 21));
    grow(&line, &ellipsized(text, None));
    b.add(&line);
    b.connect_clicked(move |_| callback());
    b
}

fn dota_load() {
    if ui().d_catalog.borrow().is_empty() {
        bg("dota-heroes", || dota::heroes().ok(), |catalog| match catalog.flatten() {
            Some(c) => {
                *ui().d_catalog.borrow_mut() = c;
                dota_side();
                dota_calc();
            }
            None => fill_note("dota", "error", "No pude descargar los datos de OpenDota."),
        });
    }
}

fn dota_used() -> HashSet<i64> {
    let st = ui().d_state.borrow();
    st.enemies.iter().chain(&st.allies).chain(&st.bans).copied().chain(st.me).collect()
}

fn dota_mode(mode: &str) {
    let u = ui();
    *u.d_mode.borrow_mut() = mode.into();
    for (key, b) in &u.d_modes {
        css_toggle(b, "on", *key == mode);
    }
}

fn dota_view(view: &str, calc: bool) {
    let u = ui();
    *u.d_current.borrow_mut() = view.into();
    for (key, b) in &u.d_views {
        css_toggle(b, "on", *key == view);
    }
    u.d_role_button.set_visible(view == "picks");
    if calc {
        dota_calc();
    }
}

fn dota_next_role() {
    let u = ui();
    let next = (u.d_role.get() + 1) % dota::ROLES.len();
    u.d_role.set(next);
    u.d_role_button.set_label(&format!("Rol: {}", dota::ROLES[next].0));
    dota_calc();
}

fn dota_matches() -> Vec<Hero> {
    let u = ui();
    let catalog = u.d_catalog.borrow().clone();
    dota::search(&u.d_entry.text(), &catalog, &dota_used())
}

fn dota_add(hero: i64) {
    let u = ui();
    {
        let mode = u.d_mode.borrow();
        let mut st = u.d_state.borrow_mut();
        match mode.as_str() {
            "me" => st.me = Some(hero),
            "enemies" if st.enemies.len() < 5 => st.enemies.push(hero),
            "allies" if st.allies.len() < 4 => st.allies.push(hero),
            _ => {}
        }
    }
    u.d_entry.set_text("");
    dota_side();
    dota_calc();
}

fn dota_remove(group: &str, hero: i64) {
    let u = ui();
    {
        let mut st = u.d_state.borrow_mut();
        match group {
            "me" => st.me = None,
            "enemies" => st.enemies.retain(|h| *h != hero),
            _ => st.allies.retain(|h| *h != hero),
        }
    }
    if group != "me" {
        u.d_rejected.borrow_mut().insert(hero); // si lo quitas a mano, la detección no lo repone
    }
    dota_side();
    dota_calc();
}

fn dota_clear(calc: bool) {
    let u = ui();
    *u.d_state.borrow_mut() = DraftState::default();
    u.d_auto.borrow_mut().clear();
    u.d_rejected.borrow_mut().clear();
    u.d_roshan.set(None);
    u.d_buybacks.borrow_mut().clear();
    u.d_clock.set(None);
    if let Some(s) = SCANNER.get() {
        s.reset();
    }
    dota_side();
    if calc {
        dota_calc();
    }
}

fn dota_side() {
    let u = ui();
    clear(&u.d_side);
    for hero in dota_matches() {
        let id = hero.id;
        fixed(&u.d_side, &hero_button(&format!("+ {}", hero.name), id, None, move || dota_add(id)));
    }
    let (enemies, allies, me) = {
        let st = u.d_state.borrow();
        (st.enemies.clone(), st.allies.clone(), st.me)
    };
    let auto = enemies.iter().any(|e| u.d_auto.borrow().contains(e));
    let mine: Vec<i64> = me.into_iter().collect();
    let groups: [(&str, &'static str, &[i64]); 3] = [
        (if auto { "Rivales · auto" } else { "Rivales" }, "enemies", &enemies),
        ("Aliados", "allies", &allies),
        ("Yo", "me", &mine),
    ];
    for (title, key, members) in groups {
        if !members.is_empty() {
            fixed(&u.d_side, &label(title, Some("head")));
        }
        for hero in members {
            let hero = *hero;
            let text = format!("{}  ×", hero_name(hero, &format!("#{hero}")));
            fixed(&u.d_side, &hero_button(&text, hero, Some("Quitar"), move || dota_remove(key, hero)));
        }
    }
    u.d_side.show_all();
}

fn dota_calc() {
    let u = ui();
    if u.d_catalog.borrow().is_empty() {
        return;
    }
    let view = u.d_current.borrow().clone();
    let (enemies, me, owned) = {
        let st = u.d_state.borrow();
        (st.enemies.clone(), st.me, st.owned.clone())
    };
    let used = dota_used();
    if view == "timers" {
        u.d_generation.set(u.d_generation.get() + 1); // un cálculo en curso no debe pisar esta vista
        return dota_show_timers();
    }
    if view == "picks" && enemies.is_empty() {
        return fill_note("dota", "no-enemies", "Añade a los rivales para ver quién los contrarresta.");
    }
    if view != "picks" && me.is_none() {
        return fill_note("dota", "no-hero", "Elige tu héroe con «Yo», o toca un counter.");
    }
    let generation = u.d_generation.get() + 1;
    u.d_generation.set(generation);
    u.d_pending.set(false);
    if u.busy.borrow().contains("dota-calc") {
        u.d_pending.set(true);
        return;
    }
    let role = dota::ROLES[u.d_role.get()].1;
    let picks = view == "picks";
    bg("dota-calc", move || {
        if picks {
            dota::counters(&enemies, &used, role).ok()
        } else {
            dota::item_plan(me.unwrap_or(0), &enemies, &owned).ok()
        }
    }, move |result| {
        let u = ui();
        if generation == u.d_generation.get() {
            if picks { dota_show_picks(result.flatten()) } else { dota_show_items(result.flatten()) }
        }
        if u.d_pending.replace(false) {
            dota_calc();
        }
    });
}

fn time_row(title: &str, refresh: Refresh, action: Option<(&str, Box<dyn Fn()>)>, image: Option<gtk::Image>) -> gtk::Widget {
    let line = hbox(8);
    line.set_margin_start(6);
    if let Some(image) = &image {
        fixed(&line, image);
    }
    grow(&line, &ellipsized(title, None));
    let value = label("", Some("time"));
    fixed(&line, &value);
    if let Some((text, callback)) = action {
        fixed(&line, &button(text, &["small"], None, callback));
    }
    ui().d_times.borrow_mut().push((value, refresh));
    line.upcast()
}

fn next_row(index: usize) -> gtk::Widget {
    let line = hbox(8);
    line.set_margin_start(6);
    let name = ellipsized("", None);
    let value = label("", Some("time"));
    grow(&line, &name);
    fixed(&line, &value);
    let refresh: Refresh = Rc::new(move |clock| match dota::upcoming(clock).get(index) {
        Some((event, left)) => {
            name.set_text(event);
            dota::since_text(*left)
        }
        None => {
            name.set_text("");
            String::new()
        }
    });
    ui().d_times.borrow_mut().push((value, refresh));
    line.upcast()
}

fn dota_show_timers() {
    let u = ui();
    if u.d_clock.get().is_none() {
        return fill_note("dota", "no-clock", "Los tiempos empiezan cuando Dota envía el reloj de la partida.");
    }
    let enemies = u.d_state.borrow().enemies.clone();
    let mut used: Vec<i64> = u.d_buybacks.borrow().keys().copied().collect();
    used.sort_unstable();
    let marked = u.d_roshan.get().is_some();
    let signature = json!(["timers", !marked, enemies, used]).to_string();
    if u.lists["dota"].shown.borrow().as_deref() == Some(signature.as_str()) {
        return dota_tick();
    }
    u.d_times.borrow_mut().clear();
    let mut rows = vec![head("Roshan")];
    let mark: Box<dyn Fn()> = Box::new(|| {
        let u = ui();
        u.d_roshan.set(if u.d_roshan.get().is_some() { None } else { u.d_clock.get() });
        dota_show_timers();
    });
    rows.push(time_row("Estado", Rc::new(|c| dota::roshan_status(c, ui().d_roshan.get()).0), Some((if marked { "Deshacer" } else { "Murió" }, mark)), None));
    if marked {
        rows.push(time_row("Aegis (aprox.)", Rc::new(|c| match dota::roshan_status(c, ui().d_roshan.get()).1 {
            Some(left) if left > 0 => dota::since_text(left),
            _ => "Expirado".into(),
        }), None, None));
    }
    rows.push(head("Próximos"));
    (0..4).for_each(|i| rows.push(next_row(i)));
    if !enemies.is_empty() {
        rows.push(head("Buyback rival (aprox.)"));
    }
    for hero in enemies {
        let is_used = u.d_buybacks.borrow().contains_key(&hero);
        let toggle: Box<dyn Fn()> = Box::new(move || {
            let u = ui();
            let clock = u.d_clock.get();
            {
                let mut marks = u.d_buybacks.borrow_mut();
                if marks.remove(&hero).is_none() {
                    if let Some(clock) = clock {
                        marks.insert(hero, clock);
                    }
                }
            }
            dota_show_timers();
        });
        let refresh: Refresh = Rc::new(move |c| match ui().d_buybacks.borrow().get(&hero) {
            Some(used) if used + dota::BUYBACK - c > 0 => dota::since_text(used + dota::BUYBACK - c),
            _ => "Disponible".into(),
        });
        rows.push(time_row(&hero_name(hero, "?"), refresh, Some((if is_used { "Deshacer" } else { "Lo usó" }, toggle)), Some(hero_image(hero, 37, 21))));
    }
    fill("dota", signature, rows);
    dota_tick();
}

fn dota_tick() {
    let u = ui();
    let Some(clock) = u.d_clock.get() else { return };
    if *u.current.borrow() != "dota" || *u.d_current.borrow() != "timers" {
        return;
    }
    let rows: Vec<(gtk::Label, Refresh)> = u.d_times.borrow().clone();
    for (value, refresh) in rows {
        value.set_text(&refresh(clock));
    }
}

pub fn timer_alert() -> bool {
    let u = ui();
    dota::timer_alert(u.d_clock.get(), u.d_roshan.get(), &u.d_buybacks.borrow())
}

fn dota_show_picks(rows: Option<Value>) {
    let Some(rows) = rows else { return fill_note("dota", "error", "Sin datos de OpenDota ahora mismo.") };
    let view = rows.as_array().into_iter().flatten().map(|r| {
        let id = r["id"].as_i64().unwrap_or(0);
        let number = |k: &str| r[k].as_f64().unwrap_or(0.0);
        row(s(r, "name"), Row {
            detail: format!("{:+.1} vs {}", number("best_edge"), s(r, "best")),
            action: Some(Box::new(move || {
                ui().d_state.borrow_mut().me = Some(id);
                dota_side();
                dota_view("items", true);
            })),
            right: format!("{:+.1}", number("score")),
            right_css: Some(if number("edge") >= 0.0 { "up" } else { "down" }),
            image: Some(hero_image(id, 46, 26)),
        })
    }).collect();
    fill("dota", rows.to_string(), view);
}

fn item_image(item: &Value, width: i32, height: i32) -> gtk::Image {
    dota_image("item", s(item, "key").to_string(), item["img"].as_str().map(str::to_string), width, height)
}

fn dota_show_items(plan: Option<Value>) {
    let Some(plan) = plan else { return fill_note("dota", "error", "Sin datos de objetos ahora mismo.") };
    let hero = plan["hero_id"].as_i64().unwrap_or(0);
    let mut view = vec![row(&format!("Build de {}", s(&plan, "hero")), Row { image: Some(hero_image(hero, 46, 26)), ..Row::default() })];
    let counter = plan["counter"].as_array().cloned().unwrap_or_default();
    if !counter.is_empty() {
        view.push(head("Contra este equipo"));
        for c in &counter {
            view.push(row(s(c, "item"), Row { detail: s(c, "why").into(), image: Some(item_image(c, 36, 27)), ..Row::default() }));
        }
    }
    for stage in plan["stages"].as_array().into_iter().flatten() {
        let items = stage["items"].as_array().cloned().unwrap_or_default();
        if items.is_empty() {
            continue;
        }
        view.push(head(s(stage, "title")));
        let tiles = hbox(4);
        for item in &items {
            let tile = vbox(2);
            tile.set_size_request(92, -1);
            tile.set_tooltip_text(Some(s(item, "name")));
            let icon = item_image(item, 48, 36);
            icon.set_halign(gtk::Align::Center);
            fixed(&tile, &icon);
            let name = ellipsized(s(item, "name"), Some("tile"));
            name.set_xalign(0.5);
            fixed(&tile, &name);
            fixed(&tiles, &tile);
        }
        view.push(tiles.upcast());
    }
    fill("dota", plan.to_string(), view);
}

pub fn needs_vision() -> bool {
    ui().d_state.borrow().enemies.len() < 5
}

pub fn apply_vision(seen: &Seen) {
    let u = ui();
    let team = u.d_live.borrow().as_ref().and_then(|l| l["team"].as_str().map(str::to_string));
    let me = u.d_state.borrow().me;
    let Some(right) = enemy_on_right(team.as_deref(), me, seen) else { return };
    let (foes, friends) = if right { (&seen.right, &seen.left) } else { (&seen.left, &seen.right) };
    let mut changed = false;
    {
        let mut st = u.d_state.borrow_mut();
        let rejected = u.d_rejected.borrow();
        for (enemy, heroes, room) in [(true, foes, 5), (false, friends, 4)] {
            for hero in heroes {
                let taken = Some(*hero) == st.me || st.enemies.contains(hero) || st.allies.contains(hero) || rejected.contains(hero);
                let group = if enemy { &mut st.enemies } else { &mut st.allies };
                if !taken && group.len() < room {
                    group.push(*hero);
                    u.d_auto.borrow_mut().insert(*hero);
                    changed = true;
                }
            }
        }
    }
    if changed {
        dota_side();
        dota_calc();
    }
}

fn ids(v: &Value) -> Vec<i64> {
    v.as_array().into_iter().flatten().filter_map(Value::as_i64).collect()
}

pub fn sync_dota(live: &Value) {
    let u = ui();
    if !live.is_object() {
        u.d_clock.set(None); // sin datos recientes no hay reloj que mostrar
        return;
    }
    u.d_clock.set(live["clock"].as_i64());
    let without_clock = |v: &Value| {
        let mut v = v.clone();
        v.as_object_mut().map(|m| m.remove("clock"));
        v
    };
    let previous = u.d_live.borrow().clone();
    if previous.as_ref().is_some_and(|p| without_clock(p) == without_clock(live)) {
        return dota_tick();
    }
    if previous.as_ref().is_some_and(|p| !live["match_id"].is_null() && live["match_id"] != "" && live["match_id"] != p["match_id"]) {
        dota_clear(false); // partida nueva: no arrastrar el draft anterior
        u.d_clock.set(live["clock"].as_i64());
    }
    *u.d_live.borrow_mut() = Some(live.clone());
    {
        let mut st = u.d_state.borrow_mut();
        st.me = live["hero_id"].as_i64().or(st.me);
        st.owned = string_list(&live["owned"]);
        st.bans = ids(&live["bans"]);
        let enemies = ids(&live["enemies"]);
        if !enemies.is_empty() {
            st.enemies = enemies.into_iter().take(5).collect();
        }
        let me = st.me;
        let allies = ids(&live["allies"]);
        if !allies.is_empty() {
            st.allies = allies.into_iter().filter(|h| Some(*h) != me).take(4).collect();
        }
    }
    dota_side();
    dota_calc();
}

// ── Foco ──

fn focus_paint() {
    let u = ui();
    u.f_time.set_text(&clock(u.focus_left.get() as f64));
    u.f_start.set_label(if u.focus_running.get() { "Pausar" } else { "Empezar" });
}

fn focus_set(minutes: i64) {
    let u = ui();
    u.focus_running.set(false);
    u.focus_total.set(minutes * 60);
    u.focus_left.set(minutes * 60);
    focus_paint();
}

fn focus_toggle() {
    let u = ui();
    if u.focus_left.get() <= 0 {
        u.focus_left.set(u.focus_total.get());
    }
    u.focus_running.set(!u.focus_running.get());
    focus_paint();
}

pub fn focus_tick() {
    let u = ui();
    if !u.focus_running.get() {
        return;
    }
    u.focus_left.set(u.focus_left.get() - 1);
    if u.focus_left.get() <= 0 {
        u.focus_running.set(false);
        detached("notify-send", &["-a", "Demon GPT", "Foco terminado", "Tómate un descanso."]);
    }
    focus_paint();
}

// ── Comprobación de maquetación ──

/// Ninguna vista puede necesitar más espacio que el del notch. Con carpeta, guarda una imagen de cada vista.
pub fn check_layout(dir: Option<&str>) -> i32 {
    const LONG: &str = "Nombre extremadamente largo de una canción o de un héroe que no debería romper nada";
    let (max_w, max_h) = (OPEN_W - 2 * (FLARE + 10), OPEN_H - 16);
    let u = build_ui(true);
    u.stack.set_transition_type(gtk::StackTransitionType::None);
    let window = gtk::OffscreenWindow::new();
    window.add(&u.panel);
    window.set_default_size(max_w, max_h);
    u.panel.set_size_request(max_w, max_h);
    window.show_all();
    u.approval.hide();
    let failures = RefCell::new(vec![]);
    let check = |name: &str| {
        u.panel.set_size_request(-1, -1);
        for _ in 0..3 {
            while gtk::events_pending() {
                gtk::main_iteration();
            }
        }
        let (w, h) = (u.panel.preferred_width().0, u.panel.preferred_height().0);
        if w > max_w || h > max_h {
            failures.borrow_mut().push(format!("{name}: {w}x{h} > {max_w}x{max_h}"));
        }
        u.panel.set_size_request(max_w, max_h);
        for _ in 0..3 {
            while gtk::events_pending() {
                gtk::main_iteration();
            }
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
        if let (Some(dir), Some(p)) = (dir, window.pixbuf()) {
            let _ = p.savev(format!("{dir}/{name}.png"), "png", &[]);
        }
    };
    let catalog: IndexMap<i64, Hero> = (1..8).map(|i| (i, Hero { id: i, name: format!("{LONG} {i}"), roles: vec![], winrate: 50.0, img: None })).collect();
    *u.d_catalog.borrow_mut() = Arc::new(catalog);
    {
        let mut st = u.d_state.borrow_mut();
        st.enemies = vec![1, 2, 3, 4, 5];
        st.allies = vec![6];
        st.me = Some(7);
    }
    *u.claude_sessions.borrow_mut() = vec![json!({"folder": "un-proyecto-con-nombre-muy-largo", "state": "working", "tool": "Bash"})];
    *u.discord.borrow_mut() = Some(Discord { mics: vec![1], outputs: vec![2], mic_muted: true, deaf: true });
    for (key, _) in TABS {
        show_tab(key);
        check(key);
    }
    show_tab("demon");
    show_approval(&[format!("echo {}", LONG.repeat(8))], Some(&format!("Claude Code quiere usar Bash · {LONG}")));
    check("aprobacion");
    show_approval(&[], None);
    show_tab("music");
    show_music(Some(Music { player: "x".into(), status: "Playing".into(), title: LONG.into(), artist: LONG.into(), art: String::new(), length: 9.0, position: 1.0, volume: 0.5, shuffle: None, looping: None }));
    check("musica");
    show_tab("discord");
    show_discord();
    check("discord");
    show_tab("audio");
    let streams: Vec<Value> = (0..6).map(|i| json!({"index": i, "name": LONG, "volume": 50, "mute": true})).collect();
    show_audio(Some(json!({"master": {"volume": 50, "mute": false}, "streams": streams})));
    check("audio");
    show_tab("claude");
    show_claude(Some(json!({"five_hour": {"pct": 99.0, "left": 90000.0}, "seven_day": {"pct": 99.0, "left": 900000.0},
        "models": [[LONG, 1_000_000_000u64]], "totals": {"Hoy": {"messages": 99999, "tokens": 10_000_000_000u64, "cache": 100_000_000_000u64}}})));
    check("claude");
    show_tab("agents");
    show_agents(Some(json!({"sessions": [{"name": "Claude Code", "folder": LONG, "window": "0xabc"}], "idle": ["Codex"], "missing": ["Hermes", LONG], "models": ["Ollama"]})));
    check("agentes");
    show_tab("github");
    show_github(Some(json!({"error": false, "rows": [{"kind": "Tuya", "title": LONG, "repo": LONG, "url": "https://github.com/x"}]})));
    check("github");
    show_tab("market");
    let kalshi: Value = serde_json::from_str(include_str!("../tests/kalshi.json")).expect("fixture kalshi");
    show_market(Some(json!({"coins": [{"symbol": "BTC", "usd": 1234567.5, "change": -1.25}], "kalshi": kalshi})));
    check("mercado");
    show_tab("dota");
    let picks: Vec<Value> = (1..9).map(|i| json!({"id": i, "name": LONG, "best": LONG, "best_edge": 9.9, "score": 9.9, "edge": 9.9})).collect();
    dota_show_picks(Some(Value::Array(picks)));
    check("counters");
    let item = json!({"name": LONG, "key": "x", "img": null});
    dota_show_items(Some(json!({"hero": LONG, "hero_id": 7, "counter": [{"item": LONG, "key": "x", "why": LONG, "img": null}],
                                "stages": [{"title": "Tarde", "items": [item, item, item, item]}]})));
    check("objetos");
    u.d_clock.set(Some(1000));
    u.d_roshan.set(Some(600));
    u.d_buybacks.borrow_mut().insert(1, 900);
    dota_view("timers", true);
    dota_tick();
    check("tiempos");
    let failures = failures.into_inner();
    println!("{}", if failures.is_empty() { "maquetación ok".to_string() } else { failures.join("\n") });
    i32::from(!failures.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separa_miles() {
        assert_eq!(thousands(1234567.5), "1,234,567.50");
        assert_eq!(thousands(12.0), "12.00");
        assert_eq!(thousands(-1000.0), "-1,000.00");
    }

    #[test]
    fn recorta_por_caracteres() {
        assert_eq!(tail("añb", 2), "ñb");
    }
}
