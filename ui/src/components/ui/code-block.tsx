// Adaptado del "Code Block" (@kvnkld): cabecera con lenguaje, números de línea y copiar. Estilos .cb* en index.css.
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export function CodeBlock({ lang, code }: { lang?: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n");
  const copy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="cb">
      <div className="cbHead">
        <span className="cbFile">
          <svg className="cbIcon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <path d="m8 6-6 6 6 6M16 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="cbLang">{lang || "código"}</span>
        </span>
        {/* Adaptado: "Copy Button" (@motiondotdev): el icono y el texto cambian con desenfoque y el check se dibuja */}
        <motion.button type="button" className="cbCopy" onClick={copy} aria-label={copied ? "Copiado" : "Copiar código"} whileTap={{ scale: 0.92 }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={copied ? "ok" : "copy"} className={`flex items-center gap-[5px] ${copied ? "text-green-400" : ""}`} initial={{ opacity: 0, filter: "blur(4px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, filter: "blur(4px)" }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
              {copied ? (
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <motion.path d="M4 12l5 5L20 6" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ type: "spring", stiffness: 300, damping: 25, delay: 0.1 }} />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="9" y="9" width="11" height="11" rx="2.5" />
                  <path d="M5 15a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2" />
                </svg>
              )}
              <span>{copied ? "Copiado" : "Copiar"}</span>
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </div>
      <div className="cbBody">
        {lines.map((line, i) => (
          <div className="cbRow" key={i}>
            <span className="cbLn">{i + 1}</span>
            <code className="cbCode">{line || " "}</code>
          </div>
        ))}
      </div>
    </div>
  );
}

export default CodeBlock;
