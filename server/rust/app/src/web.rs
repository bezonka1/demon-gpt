//! Lectura de páginas y búsqueda web para el contexto del chat.
use percent_encoding::percent_decode_str;
use regex::{Regex, RegexBuilder};
use serde_json::{Value, json};
use std::sync::OnceLock;
use std::time::Duration;

const AGENT: &str = "DemonGPT/1.0";

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| RegexBuilder::new(pattern).case_insensitive(true).dot_matches_new_line(true).build().expect("regex fija"))
}

fn client() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).user_agent(AGENT).build()
}

fn strip_tags(html: &str) -> String {
    static SCRIPT: OnceLock<Regex> = OnceLock::new();
    static STYLE: OnceLock<Regex> = OnceLock::new();
    static TAG: OnceLock<Regex> = OnceLock::new();
    static SPACE: OnceLock<Regex> = OnceLock::new();
    let text = re(&SCRIPT, r"<script[^>]*>.*?</script>").replace_all(html, "");
    let text = re(&STYLE, r"<style[^>]*>.*?</style>").replace_all(&text, "");
    let text = re(&TAG, r"<[^>]+>").replace_all(&text, " ");
    re(&SPACE, r"\s+").replace_all(&text, " ").trim().to_string()
}

pub fn fetch(url: &str, max_chars: usize) -> String {
    let body = client().get(url).call().map_err(|e| e.to_string()).and_then(|r| r.into_string().map_err(|e| e.to_string()));
    match body {
        Ok(html) => strip_tags(&html).chars().take(max_chars).collect(),
        Err(e) => format!("Error fetching {url}: {e}"),
    }
}

pub fn parse_results(html: &str, limit: usize) -> Vec<Value> {
    static LINK: OnceLock<Regex> = OnceLock::new();
    static SNIPPET: OnceLock<Regex> = OnceLock::new();
    let links = re(&LINK, r#"class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>"#);
    let snippets: Vec<String> = re(&SNIPPET, r#"class="result__snippet"[^>]*>(.*?)</a>"#)
        .captures_iter(html)
        .map(|c| strip_tags(&c[1]))
        .collect();
    links
        .captures_iter(html)
        .take(limit)
        .enumerate()
        .map(|(i, c)| {
            let href = c[1].replace("&amp;", "&");
            // los enlaces pasan por una redirección que lleva el destino en `uddg`
            let url = href
                .split_once("uddg=")
                .map(|(_, rest)| rest.split('&').next().unwrap_or(rest))
                .map_or(href.clone(), |u| percent_decode_str(u).decode_utf8_lossy().into_owned());
            json!({"title": strip_tags(&c[2]), "url": url, "snippet": snippets.get(i).cloned().unwrap_or_default()})
        })
        .collect()
}

pub fn search(query: &str) -> Vec<Value> {
    let response = client().post("https://html.duckduckgo.com/html/").send_form(&[("q", query)]);
    response.ok().and_then(|r| r.into_string().ok()).map_or_else(Vec::new, |html| parse_results(&html, 3))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lee_resultados_de_busqueda() {
        let html = r##"<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.dev%2Fx&amp;rut=1">Tí<b>tulo</b></a>
                      <a class="result__snippet" href="#">Un <b>resumen</b></a>"##;
        let r = parse_results(html, 3);
        assert_eq!(r[0]["url"], "https://a.dev/x");
        assert_eq!(r[0]["title"], "Tí tulo");
        assert_eq!(r[0]["snippet"], "Un resumen");
    }
}
