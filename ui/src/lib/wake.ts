// "Oye demon": escucha siempre (todo local: el audio va a Whisper en tu PC) y, cuando una frase corta
// empieza por la palabra de activación, avisa con lo que dijiste detrás. No escucha mientras `paused()`
// (ya estás hablando con él o él te está hablando) para no oírse a sí mismo.
export type WakeHandler = (rest: string) => void;

export function startWake(onWake: WakeHandler, paused: () => boolean): () => void {
  let stopped = false;
  let stream: MediaStream | undefined;
  let ctx: AudioContext | undefined;
  let timer = 0;
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return; // sin micrófono no hay palabra de activación
    }
    if (stopped) return stream.getTracks().forEach((t) => t.stop());
    ctx = new AudioContext();
    // sin un clic previo el navegador deja el audio en pausa: se reanuda con el primero
    if (ctx.state === "suspended") document.addEventListener("pointerdown", () => ctx?.resume(), { once: true });
    const an = ctx.createAnalyser();
    an.fftSize = 32;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    let floor = 0.05, rec: MediaRecorder | null = null, chunks: Blob[] = [], start = 0, last = 0, busy = false;
    const finish = (keep: boolean) => {
      const r = rec!;
      rec = null;
      r.onstop = () => {
        const dur = last - start;
        // demasiado corto (un golpe) o largo (una conversación de fondo): no es "oye demon…"
        if (!keep || dur < 350 || dur > 8000 || paused()) return;
        busy = true;
        const form = new FormData();
        form.append("audio", new Blob(chunks, { type: "audio/webm" }), "wake.webm");
        fetch("/api/voice/wake", { method: "POST", body: form })
          .then((r) => r.json())
          .then((d: { wake: boolean; rest: string }) => {
            if (d.wake && !stopped && !paused()) onWake(d.rest);
          })
          .catch(() => {})
          .finally(() => (busy = false));
      };
      r.stop();
    };
    const loop = () => {
      if (stopped) return;
      an.getByteFrequencyData(buf);
      const lvl = Math.min(1, (buf.reduce((a, b) => a + b, 0) / buf.length / 255) * 1.8);
      const now = performance.now();
      if (paused() || busy) {
        if (rec) finish(false);
      } else {
        const voice = lvl > Math.max(0.12, floor * 2 + 0.05);
        if (!voice && !rec) floor = floor * 0.98 + lvl * 0.02; // ruido de fondo, se adapta despacio
        if (voice) {
          last = now;
          if (!rec) {
            chunks = [];
            start = now;
            rec = new MediaRecorder(stream!, { mimeType: "audio/webm" });
            rec.ondataavailable = (e) => chunks.push(e.data);
            rec.start();
          }
        } else if (rec && now - last > 700) finish(true); // pausa: fin de la frase
        if (rec && now - start > 9000) finish(true);
      }
    };
    // setInterval y no requestAnimationFrame: tiene que oír aunque la ventana esté en otro escritorio
    timer = window.setInterval(loop, 40);
  })();
  return () => {
    stopped = true;
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close();
  };
}
