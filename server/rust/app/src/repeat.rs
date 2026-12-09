//! Detector de bucles: el modelo a veces se queda repitiendo el mismo trozo sin parar.
//! Mira el final del texto: si un bloque se repite seguido varias veces, devuelve ese bloque.

/// Bloque repetido al final de `s`, o None. Cuanto más corto el bloque, más repeticiones hacen falta
/// (así una lista o una tabla normal no saltan).
pub fn looping(s: &str) -> Option<String> {
    let tail: Vec<char> = {
        let mut v: Vec<char> = s.chars().rev().take(2400).collect();
        v.reverse();
        v
    };
    let n = tail.len();
    for p in 12..=600 {
        let reps = if p < 40 {
            6
        } else if p < 120 {
            4
        } else {
            3
        };
        if p * reps > n {
            break;
        }
        let block = &tail[n - p..];
        if (1..reps).all(|k| &tail[n - (k + 1) * p..n - k * p] == block) {
            // un bloque de solo símbolos/espacios (---, ====) no es un bucle del modelo
            if block.iter().filter(|c| c.is_alphanumeric()).count() >= p / 3 {
                return Some(block.iter().collect());
            }
        }
    }
    None
}

/// Quita las copias repetidas del final y deja una sola.
pub fn cut(s: &str, rep: &str) -> String {
    let mut out = s.to_string();
    while out.len() >= 2 * rep.len() && out.ends_with(rep) && out[..out.len() - rep.len()].ends_with(rep) {
        out.truncate(out.len() - rep.len());
    }
    // el bloque puede empezar a media frase: termina en el último final de línea o de frase de la última copia
    let start = out.len().saturating_sub(rep.len());
    if let Some(i) = out[start..].rfind(&['\n', '.', '!', '?'][..]) {
        out.truncate(start + i + 1);
    }
    out
}

/// ¿Pidió el usuario repetir algo a propósito? Entonces no se corta el texto.
pub fn asked_to_repeat(message: &str) -> bool {
    let m = message.to_lowercase();
    ["repit", "repet", "veces", "times", "repeat", "en bucle", "una y otra vez"].iter().any(|w| m.contains(w))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detecta_bucle_y_lo_recorta() {
        let s = format!("Empiezo bien. {}", "Voy a revisar el puerto 8080 ahora. ".repeat(7));
        let rep = looping(&s).expect("es un bucle");
        let limpio = cut(&s, &rep);
        assert_eq!(limpio.matches("8080").count(), 1, "deja una sola copia: {limpio}");
        assert!(limpio.starts_with("Empiezo bien."));
    }

    #[test]
    fn corte_a_media_frase_termina_en_frase_completa() {
        // el modelo se cortó a mitad de línea: el bloque detectado empieza a media frase
        let s = format!("Intro.\n{}el demonio rojo vig", "el demonio rojo vigila la red.\n".repeat(8));
        let rep = looping(&s).expect("es un bucle");
        let limpio = cut(&s, &rep);
        assert!(limpio.ends_with('\n') || limpio.ends_with('.'), "termina limpio: {limpio:?}");
        assert!(!limpio.ends_with("vig"));
        assert!(limpio.matches("vigila la red.").count() <= 2, "{limpio:?}");
    }

    #[test]
    fn texto_normal_no_salta() {
        let normal = "Hora: miércoles 02/12/2026, 17:30. RAM: 31 GiB total, ~12 GiB libres. Te quedan ~12 GiB disponibles. \
                      | a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n------------------------------------------------------------\n";
        assert!(looping(normal).is_none());
        let lista = (1..30).map(|i| format!("- paso {i}: comprobar el endpoint /api/v{i}\n")).collect::<String>();
        assert!(looping(&lista).is_none(), "una lista con números distintos no es un bucle");
        assert!(looping(&"-=".repeat(200)).is_none(), "símbolos repetidos no cuentan");
    }

    #[test]
    fn tildes_y_emojis_no_rompen() {
        let s = "¿Qué pasó? ¡Ñandú! 🔥 ".repeat(8);
        assert!(looping(&s).is_some());
        assert!(asked_to_repeat("Repite 'hola' 20 veces") && !asked_to_repeat("dime la hora"));
    }
}
