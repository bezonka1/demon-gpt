//! Reconoce los retratos de la barra superior de Dota en una captura. Solo lee píxeles visibles.
use crate::dota::{cache_dir, fetch, fetch_image, parse_heroes};
use crate::services::{GameWindow, Res, err};
use image::RgbImage;
use serde_json::json;
use std::process::Command;
use std::sync::Mutex;

const GRID_W: usize = 12;
const GRID_H: usize = 7;
const FEATURES: usize = GRID_W * GRID_H * 3;
const MIN_SCORE: f32 = 0.78; // calibración provisional: sube o baja con capturas reales
const MIN_MARGIN: f32 = 0.05;
const WIDTHS_1080: [f64; 6] = [56.0, 59.0, 62.0, 65.0, 68.0, 71.0];
const Y_OFFSETS_1080: [f64; 3] = [0.0, 3.0, 6.0];
const STEP_1080: f64 = 3.0;

pub struct Templates {
    pub ids: Vec<i64>,
    pub features: Vec<[f32; FEATURES]>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    pub left: Vec<i64>,
    pub right: Vec<i64>,
}

#[derive(Clone, Debug)]
pub struct Hit {
    pub hero: i64,
    pub score: f32,
    pub margin: f32,
    pub x: usize,
    pub w: usize,
}

fn normalize(v: &mut [f32; FEATURES]) {
    let mean = v.iter().sum::<f32>() / FEATURES as f32;
    v.iter_mut().for_each(|x| *x -= mean);
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt() + 1e-6;
    v.iter_mut().for_each(|x| *x /= norm);
}

/// Media por área de cada celda de la rejilla, igual que el filtro BOX.
fn resample(img: &RgbImage) -> [f32; FEATURES] {
    let (w, h) = (f64::from(img.width()), f64::from(img.height()));
    let mut out = [0f32; FEATURES];
    for gy in 0..GRID_H {
        let (y0, y1) = (gy as f64 * h / GRID_H as f64, (gy + 1) as f64 * h / GRID_H as f64);
        for gx in 0..GRID_W {
            let (x0, x1) = (gx as f64 * w / GRID_W as f64, (gx + 1) as f64 * w / GRID_W as f64);
            let mut sum = [0f64; 3];
            let mut area = 0.0;
            for y in y0.floor() as u32..(y1.ceil() as u32).min(img.height()) {
                let wy = (y1.min(f64::from(y + 1)) - y0.max(f64::from(y))).max(0.0);
                for x in x0.floor() as u32..(x1.ceil() as u32).min(img.width()) {
                    let weight = wy * (x1.min(f64::from(x + 1)) - x0.max(f64::from(x))).max(0.0);
                    let p = img.get_pixel(x, y).0;
                    (0..3).for_each(|c| sum[c] += weight * f64::from(p[c]));
                    area += weight;
                }
            }
            for c in 0..3 {
                out[(gy * GRID_W + gx) * 3 + c] = (sum[c] / f64::max(area, 1e-9)) as f32;
            }
        }
    }
    out
}

