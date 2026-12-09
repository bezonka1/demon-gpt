//! Notch de Demon GPT en cada monitor; al tocarlo se despliega el panel.
mod dota;
mod panel;
mod services;
mod sprite;
mod vision;

use gtk::prelude::*;
use gtk_layer_shell::{Edge, KeyboardMode, Layer, LayerShell};
use panel::{Ev, EVENTS, bg, build_ui, ui};
use serde_json::{Value, json};
use services::*;
use sprite::rgb;
use std::cell::{Cell, RefCell};
use std::f64::consts::PI;
use std::time::{Duration, Instant};

pub const PIXEL_SIZE: i32 = 40;
pub const BAR_LINE_Y: f64 = 38.5; // línea inferior de waybar (39 px de alto reales)
pub const CLOSED_W: i32 = 236;
pub const CLOSED_H: i32 = 50;
pub const GAME_W: i32 = 84;
pub const GAME_LEFT: i32 = 300; // libre entre los botones de menú y la barra de héroes de Dota
pub const OPEN_W: i32 = 690;
pub const OPEN_H: i32 = 252;
pub const FLARE: i32 = 20;
const VISION_SECONDS: u64 = 4;
const ANIM_SECONDS: f64 = 0.24;
const AUTO_CLOSE: u32 = 15;
const GAME_AUTO_CLOSE: u32 = 6;

pub struct Notch {
    window: gtk::Window,
    model: String,
    shape: gtk::DrawingArea,
    pill: gtk::Button,
    label: gtk::Label,
    slot: gtk::Box,
    progress: Cell<f64>,
    target: Cell<f64>,
    anim_from: Cell<f64>,
    anim_start: Cell<Instant>,
    animating: Cell<bool>,
    leave_timer: RefCell<Option<glib::SourceId>>,
    game: Cell<bool>,
    closed_w: Cell<i32>,
}

impl Notch {
    fn new(monitor: &gdk::Monitor) -> &'static Notch {
        let window = gtk::Window::new(gtk::WindowType::Toplevel);
        window.init_layer_shell();
        window.set_namespace("demon-island");
        window.set_layer(Layer::Top);
        window.set_anchor(Edge::Top, true);
        window.set_exclusive_zone(-1); // ignora la zona de waybar para tocar el borde
        window.set_monitor(monitor);
        if let Some(visual) = WidgetExt::screen(&window).and_then(|s| s.rgba_visual()) {
            window.set_visual(Some(&visual));
        }
        window.set_app_paintable(true);

        let overlay = gtk::Overlay::new();
        overlay.set_halign(gtk::Align::Center);
        overlay.set_valign(gtk::Align::Start);
        window.add(&overlay);
        let shape = gtk::DrawingArea::new();
        shape.set_size_request(CLOSED_W, CLOSED_H);
        overlay.add(&shape);

        let pill = gtk::Button::new();
        pill.style_context().add_class("pill");
        pill.set_margin_start(FLARE);
        pill.set_margin_end(FLARE);
        pill.set_tooltip_text(Some("Abrir el panel de Demon"));
        let inner = gtk::Box::new(gtk::Orientation::Horizontal, 8);
        inner.set_halign(gtk::Align::Center);
        let sprite_area = panel::sprite_area(PIXEL_SIZE);
        let label = panel::label("Demon GPT", None);
        label.set_ellipsize(pango::EllipsizeMode::End);
        inner.pack_start(&sprite_area, false, false, 0);
        inner.pack_start(&label, false, false, 0);
        pill.add(&inner);
        overlay.add_overlay(&pill);

        let slot = gtk::Box::new(gtk::Orientation::Horizontal, 0);
        slot.set_margin_start(FLARE + 10);
        slot.set_margin_end(FLARE + 10);
        slot.set_margin_top(6);
        slot.set_margin_bottom(10);
        slot.set_no_show_all(true);
        overlay.add_overlay(&slot);

