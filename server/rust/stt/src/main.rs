//! Voz a texto: `demon-stt modelo.bin audio.wav`. Va aparte para no mezclar su ggml con el del modelo de chat
//! y para devolver la memoria en cuanto termina.
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// Muestras de un WAV PCM de 16 bits, mono, como lo deja ffmpeg.
fn read_wav(bytes: &[u8]) -> Result<Vec<f32>, String> {
    if bytes.len() < 12 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("no es un WAV".into());
    }
    let mut at = 12;
    while at + 8 <= bytes.len() {
        let size = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().expect("4 bytes")) as usize;
        let start = at + 8;
        if &bytes[at..at + 4] == b"data" {
            let end = start.saturating_add(size).min(bytes.len());
            return Ok(bytes[start..end]
                .chunks_exact(2)
                .map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0)
                .collect());
        }
        at = start.saturating_add(size + (size & 1));
    }
    Err("WAV sin datos".into())
}

fn transcribe(model: &str, wav: &str) -> Result<String, String> {
    let samples = read_wav(&std::fs::read(wav).map_err(|e| e.to_string())?)?;
    let params = WhisperContextParameters { use_gpu: false, ..Default::default() }; // la gráfica es para el chat y los juegos
    let ctx = WhisperContext::new_with_params(model, params).map_err(|e| e.to_string())?;
    let mut state = ctx.create_state().map_err(|e| e.to_string())?;
    let mut full = FullParams::new(SamplingStrategy::BeamSearch { beam_size: 5, patience: -1.0 });
    // el modelo turbo es más grande: más hilos (la CPU tiene 20 y el chat está parado mientras transcribe)
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().min(16)) as i32;
    full.set_n_threads(threads);
    full.set_language(Some("es"));
    // vocabulario del usuario (jerga en inglés que dice con acento español): sesga a Whisper hacia esas palabras
    full.set_initial_prompt(
        "Hola Demon. Programación, terminal, Git, commit, deploy, Linux, API, modelo, audio, pull request, issue.",
    );
    full.set_print_special(false);
    full.set_print_progress(false);
    full.set_print_realtime(false);
    full.set_print_timestamps(false);
    state.full(full, &samples).map_err(|e| e.to_string())?;
    let parts: Vec<String> = state.as_iter().filter_map(|s| s.to_str_lossy().ok().map(|t| t.trim().to_string())).collect();
    Ok(parts.join(" ").trim().to_string())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let [_, model, wav] = args.as_slice() else {
        eprintln!("uso: demon-stt modelo.bin audio.wav");
        std::process::exit(2);
    };
    whisper_rs::install_logging_hooks();
    match transcribe(model, wav) {
        Ok(text) => println!("{text}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::read_wav;

    #[test]
    fn lee_muestras() {
        let mut w = b"RIFF\0\0\0\0WAVEfmt \x02\0\0\0xxdata\x04\0\0\0".to_vec();
        w.extend([0, 0, 0, 0x40]);
        assert_eq!(read_wav(&w).unwrap(), [0.0, 0.5]);
        assert!(read_wav(b"nada").is_err());
    }
}
