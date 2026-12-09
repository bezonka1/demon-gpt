// Motor de escaneo automático OSINT.
// Detecta el tipo de objetivo y genera consultas prefijadas para decenas de
// fuentes, de modo que un solo clic dispare la investigación completa sin
// tener que ir herramienta por herramienta por el directorio.

export type TargetKind =
  | "ip"
  | "domain"
  | "email"
  | "username"
  | "phone"
  | "discord"
  | "wallet_btc"
  | "wallet_eth"
  | "person";

export type DetectedTarget = {
  kind: TargetKind;
  value: string;
  label: string;
  hint: string;
  icon: "ip" | "domain" | "email" | "username" | "phone" | "discord" | "wallet" | "person";
};

export const KIND_META: Record<TargetKind, { label: string; short: string }> = {
  ip: { label: "Dirección IP", short: "IP" },
  domain: { label: "Dominio", short: "Dominio" },
  email: { label: "Correo electrónico", short: "Email" },
  username: { label: "Username / Alias", short: "Username" },
  phone: { label: "Teléfono", short: "Teléfono" },
  discord: { label: "Discord ID", short: "Discord" },
  wallet_btc: { label: "Wallet Bitcoin", short: "BTC" },
  wallet_eth: { label: "Wallet Ethereum / EVM", short: "ETH" },
  person: { label: "Nombre de persona", short: "Persona" },
};

const RE_IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const RE_IPV6 = /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}$/i;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RE_DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;
const RE_BTC = /^(?:bc1[a-z0-9]{11,71}|[13][A-HJ-NP-Za-km-z1-9]{25,34})$/;
const RE_ETH = /^0x[a-fA-F0-9]{40}$/;
const RE_DISCORD = /^\d{17,20}$/;
const RE_USERNAME = /^@?[a-zA-Z0-9_.-]{2,32}$/;
const RE_PHONE = /^\+?[\d\s().-]{6,20}$/;

/** Detecta el tipo de objetivo a partir de un único campo libre. */
export function detectTarget(raw: string): DetectedTarget | null {
  const value = raw.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  if (!value) return null;

  if (RE_DISCORD.test(value)) {
    return { kind: "discord", value, label: "Discord ID", hint: "Snowflake detectado", icon: "discord" };
  }
  if (RE_IPV4.test(value) || (value.includes(":") && RE_IPV6.test(value))) {
    return { kind: "ip", value, label: "Dirección IP", hint: "IPv4/IPv6 detectada", icon: "ip" };
  }
  if (RE_EMAIL.test(value)) {
    return { kind: "email", value, label: "Correo electrónico", hint: "Email detectado", icon: "email" };
  }
  if (RE_ETH.test(value)) {
    return { kind: "wallet_eth", value, label: "Wallet EVM", hint: "Dirección 0x detectada", icon: "wallet" };
  }
  if (RE_BTC.test(value)) {
    return { kind: "wallet_btc", value, label: "Wallet Bitcoin", hint: "Dirección BTC detectada", icon: "wallet" };
  }
  if (RE_DOMAIN.test(value)) {
    return { kind: "domain", value: value.toLowerCase(), label: "Dominio", hint: "Dominio detectado", icon: "domain" };
  }
  // URL con ruta (ej: https://ejemplo.com/login) -> quedarse con el host.
  const host = value.split("/")[0].split("?")[0];
  if (host !== value && RE_DOMAIN.test(host)) {
    return { kind: "domain", value: host.toLowerCase(), label: "Dominio", hint: "Host extraído de la URL", icon: "domain" };
  }
  if (RE_PHONE.test(value) && value.replace(/\D/g, "").length >= 7) {
    return { kind: "phone", value, label: "Teléfono", hint: "Número detectado", icon: "phone" };
  }
  if (value.includes(" ") && /[a-zA-ZÀ-ÿ]/.test(value)) {
    return { kind: "person", value, label: "Persona", hint: "Nombre completo detectado", icon: "person" };
  }
  if (RE_USERNAME.test(value)) {
    return { kind: "username", value: value.replace(/^@/, ""), label: "Username / Alias", hint: "Alias detectado", icon: "username" };
  }
  return null;
}