        let n: &'static Notch = Box::leak(Box::new(Notch {
            window,
            model: monitor.model().map_or(String::new(), |m| m.to_string()),
            shape,
            pill,
            label,
            slot,
            progress: Cell::new(0.0),
            target: Cell::new(0.0),
            anim_from: Cell::new(0.0),
            anim_start: Cell::new(Instant::now()),
            animating: Cell::new(false),
            leave_timer: RefCell::new(None),
            game: Cell::new(false),
            closed_w: Cell::new(CLOSED_W),
        }));
        n.shape.connect_draw(move |_, cr| {
            n.on_shape(cr);
            glib::Propagation::Proceed
        });
        n.pill.connect_clicked(move |_| toggle(n));
        n.window.add_events(gdk::EventMask::ENTER_NOTIFY_MASK | gdk::EventMask::LEAVE_NOTIFY_MASK);
        n.window.connect_enter_notify_event(move |_, _| {
            n.cancel_leave();
            glib::Propagation::Proceed
        });
        n.window.connect_leave_notify_event(move |_, event| {
            if n.is_open() && event.detail() != gdk::NotifyType::Inferior {
                n.start_leave();
            }
            glib::Propagation::Proceed
        });
        n.window.connect_key_press_event(move |_, event| {
            if event.keyval() == gdk::keys::constants::Escape && n.is_open() {
                if awaiting() { answer(false) } else { close_all() }
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
        n
    }

    fn is_open(&self) -> bool {
        self.target.get() == 1.0
    }

    fn open(&'static self) {
        let panel = &ui().panel;
        if let Some(parent) = panel.parent().and_then(|p| p.downcast::<gtk::Container>().ok()) {
            parent.remove(panel);
        }
        self.slot.pack_start(panel, true, true, 0);
        panel.set_opacity(0.0);
        self.slot.show();
        self.pill.hide();
        self.shape.set_size_request(OPEN_W, OPEN_H);
        // el foco exclusivo hace que Dota suelte el ratón; el cierre rápido le devuelve el teclado
        self.window.set_keyboard_mode(if self.game.get() { KeyboardMode::Exclusive } else { KeyboardMode::OnDemand });
        if self.game.get() {
            self.start_leave();
        }
        self.animate(1.0);
    }

    fn close(&'static self) {
        self.cancel_leave();
        self.window.set_keyboard_mode(KeyboardMode::None);
        self.animate(0.0);
    }

    fn animate(&'static self, target: f64) {
        self.target.set(target);
        self.anim_from.set(self.progress.get());
        self.anim_start.set(Instant::now());
        if !self.animating.replace(true) {
            glib::timeout_add_local(Duration::from_millis(16), move || self.step());
        }
    }

    fn step(&self) -> glib::ControlFlow {
        let k = (self.anim_start.get().elapsed().as_secs_f64() / ANIM_SECONDS).min(1.0);
        let eased = 1.0 - (1.0 - k).powi(3);
        let progress = self.anim_from.get() + (self.target.get() - self.anim_from.get()) * eased;
        self.progress.set(progress);
        if !self.slot.children().is_empty() {
            ui().panel.set_opacity(((progress - 0.5) * 2.0).max(0.0));
        }
        self.shape.queue_draw();
        if k < 1.0 {
            return glib::ControlFlow::Continue;
        }
        self.animating.set(false);
        if self.target.get() == 0.0 {
            for child in self.slot.children() {
                self.slot.remove(&child);
            }
            self.slot.hide();
            self.pill.show();
            self.shape.set_size_request(self.closed_w.get(), CLOSED_H);
            self.window.resize(1, 1);
        }
        glib::ControlFlow::Break
    }

    /// Solo con Dota activo: encima del juego y apartado de su barra superior.
    fn set_game(&self, on: bool) {
        if self.game.replace(on) == on {
            return;
        }
        // tapada por un juego no recibe frames y el cambio no se confirmaría: hay que remapearla
        self.window.hide();
        self.window.set_layer(if on { Layer::Overlay } else { Layer::Top });
        self.window.set_anchor(Edge::Left, on);
        self.window.set_layer_shell_margin(Edge::Left, if on { GAME_LEFT } else { 0 });
        self.closed_w.set(if on { GAME_W } else { CLOSED_W });
        self.label.set_visible(!on);
        if self.target.get() == 0.0 {
            self.shape.set_size_request(self.closed_w.get(), CLOSED_H);
            self.window.resize(1, 1);
        }
        self.window.show();
        self.shape.queue_draw();
    }

    fn on_shape(&self, cr: &cairo::Context) {
        let e = self.progress.get();
        let area_w = f64::from(self.shape.allocated_width());
        let closed = f64::from(self.closed_w.get());
        let w = closed + (f64::from(OPEN_W) - closed) * e;
        let h = f64::from(CLOSED_H) + f64::from(OPEN_H - CLOSED_H) * e - 0.5;
        let x = (area_w - w) / 2.0;
        let (f, r) = (f64::from(FLARE), 10.0 + 12.0 * e);
        cr.move_to(x, 0.0);
        cr.curve_to(x + f * 0.7, 0.0, x + f, f * 0.3, x + f, f);
        cr.line_to(x + f, h - r);
        cr.arc_negative(x + f + r, h - r, r, PI, PI / 2.0);
        cr.line_to(x + w - f - r, h);
        cr.arc_negative(x + w - f - r, h - r, r, PI / 2.0, 0.0);
        cr.line_to(x + w - f, f);
        cr.curve_to(x + w - f, f * 0.3, x + w - f * 0.7, 0.0, x + w, 0.0);
        let Ok(path) = cr.copy_path() else { return };
        cr.close_path();
        cr.set_source_rgb(0.0, 0.0, 0.0);
        let _ = cr.fill();
        cr.rectangle(0.0, BAR_LINE_Y, area_w, f64::from(OPEN_H)); // el trazo continúa la línea de waybar
        cr.clip();
        cr.append_path(&path);
        cr.set_line_width(1.0);
        let state = ui().state.borrow();
        if matches!(state.as_str(), "approval" | "error") {
            let c = rgb("#dc2626");
            cr.set_source_rgb(c.0, c.1, c.2);
        } else if matches!(state.as_str(), "thinking" | "running" | "listening") {
            let c = rgb("#991b1b");
            cr.set_source_rgb(c.0, c.1, c.2);
        } else {
            let c = rgb("#e63946");
            cr.set_source_rgba(c.0, c.1, c.2, 0.35);
        }
        let _ = cr.stroke();
    }

    fn cancel_leave(&self) {
        if let Some(id) = self.leave_timer.borrow_mut().take() {
            id.remove();
        }
    }

    fn start_leave(&'static self) {
        self.cancel_leave();
        let seconds = if self.game.get() { GAME_AUTO_CLOSE } else { AUTO_CLOSE };
        let id = glib::timeout_add_seconds_local(seconds, move || {
            *self.leave_timer.borrow_mut() = None;
            let u = ui();
            if !(awaiting() || u.pinned.get() || !u.entry.text().is_empty() || u.seeking.get()) {
                close_all();
            }
            glib::ControlFlow::Break
        });
        *self.leave_timer.borrow_mut() = Some(id);
    }
}

pub fn awaiting() -> bool {
    let u = ui();
    !u.commands.borrow().is_empty() || u.claude_req.borrow().is_some()
}

pub fn close_all() {
    for n in ui().notches.borrow().iter() {
        if n.is_open() {
            n.close();
        }
    }
}

fn toggle(notch: &'static Notch) {
    let was_open = notch.is_open();
    close_all();
    if !was_open {
        let u = ui();
        u.auto_opened.set(false);
        notch.open();
        if u.game_model.borrow().is_some() {
            panel::show_tab("dota");
        }
        panel::refresh();
    }
}

fn focused_notch() -> Option<&'static Notch> {
    let notches = ui().notches.borrow();
    let raw = run(&["hyprctl", "monitors", "-j"], 4.0).1;
    let monitors: Value = serde_json::from_str(&raw).unwrap_or(json!([]));
    let model = monitors.as_array()?.iter().find(|m| m["focused"] == true).and_then(|m| m["model"].as_str());
    model.and_then(|m| notches.iter().find(|n| n.model.contains(m))).or(notches.first()).copied()
}

