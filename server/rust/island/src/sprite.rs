//! El demonio en píxeles: misma figura que `static/demon/demon.js`, de donde se lee al compilar.
use cairo::{Context, Filter, Format, ImageSurface, Operator};
use std::f64::consts::{PI, TAU};
use std::sync::OnceLock;

const SOURCE: &str = include_str!("../../../static/demon/demon.js");
const VIEW: f64 = 34.0;

pub type Rgb = (f64, f64, f64);

pub fn rgb(hex: &str) -> Rgb {
    let part = |i: usize| f64::from(u8::from_str_radix(&hex[i..i + 2], 16).unwrap_or(0)) / 255.0;
    (part(1), part(3), part(5))
}

#[derive(Default, Clone, Copy)]
struct Look {
    bob: f64,
    speed: f64,
    jaw: f64,
    eye: f64,
    embers: u32,
    orbit: u32,
    scan: bool,
    alert: bool,
    shake: bool,
    chatter: bool,
    ring: bool,
    glitch: bool,
}

fn look(state: &str) -> Look {
    let base = |bob, speed, jaw, eye, embers| Look { bob, speed, jaw, eye, embers, ..Look::default() };
    match state {
        "greet" => base(1.5, 3.0, 2.0, 1.0, 12),
        "listening" => base(0.4, 2.0, 0.0, 1.0, 5),
        "thinking" => Look { orbit: 6, scan: true, ..base(0.8, 1.8, 0.0, 0.8, 6) },
        "approval" => Look { alert: true, ..base(1.6, 4.0, 1.0, 1.0, 4) },
        "running" => Look { shake: true, chatter: true, ..base(0.3, 3.0, 1.0, 1.0, 16) },
        "speaking" => Look { chatter: true, ..base(0.6, 2.0, 1.0, 0.9, 5) },
        "done" => Look { ring: true, ..base(1.2, 2.5, 2.0, 1.0, 10) },
        "error" => Look { glitch: true, ..base(0.0, 1.0, 1.0, 0.15, 2) },
        _ => base(0.7, 1.4, 0.0, 0.55, 3),
    }
}

fn grid() -> &'static Vec<Vec<char>> {
    static GRID: OnceLock<Vec<Vec<char>>> = OnceLock::new();
    GRID.get_or_init(|| {
        let rows: Vec<Vec<char>> = SOURCE
            .lines()
            .filter_map(|l| l.trim().strip_prefix('"')?.strip_suffix("\",").map(str::to_string))
            .filter(|r| r.len() == 13 && r.chars().all(|c| c == '.' || c.is_ascii_alphabetic()))
            .map(|r| {
                let left: Vec<char> = r.chars().collect();
                left.iter().chain(left[..12].iter().rev()).copied().collect()
            })
            .collect();
        assert!(rows.len() == 26 && rows[0].len() == 25, "figura inesperada en demon.js");
        rows
    })
}

fn color(ch: char) -> Rgb {
    rgb(match ch {
        'r' => "#7f1d1d",
        'R' => "#dc2626",
        'h' => "#ef4444",
        'k' => "#0a0a0a",
        'g' => "#a3a3a3",
        'W' | 'F' => "#f5f5f5",
        'E' => "#000000",
        'M' => "#991b1b",
        _ => "#e5e5e5",
    })
}

fn rnd(n: f64) -> f64 {
    let x = (n * 127.1).sin() * 43758.5453;
    x - x.floor()
}

fn r(v: f64) -> f64 {
    v.round_ties_even()
}