export type OsintFields = {
  ip_address: string;
  domain: string;
  username: string;
  email: string;
  phone: string;
  discord_id: string;
  full_name: string;
  wallet: string;
  password: string;
};

export const EMPTY_FIELDS: OsintFields = {
  ip_address: "",
  domain: "",
  username: "",
  email: "",
  phone: "",
  discord_id: "",
  full_name: "",
  wallet: "",
  password: "",
};

/**
 * Convierte el objetivo detectado en los campos del backend y añade
 * objetivos derivados (email -> dominio + alias), para que una sola
 * consulta investigue todo lo relacionado de golpe.
 */
export function targetToFields(target: DetectedTarget): OsintFields {
  const f = { ...EMPTY_FIELDS };
  switch (target.kind) {
    case "ip":
      f.ip_address = target.value;
      break;
    case "domain":
      f.domain = target.value;
      break;
    case "email": {
      f.email = target.value;
      const [local, dom] = target.value.split("@");
      f.domain = dom;
      if (RE_USERNAME.test(local)) f.username = local.replace(/^@/, "");
      break;
    }
    case "username":
      f.username = target.value;
      break;
    case "phone":
      f.phone = target.value;
      break;
    case "discord":
      f.discord_id = target.value;
      break;
    case "wallet_btc":
    case "wallet_eth":
      f.wallet = target.value;
      break;
    case "person":
      f.full_name = target.value;
      break;
  }
  return f;
}

export type ScanSource = {
  id: string;
  name: string;
  desc: string;
  category: string;
  kinds: TargetKind[] | "all";
  url: (value: string, target: DetectedTarget) => string;
};

const enc = encodeURIComponent;
const slug = (v: string) => enc(v.trim().replace(/\s+/g, "-"));

const ALL: TargetKind[] | "all" = "all";