pub fn answer(ok: bool) {
    let u = ui();
    let ask_id = u.ask_id.get();
    let req = u.claude_req.borrow_mut().take();
    panel::show_approval(&[], None);
    u.commands.borrow_mut().clear();
    *u.approval_view.borrow_mut() = None;
    bg("answer", move || {
        let _ = match req {
            Some(req) => api("/claude/answer", Some(json!({"id": req["id"], "ok": ok})), 2.0),
            None => api("/island/answer", Some(json!({"ask_id": ask_id, "ok": ok})), 2.0),
        };
    }, |_| {});
}

fn update_labels() {
    let u = ui();
    let mut text = u.server_label.borrow().clone();
    if *u.state.borrow() == "idle" {
        let in_call = u.discord.borrow().as_ref().is_some_and(|d| !d.mics.is_empty());
        let music = u.music.borrow();
        let playing = music.as_ref().filter(|m| m.status == "Playing" && !m.title.is_empty());
        if in_call && panel::mic_is_muted() {
            text = "Micrófono silenciado".into();
        } else if u.focus_running.get() {
            text = format!("Foco {}", clock(u.focus_left.get() as f64));
        } else if let Some(m) = playing {
            text = m.title.clone();
        } else if let Some(s) = u.claude_sessions.borrow().iter().find(|s| s["state"] == "working") {
            let tool = s["tool"].as_str().filter(|t| !t.is_empty()).unwrap_or("pensando");
            text = format!("Claude · {tool}");
        }
    }
    let text = if text.is_empty() { "Demon GPT".to_string() } else { text };
    for n in u.notches.borrow().iter() {
        n.label.set_text(&text);
    }
}