pub fn load_templates() -> Res<Templates> {
    let heroes = parse_heroes(&fetch("heroStats", 86400)?);
    let list: Vec<(i64, Option<String>)> = heroes.values().map(|h| (h.id, h.img.clone())).collect();
    let chunk = list.len().div_ceil(6).max(1);
    let mut found: Vec<(i64, std::path::PathBuf)> = std::thread::scope(|s| {
        let jobs: Vec<_> = list
            .chunks(chunk)
            .map(|part| {
                s.spawn(move || {
                    part.iter()
                        .filter_map(|(id, img)| Some((*id, fetch_image("hero", &id.to_string(), img.as_deref()).ok()??)))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    });
    found.sort();
    let (mut ids, mut features) = (vec![], vec![]);
    for (id, file) in found {
        let Ok(img) = image::open(file) else { continue };
        let mut row = resample(&img.to_rgb8());
        normalize(&mut row);
        ids.push(id);
        features.push(row);
    }
    Ok(Templates { ids, features })
}

struct Integral {
    w: usize,
    h: usize,
    table: Vec<[f64; 3]>,
}

impl Integral {
    fn new(strip: &RgbImage) -> Self {
        let (w, h) = (strip.width() as usize, strip.height() as usize);
        let mut table = vec![[0.0; 3]; (w + 1) * (h + 1)];
        for y in 0..h {
            let mut row = [0.0; 3];
            for x in 0..w {
                let p = strip.get_pixel(x as u32, y as u32).0;
                (0..3).for_each(|c| row[c] += f64::from(p[c]));
                let above = table[y * (w + 1) + x + 1];
                table[(y + 1) * (w + 1) + x + 1] = [above[0] + row[0], above[1] + row[1], above[2] + row[2]];
            }
        }
        Self { w, h, table }
    }

    fn sum(&self, x0: usize, y0: usize, x1: usize, y1: usize, c: usize) -> f64 {
        let at = |x: usize, y: usize| self.table[y * (self.w + 1) + x][c];
        at(x1, y1) - at(x1, y0) - at(x0, y1) + at(x0, y0)
    }
}

fn grid(size: usize, cells: usize) -> Vec<usize> {
    (0..=cells).map(|i| (i as f64 * size as f64 / cells as f64).round_ties_even() as usize).collect()
}

fn std_dev(strip: &RgbImage) -> f64 {
    let raw = strip.as_raw();
    if raw.is_empty() {
        return 0.0;
    }
    let n = raw.len() as f64;
    let mean = raw.iter().map(|v| f64::from(*v)).sum::<f64>() / n;
    (raw.iter().map(|v| (f64::from(*v) - mean).powi(2)).sum::<f64>() / n).sqrt()
}

/// Devuelve los retratos fiables a cada lado del centro de la franja.
pub fn detect(strip: &RgbImage, t: &Templates, scale: f64) -> (Seen, Vec<Hit>) {
    if std_dev(strip) < 4.0 || t.ids.len() < 2 {
        return (Seen::default(), vec![]); // captura negra o vacía
    }
    let integral = Integral::new(strip);
    let w = integral.w;
    let step = ((STEP_1080 * scale).round_ties_even() as usize).max(1);
    let mut hits: Vec<Hit> = vec![];
    for base in WIDTHS_1080 {
        let width = (base * scale).round_ties_even() as usize;
        let height = (width as f64 * 9.0 / 16.0).round_ties_even() as usize;
        let (gx, gy) = (grid(width, GRID_W), grid(height, GRID_H));
        for offset in Y_OFFSETS_1080 {
            let top = (offset * scale).round_ties_even() as usize;
            if top + height > integral.h || w <= width {
                continue;
            }
            for x in (0..w - width).step_by(step) {
                let mut v = [0f32; FEATURES];
                for j in 0..GRID_H {
                    let (y0, y1) = (top + gy[j], top + gy[j + 1]);
                    for i in 0..GRID_W {
                        let (x0, x1) = (x + gx[i], x + gx[i + 1]);
                        let area = ((x1 - x0) * (y1 - y0)).max(1) as f64;
                        for c in 0..3 {
                            v[(j * GRID_W + i) * 3 + c] = (integral.sum(x0, y0, x1, y1, c) / area) as f32;
                        }
                    }
                }
                normalize(&mut v);
                let (mut first, mut second, mut best) = (f32::MIN, f32::MIN, 0);
                for (index, row) in t.features.iter().enumerate() {
                    let score: f32 = v.iter().zip(row).map(|(a, b)| a * b).sum();
                    if score > first {
                        (second, first, best) = (first, score, index);
                    } else if score > second {
                        second = score;
                    }
                }
                if first >= MIN_SCORE - 0.12 {
                    hits.push(Hit { hero: t.ids[best], score: first, margin: first - second, x, w: width });
                }
            }
        }
    }
    hits.sort_by(|a, b| {
        (b.score, b.margin).partial_cmp(&(a.score, a.margin)).unwrap_or(std::cmp::Ordering::Equal).then((b.x, b.w, b.hero).cmp(&(a.x, a.w, a.hero)))
    });
    let mut chosen: Vec<Hit> = vec![];
    for hit in hits {
        let overlaps = chosen.iter().any(|c| (hit.x.abs_diff(c.x) as f64) < 0.7 * hit.w.max(c.w) as f64);
        if chosen.iter().any(|c| c.hero == hit.hero) || overlaps {
            continue;
        }
        chosen.push(hit);
        if chosen.len() == 10 {
            break;
        }
    }
    let mut good: Vec<&Hit> = chosen.iter().filter(|c| c.score >= MIN_SCORE && c.margin >= MIN_MARGIN).collect();
    good.sort_by_key(|c| c.x);
    let center = w as f64 / 2.0;
    let side = |left: bool| -> Vec<i64> {
        good.iter().filter(|c| (c.x as f64 + c.w as f64 / 2.0 < center) == left).take(5).map(|c| c.hero).collect()
    };
    let seen = Seen { left: side(true), right: side(false) };
    (seen, chosen)
}

/// `Some(true)` si los rivales están a la derecha.
pub fn enemy_on_right(team: Option<&str>, me: Option<i64>, seen: &Seen) -> Option<bool> {
    match team {
        Some("radiant") => return Some(true),
        Some("dire") => return Some(false),
        _ => {}
    }
    let me = me?;
    if seen.left.contains(&me) {
        Some(true)
    } else if seen.right.contains(&me) {
        Some(false)
    } else {
        None
    }
}

fn capture(window: &GameWindow) -> Res<RgbImage> {
    let (x, y) = window.at;
    let (w, h) = (window.size.0 as f64, window.size.1 as f64);
    let round = |v: f64| v.round_ties_even() as i64;
    let region = format!("{},{y} {}x{}", x + round(w * 0.22), round(w * 0.56), round(h * 0.06));
    let out = Command::new("grim").args(["-g", &region, "-t", "ppm", "-"]).output().map_err(err)?;
    if !out.status.success() {
        return Err("grim falló".into());
    }
    Ok(image::load_from_memory_with_format(&out.stdout, image::ImageFormat::Pnm).map_err(err)?.to_rgb8())
}

#[derive(Default)]
struct ScanState {
    templates: Option<Templates>,
    previous: Seen,
    confirmed: Seen,
}

#[derive(Default)]
pub struct Scanner(Mutex<ScanState>);

fn confirm(found: &[i64], previous: &mut Vec<i64>, confirmed: &mut Vec<i64>) {
    for hero in found {
        // dos capturas seguidas para aceptar un héroe
        if previous.contains(hero) && !confirmed.contains(hero) {
            confirmed.push(*hero);
        }
    }
    *previous = found.to_vec();
}

impl Scanner {
    pub fn reset(&self) {
        if let Ok(mut s) = self.0.lock() {
            s.previous = Seen::default();
            s.confirmed = Seen::default();
        }
    }

    pub fn scan(&self, window: &GameWindow) -> Res<Seen> {
        // SAFETY: cambia solo la prioridad de este hilo; el juego va primero.
        unsafe { libc::setpriority(libc::PRIO_PROCESS, libc::syscall(libc::SYS_gettid) as libc::id_t, 10) };
        let mut s = self.0.lock().map_err(err)?;
        if s.templates.is_none() {
            s.templates = Some(load_templates()?);
        }
        let image = capture(window)?;
        let (found, best) = detect(&image, s.templates.as_ref().expect("cargadas"), window.size.1 as f64 / 1080.0);
        let state = &mut *s;
        confirm(&found.left, &mut state.previous.left, &mut state.confirmed.left);
        confirm(&found.right, &mut state.previous.right, &mut state.confirmed.right);
        let cut = |v: &[i64]| v.iter().take(5).copied().collect::<Vec<_>>();
        let result = Seen { left: cut(&state.confirmed.left), right: cut(&state.confirmed.right) };
        drop(s);
        // solo la franja superior, para poder calibrar
        let dir = cache_dir();
        image.save(dir.join("last-scan.png")).map_err(err)?;
        let best: Vec<_> = best.iter().map(|c| json!({"hero": c.hero, "score": c.score, "margin": c.margin, "x": c.x, "w": c.w})).collect();
        let info = json!({"size": [window.size.0, window.size.1], "best": best,
                          "confirmed": {"left": result.left, "right": result.right}});
        std::fs::write(dir.join("last-scan.json"), info.to_string()).map_err(err)?;
        Ok(result)
    }
}

/// Lee una franja guardada y la compara: `demon-island --detect franja.png`.
pub fn detect_file(path: &str) -> Res<String> {
    let strip = image::open(path).map_err(err)?.to_rgb8();
    let (seen, _) = detect(&strip, &load_templates()?, f64::from(strip.height()) / 65.0);
    Ok(json!({"left": seen.left, "right": seen.right}).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn portrait(seed: u32) -> RgbImage {
        RgbImage::from_fn(72, 40, |x, y| {
            let v = |k: u32| ((x * (seed + k) + y * (seed * 3 + k)) % 255) as u8;
            image::Rgb([v(1), v(5), v(9)])
        })
    }

    #[test]
    fn encuentra_retratos_a_cada_lado() {
        let templates: Vec<RgbImage> = (1..6).map(portrait).collect();
        let t = Templates {
            ids: (1..6).collect(),
            features: templates.iter().map(|p| { let mut f = resample(p); normalize(&mut f); f }).collect(),
        };
        let mut strip = RgbImage::from_pixel(600, 65, image::Rgb([20, 20, 20]));
        image::imageops::overlay(&mut strip, &image::imageops::resize(&templates[0], 68, 38, image::imageops::FilterType::Triangle), 30, 3);
        image::imageops::overlay(&mut strip, &image::imageops::resize(&templates[2], 68, 38, image::imageops::FilterType::Triangle), 450, 3);
        let (seen, _) = detect(&strip, &t, 1.0);
        assert_eq!(seen, Seen { left: vec![1], right: vec![3] });
    }

    #[test]
    fn captura_vacia_no_detecta_nada() {
        let t = Templates { ids: vec![1, 2], features: vec![[0.0; FEATURES]; 2] };
        assert_eq!(detect(&RgbImage::new(200, 60), &t, 1.0).0, Seen::default());
    }

    #[test]
    fn lado_del_rival() {
        let seen = Seen { left: vec![7], right: vec![9] };
        assert_eq!(enemy_on_right(Some("radiant"), None, &seen), Some(true));
        assert_eq!(enemy_on_right(Some("dire"), None, &seen), Some(false));
        assert_eq!(enemy_on_right(None, Some(9), &seen), Some(false));
        assert_eq!(enemy_on_right(None, Some(1), &seen), None);
    }

    #[test]
    fn exige_dos_capturas() {
        let (mut previous, mut confirmed) = (vec![], vec![]);
        confirm(&[4], &mut previous, &mut confirmed);
        assert!(confirmed.is_empty());
        confirm(&[4], &mut previous, &mut confirmed);
        assert_eq!(confirmed, [4]);
    }
}