/** Registro de fuentes consultables con el objetivo ya incrustado en la URL. */
export const SCAN_SOURCES: ScanSource[] = [
  // ---- Buscadores (sirven para cualquier objetivo) ----
  {
    id: "google",
    name: "Google (exacto)",
    desc: "Búsqueda literal entre comillas",
    category: "Buscadores y Dorks",
    kinds: ALL,
    url: (v) => `https://www.google.com/search?q=%22${enc(v)}%22`,
  },
  {
    id: "google-dork",
    name: "Google Dork (leaks)",
    desc: "Pasties, GitHub y documentos filtrados",
    category: "Buscadores y Dorks",
    kinds: ALL,
    url: (v) =>
      `https://www.google.com/search?q=%22${enc(v)}%22+(site%3Apastebin.com+OR+site%3Aghostbin.com+OR+site%3Adpaste.com+OR+filetype%3Apdf)`,
  },
  {
    id: "bing",
    name: "Bing",
    desc: "Buscador alternativo",
    category: "Buscadores y Dorks",
    kinds: ALL,
    url: (v) => `https://www.bing.com/search?q=%22${enc(v)}%22`,
  },
  {
    id: "ddg",
    name: "DuckDuckGo",
    desc: "Búsqueda sin personalización",
    category: "Buscadores y Dorks",
    kinds: ALL,
    url: (v) => `https://duckduckgo.com/?q=%22${enc(v)}%22`,
  },
  {
    id: "yandex",
    name: "Yandex",
    desc: "Índice alternativo",
    category: "Buscadores y Dorks",
    kinds: ALL,
    url: (v) => `https://yandex.com/search/?text=%22${enc(v)}%22`,
  },
  {
    id: "intelx",
    name: "Intelligence X",
    desc: "Buscador de leaks y darknet",
    category: "Leaks",
    kinds: ALL,
    url: (v) => `https://intelx.io/?s=${enc(v)}`,
  },
  {
    id: "dehashed",
    name: "DeHashed",
    desc: "Credenciales filtradas",
    category: "Leaks",
    kinds: ALL,
    url: (v) => `https://dehashed.com/search?query=${enc(v)}`,
  },

  // ---- IP ----
  {
    id: "shodan-ip",
    name: "Shodan",
    desc: "Puertos, banners y servicios",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://www.shodan.io/host/${enc(v)}`,
  },
  {
    id: "censys-ip",
    name: "Censys",
    desc: "Superficie expuesta",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://search.censys.io/hosts/${enc(v)}`,
  },
  {
    id: "vt-ip",
    name: "VirusTotal",
    desc: "Reputación y relaciones",
    category: "Amenazas, Malware y CVE",
    kinds: ["ip"],
    url: (v) => `https://www.virustotal.com/gui/ip-address/${enc(v)}`,
  },
  {
    id: "abuseipdb",
    name: "AbuseIPDB",
    desc: "Reportes de abuso",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://www.abuseipdb.com/check/${enc(v)}`,
  },
  {
    id: "greynoise",
    name: "GreyNoise",
    desc: "Ruido y escaneos de Internet",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://viz.greynoise.io/ip/${enc(v)}`,
  },
  {
    id: "bgp",
    name: "BGP.he.net",
    desc: "ASN y prefijos anunciados",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://bgp.he.net/ip/${enc(v)}`,
  },
  {
    id: "ipinfo",
    name: "IPinfo",
    desc: "Geolocalización y ASN",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://ipinfo.io/${enc(v)}`,
  },
  {
    id: "netlas-ip",
    name: "Netlas",
    desc: "Escaneo de Internet",
    category: "IP, Redes y BGP",
    kinds: ["ip"],
    url: (v) => `https://app.netlas.io/host/${enc(v)}/`,
  },
  {
    id: "urlscan-ip",
    name: "urlscan.io",
    desc: "Escaneos web asociados",
    category: "Dominios y Web",
    kinds: ["ip"],
    url: (v) => `https://urlscan.io/search/#${enc(v)}`,
  },

  // ---- Dominio ----
  {
    id: "crtsh",
    name: "crt.sh",
    desc: "Certificados y subdominios",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://crt.sh/?q=%25.${enc(v)}`,
  },
  {
    id: "vt-domain",
    name: "VirusTotal",
    desc: "Reputación del dominio",
    category: "Amenazas, Malware y CVE",
    kinds: ["domain"],
    url: (v) => `https://www.virustotal.com/gui/domain/${enc(v)}`,
  },
  {
    id: "urlscan-domain",
    name: "urlscan.io",
    desc: "Capturas y peticiones",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://urlscan.io/search/#${enc(v)}`,
  },
  {
    id: "securitytrails",
    name: "SecurityTrails",
    desc: "Histórico DNS y subdominios",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://securitytrails.com/domain/${enc(v)}/dns`,
  },
  {
    id: "shodan-domain",
    name: "Shodan",
    desc: "Servicios con ese hostname",
    category: "IP, Redes y BGP",
    kinds: ["domain"],
    url: (v) => `https://www.shodan.io/search?query=hostname%3A${enc(v)}`,
  },
  {
    id: "censys-domain",
    name: "Censys",
    desc: "Certificados y hosts",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://search.censys.io/search?resource=hosts&q=${enc(v)}`,
  },
  {
    id: "netlas-domain",
    name: "Netlas",
    desc: "Escaneo de superficie",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://app.netlas.io/responses/?q=host%3A%22${enc(v)}%22`,
  },
  {
    id: "fofa",
    name: "FOFA",
    desc: "Activos expuestos",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://fofa.info/result?qbase64=${btoa(`domain="${v}"`)}`,
  },
  {
    id: "zoomeye",
    name: "ZoomEye",
    desc: "Buscador de dispositivos",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://www.zoomeye.org/searchResult?q=site%3A${enc(v)}`,
  },
  {
    id: "wayback",
    name: "Wayback Machine",
    desc: "Histórico de versiones",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://web.archive.org/web/*/${enc(v)}`,
  },
  {
    id: "hunter",
    name: "Hunter.io",
    desc: "Emails corporativos del dominio",
    category: "Emails y Brechas",
    kinds: ["domain"],
    url: (v) => `https://hunter.io/search/${enc(v)}`,
  },
  {
    id: "dnsdumpster",
    name: "DNSDumpster",
    desc: "Mapa DNS del dominio",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: () => `https://dnsdumpster.com/`,
  },
  {
    id: "openosint-web",
    name: "OpenOSINT Exposure",
    desc: "Exposición de dominio",
    category: "Dominios y Web",
    kinds: ["domain"],
    url: (v) => `https://app.openosint.tech/check?domain=${enc(v)}`,
  },

  // ---- Email ----
  {
    id: "hibp",
    name: "HaveIBeenPwned",
    desc: "Brechas conocidas del email",
    category: "Emails y Brechas",
    kinds: ["email"],
    url: (v) => `https://haveibeenpwned.com/account/${enc(v)}`,
  },
  {
    id: "epieos",
    name: "Epieos",
    desc: "Cuentas vinculadas al email",
    category: "Emails y Brechas",
    kinds: ["email"],
    url: (v) => `https://epieos.com/?q=${enc(v)}`,
  },
  {
    id: "xposedornot",
    name: "XposedOrNot",
    desc: "Brechas públicas",
    category: "Emails y Brechas",
    kinds: ["email"],
    url: (v) => `https://xposedornot.com/?email=${enc(v)}`,
  },
  {
    id: "hunter-email",
    name: "Hunter.io",
    desc: "Verificación del email",
    category: "Emails y Brechas",
    kinds: ["email"],
    url: (v) => `https://hunter.io/verify/${enc(v)}`,
  },
  {
    id: "gravatar",
    name: "Gravatar",
    desc: "Perfil asociado al email",
    category: "Emails y Brechas",
    kinds: ["email"],
    url: (v) => `https://gravatar.com/site/check/${enc(v)}`,
  },
  {
    id: "github-email",
    name: "GitHub (commits)",
    desc: "Email en commits públicos",
    category: "Redes Sociales y Usernames",
    kinds: ["email"],
    url: (v) => `https://github.com/search?q=${enc(v)}&type=commits`,
  },

  // ---- Username ----
  {
    id: "whatsmyname",
    name: "WhatsMyName",
    desc: "Usernames en +600 sitios",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://whatsmyname.app/?q=${enc(v)}`,
  },
  {
    id: "instantusername",
    name: "InstantUsername",
    desc: "Disponibilidad del alias",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://instantusername.com/?q=${enc(v)}`,
  },
  {
    id: "namechk",
    name: "Namechk",
    desc: "Alias en redes y dominios",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://namechk.com/?q=${enc(v)}`,
  },
  {
    id: "github-user",
    name: "GitHub",
    desc: "Perfil y repositorios",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://github.com/${enc(v)}`,
  },
  {
    id: "reddit-user",
    name: "Reddit",
    desc: "Perfil público",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://www.reddit.com/user/${enc(v)}`,
  },
  {
    id: "telegram-user",
    name: "Telegram",
    desc: "Perfil público",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://t.me/${enc(v)}`,
  },
  {
    id: "tiktok-user",
    name: "TikTok",
    desc: "Perfil público",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://www.tiktok.com/@${enc(v)}`,
  },
  {
    id: "keybase",
    name: "Keybase",
    desc: "Pruebas de identidad cruzadas",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://keybase.io/${enc(v)}`,
  },
  {
    id: "hn-user",
    name: "Hacker News",
    desc: "Actividad pública",
    category: "Redes Sociales y Usernames",
    kinds: ["username"],
    url: (v) => `https://news.ycombinator.com/user?id=${enc(v)}`,
  },
  {
    id: "pastebin-user",
    name: "Pastebin",
    desc: "Pasties del usuario",
    category: "Leaks",
    kinds: ["username"],
    url: (v) => `https://pastebin.com/u/${enc(v)}`,
  },

  // ---- Teléfono ----
  {
    id: "truecaller",
    name: "Truecaller",
    desc: "Identificación del número",
    category: "Teléfonos",
    kinds: ["phone"],
    url: (v) => `https://www.truecaller.com/search/global/${enc(v.replace(/\D/g, ""))}`,
  },
  {
    id: "syncme",
    name: "Sync.me",
    desc: "Nombre asociado al número",
    category: "Teléfonos",
    kinds: ["phone"],
    url: (v) => `https://sync.me/search/?number=${enc(v)}`,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    desc: "Comprobar si tiene WhatsApp",
    category: "Teléfonos",
    kinds: ["phone"],
    url: (v) => `https://wa.me/${enc(v.replace(/\D/g, ""))}`,
  },
  {
    id: "telegram-phone",
    name: "Telegram",
    desc: "Perfil por número",
    category: "Teléfonos",
    kinds: ["phone"],
    url: (v) => `https://t.me/+${enc(v.replace(/\D/g, ""))}`,
  },
  {
    id: "numlookup",
    name: "NumLookup",
    desc: "Operador y país",
    category: "Teléfonos",
    kinds: ["phone"],
    url: (v) => `https://www.numlookup.com/?number=${enc(v)}`,
  },

  // ---- Discord ----
  {
    id: "discord-id",
    name: "Discord.id",
    desc: "Fecha de creación y datos",
    category: "Redes Sociales y Usernames",
    kinds: ["discord"],
    url: (v) => `https://discord.id/?prefill=${enc(v)}`,
  },
  {
    id: "discordlookup",
    name: "DiscordLookup",
    desc: "Perfil público",
    category: "Redes Sociales y Usernames",
    kinds: ["discord"],
    url: (v) => `https://discordlookup.com/user/${enc(v)}`,
  },

  // ---- Wallets ----
  {
    id: "mempool",
    name: "Mempool.space",
    desc: "Balance y transacciones BTC",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_btc"],
    url: (v) => `https://mempool.space/address/${enc(v)}`,
  },
  {
    id: "blockchain-btc",
    name: "Blockchain.com",
    desc: "Explorador Bitcoin",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_btc"],
    url: (v) => `https://www.blockchain.com/explorer/addresses/btc/${enc(v)}`,
  },
  {
    id: "oxt",
    name: "OXT.me",
    desc: "Análisis de grafos",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_btc"],
    url: (v) => `https://oxt.me/address/${enc(v)}`,
  },
  {
    id: "walletexplorer",
    name: "WalletExplorer",
    desc: "Cluster de wallets",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_btc"],
    url: (v) => `https://www.walletexplorer.com/address/${enc(v)}`,
  },
  {
    id: "etherscan",
    name: "Etherscan",
    desc: "Transacciones y tokens",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_eth"],
    url: (v) => `https://etherscan.io/address/${enc(v)}`,
  },
  {
    id: "blockscout",
    name: "Blockscout",
    desc: "Explorador EVM",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_eth"],
    url: (v) => `https://eth.blockscout.com/address/${enc(v)}`,
  },
  {
    id: "debank",
    name: "DeBank",
    desc: "Portfolio DeFi",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_eth"],
    url: (v) => `https://debank.com/profile/${enc(v)}`,
  },
  {
    id: "arkham",
    name: "Arkham Intelligence",
    desc: "Atribución de la wallet",
    category: "Criptomonedas y Blockchain",
    kinds: ["wallet_eth", "wallet_btc"],
    url: (v) => `https://platform.arkhamintelligence.com/explorer/address/${enc(v)}`,
  },

  // ---- Personas ----
  {
    id: "truepeoplesearch",
    name: "TruePeopleSearch",
    desc: "Registros públicos (USA)",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => `https://www.truepeoplesearch.com/results?name=${enc(v)}`,
  },
  {
    id: "fastpeoplesearch",
    name: "FastPeopleSearch",
    desc: "Direcciones y teléfonos",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => `https://www.fastpeoplesearch.com/name/${slug(v)}`,
  },
  {
    id: "familytreenow",
    name: "FamilyTreeNow",
    desc: "Parentesco y residencias",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => {
      const parts = v.trim().split(/\s+/);
      return `https://www.familytreenow.com/search/genealogy/results?first=${enc(parts[0] || "")}&last=${enc(parts.length > 1 ? parts[parts.length - 1] : "")}`;
    },
  },
  {
    id: "courtlistener",
    name: "CourtListener",
    desc: "Casos judiciales (USA)",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => `https://www.courtlistener.com/?q=%22${enc(v)}%22`,
  },
  {
    id: "opencorporates",
    name: "OpenCorporates",
    desc: "Empresas y cargos",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => `https://opencorporates.com/officers?q=${enc(v)}`,
  },
  {
    id: "sec-edgar",
    name: "SEC EDGAR",
    desc: "Registros financieros (USA)",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => `https://www.sec.gov/cgi-bin/browse-edgar?company=${enc(v)}&action=getcompany`,
  },
  {
    id: "fec",
    name: "FEC",
    desc: "Donaciones de campaña",
    category: "Personas y USA OSINT",
    kinds: ["person"],
    url: (v) => `https://www.fec.gov/data/receipts/individual-contributions/?contributor_name=${enc(v)}`,
  },
  {
    id: "linkedin-dork",
    name: "LinkedIn (Dork)",
    desc: "Perfil profesional",
    category: "Redes Sociales y Usernames",
    kinds: ["person"],
    url: (v) => `https://www.google.com/search?q=site%3Alinkedin.com%2Fin+%22${enc(v)}%22`,
  },
];