pub fn refresh_labels() {
    update_labels();
}

fn got_game(window: Option<GameWindow>) {
    let u = ui();
    let model = window.as_ref().map(|w| w.model.clone());
    *u.game_window.borrow_mut() = window;
    for n in u.notches.borrow().iter() {
        n.set_game(model.as_ref().is_some_and(|m| n.model.contains(m.as_str())));
    }
    *u.game_model.borrow_mut() = model;
}

fn got_discord(state: Discord) {
    let u = ui();
    *u.discord.borrow_mut() = Some(state.clone());
    let (want_mic, want_deaf) = (u.want_mic.get(), u.want_deaf.get());
    // una llamada nueva crea flujos nuevos: se les aplica lo que elegiste
    if (want_mic.is_some() || want_deaf.is_some())
        && ((!state.mics.is_empty() && state.mic_muted != panel::mic_is_muted())
            || (want_deaf.is_some() && !state.outputs.is_empty() && Some(state.deaf) != want_deaf))
    {
        panel::discord_sync();
    }
    panel::show_discord();
    update_labels();
}

fn second(started: Instant) -> glib::ControlFlow {
    let u = ui();
    let t = started.elapsed().as_secs();
    panel::focus_tick();
    if u.notches.borrow().iter().any(|n| n.is_open()) {
        panel::refresh();
    } else if t % 3 == 0 {
        panel::refresh_music();
    }
    if t % 2 == 0 {
        bg("game", dota_window, |w| got_game(w.flatten()));
    }
    if t % 60 == 0 && u.game_model.borrow().is_none() {
        bg("claude-alert", check_claude_limits, |_| {}); // sin avisos encima de la partida
    }
    if t % 2 == 1 {
        bg("discord", discord_state, |d| {
            if let Some(d) = d {
                got_discord(d);
            }
        });
    }
    let window = u.game_window.borrow().clone();
    if let Some(window) = window.filter(|_| panel::needs_vision() && t % VISION_SECONDS == 0) {
        bg("vision", move || panel::scanner().scan(&window).ok(), |seen| {
            if let Some(seen) = seen.flatten() {
                panel::apply_vision(&seen);
            }
        });
    }
    update_labels();
    glib::ControlFlow::Continue
}

fn apply(data: Value) {
    let u = ui();
    panel::sync_dota(&data["dota"]);
    *u.claude_sessions.borrow_mut() = data["claude"]["sessions"].as_array().cloned().unwrap_or_default();
    let commands: Vec<String> = data["commands"].as_array().into_iter().flatten().filter_map(|c| Some(c.as_str()?.to_string())).collect();
    let req = data["claude"]["pending"].as_array().and_then(|p| p.first()).filter(|_| commands.is_empty()).cloned();
    *u.commands.borrow_mut() = commands.clone();
    *u.claude_req.borrow_mut() = req.clone();
    let in_game = u.game_model.borrow().is_some();
    let state = if req.is_some() || (in_game && panel::timer_alert()) {
        "approval".to_string()
    } else {
        data["state"].as_str().unwrap_or("idle").to_string()
    };
    let changed = *u.state.borrow() != state;
    *u.state.borrow_mut() = state;
    let label = data["label"].as_str().filter(|l| !l.is_empty()).unwrap_or("Demon GPT");
    *u.server_label.borrow_mut() = if req.is_some() { "Claude pide permiso".into() } else { label.into() };
    u.ask_id.set(data["ask_id"].as_i64().unwrap_or(0));
    let view = match &req {
        Some(r) => Some(format!("claude:{}", r["id"])),
        None if !commands.is_empty() => Some(format!("demon:{}", json!(commands))),
        None => None,
    };
    if view != *u.approval_view.borrow() {
        *u.approval_view.borrow_mut() = view.clone();
        if let Some(r) = &req {
            let text = |k: &str| r[k].as_str().unwrap_or("").to_string();
            panel::show_approval(&[text("summary")], Some(&format!("Claude Code quiere usar {} · {}", text("tool"), text("folder"))));
        } else {
            panel::show_approval(&commands, None);
        }
        if view.is_some() && !in_game {
            // en partida solo avisa con la línea roja
            if u.return_tab.borrow().is_none() {
                *u.return_tab.borrow_mut() = Some(u.current.borrow().clone());
            }
            panel::show_tab("demon");
            if !u.notches.borrow().iter().any(|n| n.is_open()) {
                u.auto_opened.set(true);
                if let Some(n) = focused_notch() {
                    n.open();
                }
            }
        } else if view.is_none() && u.auto_opened.get() {
            u.auto_opened.set(false);
            close_all();
        }
        if view.is_none() {
            let back = u.return_tab.borrow_mut().take();
            if let Some(tab) = back {
                panel::show_tab(&tab); // tras aprobar, vuelve a donde estabas
            }
        }
    }
    if changed {
        for n in u.notches.borrow().iter() {
            n.shape.queue_draw();
        }
    }
    update_labels();
}