fn draw(cr: &Context, state: &str, t: f64, headphones: bool) {
    let s = look(state);
    let cell = |x: f64, y: f64, c: Rgb, a: f64| {
        cr.set_source_rgba(c.0, c.1, c.2, a);
        cr.rectangle(r(x), r(y), 1.0, 1.0);
        let _ = cr.fill();
    };
    let (hot, dark, red, white) = (rgb("#ef4444"), rgb("#7f1d1d"), rgb("#dc2626"), rgb("#ffffff"));
    let rows = grid();
    let cols = rows[0].len() as f64;
    let ox = ((VIEW - cols) / 2.0).floor() + if s.shake { r((t * 47.0).sin()) } else { 0.0 };
    let oy = 6.0 + r((t * s.speed).sin() * s.bob);
    let jaw = if s.chatter { r(((t * 16.0).sin() + 1.0) / 2.0 * 2.0) } else { s.jaw };
    let tick = (t * 12.0).floor();

    for i in 0..s.embers {
        let i = f64::from(i);
        let life = (t * (0.25 + rnd(i) * 0.35) + rnd(i + 9.0)).rem_euclid(1.0);
        let x = 2.0 + rnd(i + 3.0) * (VIEW - 4.0) + (t * 2.0 + i).sin() * 1.2;
        cell(x.trunc(), (VIEW - 2.0 - life * (VIEW - 3.0)).trunc(), if life < 0.5 { hot } else { dark }, 1.0 - life);
    }
    for (y, row) in rows.iter().enumerate() {
        let fy = y as f64;
        let slip = if s.glitch && rnd(fy + tick) > 0.72 { r(rnd(fy * 3.0 + tick) * 6.0 - 3.0) } else { 0.0 };
        for (x, ch) in row.iter().enumerate() {
            match ch {
                '.' => {}
                'J' => cell(x as f64 + ox, fy + oy + jaw, color(*ch), 1.0),
                _ => cell(x as f64 + ox + slip, fy + oy, color(*ch), 1.0),
            }
        }
    }
    let glow = (s.eye * (0.8 + 0.2 * (t * 5.0).sin())).min(1.0);
    let gaze = if s.scan { r((t * 2.4).sin()) } else { 0.0 };
    let mid = (cols - 1.0) / 2.0;
    for side in [-1.0, 1.0] {
        let ex = mid + side * 3.0 + gaze + ox;
        for dy in [0.0, 1.0] {
            cell(ex - 1.0, 11.0 + dy + oy, red, glow * 0.45);
            cell(ex + 1.0, 11.0 + dy + oy, red, glow * 0.45);
            cell(ex, 11.0 + dy + oy, if dy > 0.0 { hot } else { white }, glow);
        }
    }
    if headphones {
        let center = mid + ox;
        for i in 0..41 {
            let a = PI + f64::from(i) / 40.0 * PI; // diadema por encima de la capucha
            cell(center + a.cos() * 11.5, 13.0 + oy + a.sin() * 14.0, white, 1.0);
        }
        for side in [-1.0, 1.0] {
            for dy in -2..3 {
                for dx in 0..3 {
                    let edge = dy == 2 || dy == -2 || dx == 0;
                    cell(center + side * f64::from(10 + dx), 13.0 + f64::from(dy) + oy, if edge { white } else { red }, 1.0);
                }
            }
        }
    }
    for i in 0..s.orbit {
        let a = t * 1.8 + f64::from(i) / f64::from(s.orbit) * TAU;
        cell(VIEW / 2.0 + a.cos() * 15.0, 17.0 + a.sin() * 6.0 + oy - 6.0, if i % 2 == 1 { hot } else { white }, 1.0);
    }
    if s.alert && (t * 8.0).sin() > -0.4 {
        for d in [0.0, 1.0, 2.0, 4.0] {
            cell(VIEW / 2.0, d, white, 1.0);
        }
    }
    if s.ring {
        let radius = (t * 0.9).rem_euclid(1.0) * 17.0;
        for i in 0..28 {
            let a = f64::from(i) / 28.0 * TAU;
            cell(VIEW / 2.0 + a.cos() * radius, VIEW / 2.0 + a.sin() * radius, hot, 1.0 - radius / 17.0);
        }
    }
}

pub fn paint(cr: &Context, size: f64, state: &str, t: f64, headphones: bool) {
    let Ok(surface) = ImageSurface::create(Format::ARgb32, VIEW as i32, VIEW as i32) else { return };
    if let Ok(sc) = Context::new(&surface) {
        sc.set_operator(Operator::Over);
        draw(&sc, state, t, headphones);
    }
    surface.flush();
    cr.scale(size / VIEW, size / VIEW);
    if cr.set_source_surface(&surface, 0.0, 0.0).is_ok() {
        cr.source().set_filter(Filter::Nearest);
        let _ = cr.paint();
    }
}