/** Devuelve las fuentes aplicables al objetivo, agrupadas por categoría. */
export function buildScanPlan(target: DetectedTarget): ScanSource[] {
  return SCAN_SOURCES.filter((s) => s.kinds === "all" || s.kinds.includes(target.kind));
}

export function groupByCategory(sources: ScanSource[]): { category: string; sources: ScanSource[] }[] {
  const map = new Map<string, ScanSource[]>();
  for (const s of sources) {
    const arr = map.get(s.category) || [];
    arr.push(s);
    map.set(s.category, arr);
  }
  return [...map.entries()].map(([category, list]) => ({ category, sources: list }));
}

/** Categorías del directorio que encajan con el tipo de objetivo. */
export const CATALOG_CATEGORIES_BY_KIND: Record<TargetKind, string[]> = {
  ip: ["IP, Redes y BGP", "Dominios y Web", "Amenazas, Malware y CVE", "Geolocalización y Mapas"],
  domain: ["Dominios y Web", "IP, Redes y BGP", "Amenazas, Malware y CVE", "Emails y Brechas / Leaks"],
  email: ["Emails y Brechas / Leaks", "Redes Sociales y Usernames", "Personas y USA OSINT"],
  username: ["Redes Sociales y Usernames", "Emails y Brechas / Leaks", "Otros Recursos OSINT"],
  phone: ["Teléfonos", "Redes Sociales y Usernames", "Geolocalización y Mapas"],
  discord: ["Redes Sociales y Usernames", "Otros Recursos OSINT"],
  wallet_btc: ["Criptomonedas y Blockchain", "Amenazas, Malware y CVE"],
  wallet_eth: ["Criptomonedas y Blockchain", "Amenazas, Malware y CVE"],
  person: ["Personas y USA OSINT", "Redes Sociales y Usernames", "Buscadores y Google Dorks"],
};