fn load_css() {
    let provider = gtk::CssProvider::new();
    provider.load_from_data(panel::CSS.as_bytes()).expect("CSS válido");
    let screen = gdk::Screen::default().expect("sin pantalla");
    gtk::StyleContext::add_provider_for_screen(&screen, &provider, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION);
}

fn start_app() {
    let u = build_ui(false);
    let display = gdk::Display::default().expect("sin pantalla");
    // shortcut: los monitores se leen al arrancar; conectar otro requiere reiniciar la isla
    let notches: Vec<&'static Notch> = (0..display.n_monitors()).filter_map(|i| display.monitor(i)).map(|m| Notch::new(&m)).collect();
    for n in &notches {
        n.window.show_all();
        n.slot.hide();
    }
    *u.notches.borrow_mut() = notches;
    glib::timeout_add_local(Duration::from_millis(83), || {
        let u = ui();
        let frame = u.frame.get() + 1;
        u.frame.set(frame);
        if *u.state.borrow() != "idle" || frame % 3 == 0 {
            // en reposo basta con 4 fps
            for area in u.sprites.borrow().iter().filter(|a| a.is_mapped()) {
                area.queue_draw();
            }
        }
        glib::ControlFlow::Continue
    });
    let started = Instant::now();
    glib::timeout_add_seconds_local(1, move || second(started));
    glib::source::unix_signal_add_local(libc::SIGUSR1, || {
        if let Some(n) = focused_notch() {
            if !(n.game.get() && n.is_open()) {
                toggle(n); // en Dota el clic dentro del panel no debe cerrarlo
            }
        }
        glib::ControlFlow::Continue
    });
    glib::source::unix_signal_add_local(libc::SIGUSR2, || {
        panel::next_tab();
        glib::ControlFlow::Continue
    });
    std::thread::spawn(|| {
        loop {
            let data = api("/island?overlay=1", None, 2.0).unwrap_or_else(|_| {
                json!({"state": "idle", "label": "Demon GPT", "commands": [], "ask_id": 0})
            });
            if EVENTS.get().is_some_and(|tx| tx.send_blocking(Ev::Island(data)).is_err()) {
                return;
            }
            std::thread::sleep(Duration::from_millis(400));
        }
    });
    glib::spawn_future_local(async {
        let rx = panel::events();
        while let Ok(event) = rx.recv().await {
            match event {
                Ev::Island(data) => apply(data),
                Ev::Say(text) => panel::say(&text),
                Ev::Done => panel::send_done(),
            }
        }
    });
    panel::refresh_music();
    bg("server", ensure_server, |_| {});
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("--install-gsi") => {
            match dota::install_gsi() {
                Ok(path) => println!("{}", path.display()),
                Err(e) => {
                    eprintln!("{e}");
                    std::process::exit(1);
                }
            }
            return;
        }
        Some("--detect") => {
            match args.get(1).ok_or("falta el archivo".to_string()).and_then(|f| vision::detect_file(f)) {
                Ok(out) => println!("{out}"),
                Err(e) => {
                    eprintln!("{e}");
                    std::process::exit(1);
                }
            }
            return;
        }
        Some("--counters") => {
            let enemies: Vec<i64> = args.get(1).map_or(vec![], |l| l.split(',').filter_map(|n| n.parse().ok()).collect());
            println!("{}", dota::counters(&enemies, &Default::default(), None).unwrap_or(Value::Null));
            return;
        }
        Some("--items") => {
            let hero = args.get(1).and_then(|h| h.parse().ok()).unwrap_or(1);
            println!("{}", dota::item_plan(hero, &[1, 44], &[]).unwrap_or(Value::Null));
            return;
        }
        _ => {}
    }
    gtk::init().expect("GTK no pudo arrancar");
    load_css();
    if args.first().is_some_and(|a| a == "--check-layout") {
        std::process::exit(panel::check_layout(args.get(1).map(String::as_str)));
    }
    start_app();
    gtk::main();
}
