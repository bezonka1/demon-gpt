import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  Coins,
  Copy,
  ExternalLink,
  Globe,
  Hash,
  KeyRound,
  Layers,
  Loader2,
  Mail,
  Network,
  Phone,
  Radar,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { admin } from "@/lib/api";
import { GlowCard } from "@/components/ui/spotlight-card";
import { toast } from "@/components/Toast";
import {
  buildScanPlan,
  CATALOG_CATEGORIES_BY_KIND,
  detectTarget,
  groupByCategory,
  KIND_META,
  targetToFields,
  type DetectedTarget,
  type OsintFields,
} from "@/lib/osintScan";

type LinkItem = { label: string; url: string };

type LeakRecord = {
  email?: string | null;
  username?: string | null;
  password?: string | null;
  name?: string | null;
  phone?: string | null;
  ip?: string | null;
  origin?: string | null;
  date?: string | null;
  fields?: string[];
};

type IpResult = {
  query: string;
  version?: string;
  is_private?: boolean;
  geo?: {
    country?: string;
    countryCode?: string;
    regionName?: string;
    city?: string;
    zip?: string;
    lat?: number;
    lon?: number;
    timezone?: string;
    isp?: string;
    org?: string;
    as?: string;
    reverse?: string;
    mobile?: boolean;
    proxy?: boolean;
    hosting?: boolean;
  } | null;
  internetdb?: {
    ports: number[];
    hostnames: string[];
    cpes: string[];
    vulns: string[];
    tags: string[];
  } | null;
  rdap?: { name?: string; handle?: string; country?: string; type?: string; cidr?: string } | null;
  ptr?: string[];
  links?: LinkItem[];
  error?: string;
};

type LeakCheckData = {
  found: number;
  fields: string[];
  sources: { name: string; date?: string }[];
  first_breach?: string | null;
  last_breach?: string | null;
  stealer_logs?: boolean;
  records?: LeakRecord[] | null;
  api_records_available?: boolean;
};

type DomainResult = {
  query: string;
  logo?: string;
  dns?: { a: string[]; aaaa: string[]; mx: string[]; ns: string[]; txt: string[] };
  rdap?: { registrar?: string; status?: string[]; registered?: string; expires?: string; changed?: string } | null;
  subdomains?: string[];
  wayback?: { url: string; timestamp: string } | null;
  exposure?: { https: boolean; status?: number; server?: string; hsts?: boolean; csp?: boolean; xfo?: boolean } | null;
  leakcheck?: LeakCheckData | null;
  links?: LinkItem[];
  error?: string;
};

type UsernameResult = {
  query: string;
  profiles: { platform: string; url: string; avatar?: string | null; name?: string | null; bio?: string | null; meta: string[] }[];
  checks: { platform: string; found: boolean; url: string }[];
  leakcheck?: LeakCheckData | null;
  stealers_count?: number;
  dorks: LinkItem[];
  error?: string;
};

type XposedBreach = {
  name?: string;
  domain?: string;
  industry?: string;
  logo?: string;
  date?: string;
  records?: number;
  data?: string[];
  password_risk?: string;
  verified?: string;
  description?: string;
};

type XposedAnalytics = {
  risk?: { risk_label?: string; risk_score?: number } | null;
  breach_count?: number;
  breaches?: XposedBreach[];
  data_groups?: { group?: string; items: { name: string; count?: number }[] }[];
  summary?: Record<string, unknown>;
  pastes?: number;
};

type EmailResult = {
  query: string;
  domain?: string;
  avatar_url?: string | null;
  avatar_source?: string | null;
  gravatar?: { display_name?: string; username?: string; about?: string; location?: string; avatar?: string } | null;
  github_users?: { login: string; url: string; avatar?: string }[];
  breach_info?: {
    stealers_count: number;
    stealers: { date?: string; os?: string; computer?: string; ip?: string; malware?: string }[];
  } | null;
  leakcheck?: LeakCheckData | null;
  xposedornot?: string[];
  xposed_analytics?: XposedAnalytics | null;
  dns?: { provider: string; mx: string[]; spf: string[]; dmarc: string[] };
  dorks?: LinkItem[];
  error?: string;
};

type PhoneResult = {
  query: string;
  e164?: string;
  country?: string;
  line_type?: string;
  national?: string;
  leakcheck?: LeakCheckData | null;
  links?: LinkItem[];
  error?: string;
};

type DiscordResult = {
  query: string;
  avatar_url?: string | null;
  profile_source?: string | null;
  snowflake?: { created_utc: string; worker_id: number; process_id: number; increment: number };
  profile?: {
    username?: string;
    global_name?: string;
    tag?: string | null;
    avatar_url?: string | null;
    banner_url?: string | null;
    accent_color?: number | null;
    badges?: string[];
    created?: string;
  } | null;
  possible_emails?: { email: string; origin?: string | null; date?: string | null; username?: string | null; matched?: string }[];
  leakcheck?: LeakCheckData | null;
  email_hunt?: { available: boolean; queries: string[]; note: string };
  links?: LinkItem[];
  error?: string;
};

type PersonResult = { query: string; links?: LinkItem[]; error?: string };

type WalletResult = {
  query: string;
  chain?: string;
  btc_stats?: { balance_btc: number; tx_count: number; total_received_btc: number } | null;
  links?: LinkItem[];
  error?: string;
};

type PasswordResult = {
  sha1_prefix?: string;
  pwned_count?: number;
  error?: string;
};

type OsintResponse = {
  timestamp: string;
  ip?: IpResult;
  domain?: DomainResult;
  username?: UsernameResult;
  email?: EmailResult;
  phone?: PhoneResult;
  discord?: DiscordResult;
  person?: PersonResult;
  wallet?: WalletResult;
  password?: PasswordResult;
};

type CatalogItem = { n: string; u: string; d: string; c: string; s: string };

const SOURCE_LABELS: Record<string, string> = {
  osint_stuff: "osint_stuff",
  usa_osint: "usa-osint",
  awesome_osint: "awesome-osint",
  awesome_list: "Awesome-OSINT-List",
  OpenOSINT: "OpenOSINT",
};

const LEAK_FIELD_LABELS: Record<string, string> = {
  origin: "Sitio / origen",
  id: "ID de usuario",
  password: "Contraseña",
  username: "Usuario",
  email: "Email",
  name: "Nombre",
  first_name: "Nombre",
  last_name: "Apellidos",
  middle_name: "Segundo nombre",
  phone: "Teléfono",
  ip: "IP",
  ip1: "IP",
  ip2: "IP secundaria",
  dob: "Fecha de nacimiento",
  address: "Dirección",
  city: "Ciudad",
  zip: "Código postal",
  country: "País",
  region: "Región",
  district: "Distrito",
  province: "Provincia",
  ssn: "SSN / documento",
  gender: "Género",
  company_name: "Empresa",
  profile_name: "Nombre de perfil",
  qqmail: "QQ Mail",
  tokens: "Tokens de sesión",
  cookies: "Cookies",
};

function leakLabel(f: string) {
  return LEAK_FIELD_LABELS[f] || f.replace(/_/g, " ");
}

function LeakCheckCard({ data, title = "LeakCheck (Brechas / Leaks)" }: { data?: LeakCheckData | null; title?: string }) {
  const [showPasswords, setShowPasswords] = useState(false);
  if (!data || data.found === 0) return null;
  const records = data.records || [];
  const hasRecords = records.length > 0;

  return (
    <div className="rounded-xl border border-red-900/60 bg-red-950/20 p-3 text-xs">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-red-300">
          <ShieldAlert className="h-3.5 w-3.5" /> {title}
        </span>
        <span className="rounded-full bg-red-950/80 px-2 py-0.5 text-[10px] font-semibold text-red-200">
          {data.found.toLocaleString()} registros
        </span>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]">
        {data.first_breach && (
          <span className="rounded bg-black/40 px-2 py-0.5 text-neutral-300">Primera filtración: {data.first_breach}</span>
        )}
        {data.last_breach && (
          <span className="rounded bg-black/40 px-2 py-0.5 text-neutral-300">Última filtración: {data.last_breach}</span>
        )}
        {data.stealer_logs && (
          <span className="rounded bg-red-900/60 px-2 py-0.5 font-semibold text-red-200">Incluye Stealer Logs</span>
        )}
      </div>

      {data.fields.length > 0 && (
        <div className="mb-2">
          <div className="mb-1 text-[10px] uppercase tracking-wide text-neutral-500">Qué se ha filtrado</div>
          <div className="flex flex-wrap gap-1">
            {data.fields.map((f) => (
              <span
                key={f}
                title={f}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                  ["password", "tokens", "cookies", "ssn"].includes(f)
                    ? "bg-red-900/70 text-red-100"
                    : "bg-red-950/70 text-red-200"
                }`}
              >
                {leakLabel(f)}
              </span>
            ))}
          </div>
        </div>
      )}

      {hasRecords && (
        <div className="mb-2 overflow-hidden rounded-lg border border-red-900/40">
          <div className="flex items-center justify-between bg-black/40 px-2 py-1 text-[10px] text-neutral-400">
            <span>Registros concretos ({records.length})</span>
            <button type="button" onClick={() => setShowPasswords((v) => !v)} className="text-red-300 hover:text-red-200">
              {showPasswords ? "Ocultar contraseñas" : "Mostrar contraseñas"}
            </button>
          </div>
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-left text-[10.5px]">
              <thead className="text-neutral-500">
                <tr>
                  <th className="px-2 py-1 font-medium">Email / usuario</th>
                  <th className="px-2 py-1 font-medium">Contraseña</th>
                  <th className="px-2 py-1 font-medium">Origen</th>
                  <th className="px-2 py-1 font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody className="font-mono text-neutral-300">
                {records.slice(0, 60).map((r, i) => (
                  <tr key={i} className="border-t border-red-900/20">
                    <td className="max-w-[220px] truncate px-2 py-1">{r.email || r.username || r.name || "—"}</td>
                    <td className="max-w-[160px] truncate px-2 py-1 text-red-200">
                      {r.password ? (showPasswords ? r.password : "••••••••") : "—"}
                    </td>
                    <td className="max-w-[140px] truncate px-2 py-1 text-neutral-400">{r.origin || "—"}</td>
                    <td className="px-2 py-1 text-neutral-500">{(r.date || "").slice(0, 10) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!hasRecords && !data.api_records_available && (
        <p className="mb-2 text-[10px] text-neutral-500">
          Los valores concretos (contraseñas, emails) requieren una clave de API de LeakCheck; arriba tienes los campos y las filtraciones donde aparece.
        </p>
      )}

      {data.sources.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {data.sources.map((s, idx) => (
            <span key={`${s.name}-${idx}`} className="rounded border border-red-900/40 bg-black/40 px-2 py-0.5 text-[10.5px] text-neutral-300">
              {s.name} {s.date ? <span className="text-neutral-500">({s.date})</span> : null}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function BreachesCard({ analytics }: { analytics?: XposedAnalytics | null }) {
  if (!analytics || !analytics.breaches?.length) return null;
  const risk = analytics.risk;
  return (
    <div className="rounded-xl border border-amber-900/50 bg-amber-950/10 p-3 text-xs">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-amber-300">
          <ShieldAlert className="h-3.5 w-3.5" /> Brechas detectadas (XposedOrNot)
        </span>
        <div className="flex items-center gap-1.5">
          {risk?.risk_label && (
            <span className="rounded-full bg-amber-950/80 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
              Riesgo: {risk.risk_label} {risk.risk_score != null ? `(${risk.risk_score})` : ""}
            </span>
          )}
          <span className="rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-neutral-300">
            {analytics.breach_count ?? analytics.breaches.length} brechas
          </span>
        </div>
      </div>

      {analytics.data_groups && analytics.data_groups.length > 0 && (
        <div className="mb-2 space-y-1">
          {analytics.data_groups.map((g, i) => (
            <div key={i} className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-neutral-500">{g.group}:</span>
              {g.items.map((it) => (
                <span key={it.name} className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-neutral-300">
                  {it.name} {it.count != null ? <span className="text-neutral-500">({it.count})</span> : null}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
        {analytics.breaches.map((b, i) => (
          <div key={`${b.name}-${i}`} className="flex gap-2 rounded-lg border border-neutral-800 bg-black/40 p-2">
            {b.logo ? (
              <img src={b.logo} alt={b.name || ""} className="h-7 w-7 shrink-0 rounded object-contain" />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-neutral-900 text-[10px] text-neutral-500">
                {(b.name || "?")[0]}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-[11.5px] font-semibold text-neutral-100">{b.name || "Brecha"}</span>
                {b.date && <span className="text-[10px] text-neutral-500">{b.date}</span>}
                {b.records != null && (
                  <span className="text-[10px] text-neutral-500">{Number(b.records).toLocaleString()} registros</span>
                )}
                {b.verified === "Yes" && <span className="rounded bg-emerald-950/60 px-1.5 text-[9px] text-emerald-300">verificada</span>}
                {b.password_risk && b.password_risk !== "unknown" && (
                  <span className="rounded bg-red-950/60 px-1.5 text-[9px] text-red-300">riesgo: {b.password_risk}</span>
                )}
              </div>
              {b.data && b.data.length > 0 && (
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {b.data.map((d) => (
                    <span
                      key={d}
                      className={`rounded px-1.5 text-[9.5px] ${
                        /password|token|cookie/i.test(d) ? "bg-red-900/60 text-red-200" : "bg-neutral-900 text-neutral-400"
                      }`}
                    >
                      {d}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}


const field =
  "w-full rounded-xl border border-neutral-800 bg-black/50 px-3 py-2 text-[12.5px] text-neutral-100 outline-none transition placeholder:text-neutral-600 focus:border-red-700 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.15)]";

function LinkChips({ links }: { links?: LinkItem[] }) {
  if (!links?.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {links.map((l) => (
        <a
          key={l.label}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-lg border border-neutral-800 bg-black/50 px-2.5 py-1 text-[11px] text-neutral-300 transition hover:border-red-700/70 hover:text-white"
        >
          {l.label}
          <ExternalLink className="h-3 w-3 text-neutral-500" />
        </a>
      ))}
    </div>
  );
}

function OsintDirectory({ initialCat, onCatChange }: { initialCat?: string; onCatChange?: (cat: string) => void }) {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState(initialCat || "Todas");
  const [limit, setLimit] = useState(90);

  useEffect(() => {
    import("@/data/osint_catalog.json")
      .then((m) => setItems(m.default as CatalogItem[]))
      .catch(() => toast.error("No se pudo cargar el directorio OSINT"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (initialCat) setCat(initialCat);
  }, [initialCat]);

  const selectCat = (name: string) => {
    setCat(name);
    onCatChange?.(name);
  };

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) counts.set(it.c, (counts.get(it.c) || 0) + 1);
    return [["Todas", items.length] as const, ...[...counts.entries()].sort((a, b) => b[1] - a[1])];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (cat !== "Todas" && it.c !== cat) return false;
      if (!q) return true;
      return it.n.toLowerCase().includes(q) || it.d.toLowerCase().includes(q) || it.u.toLowerCase().includes(q);
    });
  }, [items, cat, query]);

  useEffect(() => {
    setLimit(90);
  }, [cat, query]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-neutral-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-red-500" /> Cargando catálogo OSINT…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
          <input
            className={`${field} pl-10`}
            placeholder={`Buscar entre ${items.length.toLocaleString()} herramientas OSINT (ej: shodan, leaks, courts, telegram, ip, geo…)`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="shrink-0 text-xs text-neutral-500">
          Mostrando {Math.min(limit, filtered.length)} de {filtered.length.toLocaleString()}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {categories.map(([name, count]) => (
          <button
            key={name}
            type="button"
            onClick={() => selectCat(name)}
            className={`rounded-full border px-3 py-1 text-[11px] transition ${
              cat === name
                ? "border-red-600/80 bg-red-950/50 text-white"
                : "border-neutral-800 bg-black/40 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200"
            }`}
          >
            {name} <span className="ml-1 text-neutral-500">{count}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.slice(0, limit).map((it) => (
          <a
            key={it.u}
            href={it.u}
            target="_blank"
            rel="noreferrer"
            className="group flex flex-col justify-between rounded-xl border border-neutral-800 bg-[#111]/80 p-3.5 transition hover:border-red-700/70"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[13px] font-semibold text-neutral-100 group-hover:text-white">{it.n}</span>
                <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-600 group-hover:text-red-400" />
              </div>
              {it.d && <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-neutral-400">{it.d}</p>}
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px]">
              <span className="truncate rounded bg-neutral-900 px-1.5 py-0.5 text-neutral-400">{it.c}</span>
              <span className="shrink-0 text-neutral-600">{SOURCE_LABELS[it.s] || it.s}</span>
            </div>
          </a>
        ))}
      </div>

      {filtered.length > limit && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setLimit((l) => l + 90)}
            className="rounded-xl border border-neutral-800 bg-black/50 px-5 py-2 text-xs font-medium text-neutral-300 transition hover:border-red-700 hover:text-white"
          >
            Cargar más ({filtered.length - limit} restantes)
          </button>
        </div>
      )}
    </div>
  );
}

function TargetBadge({ target }: { target: DetectedTarget }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-red-700/60 bg-red-950/40 px-2.5 py-1 text-[11px] text-red-200">
      <Sparkles className="h-3 w-3" />
      {KIND_META[target.kind].label}
      <span className="truncate font-mono text-[10.5px] text-red-300/80">{target.value}</span>
    </span>
  );
}

function ScanPanel({
  target,
  onOpenDirectory,
}: {
  target: DetectedTarget;
  onOpenDirectory: (cat: string) => void;
}) {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);

  useEffect(() => {
    import("@/data/osint_catalog.json")
      .then((m) => setCatalog(m.default as CatalogItem[]))
      .catch(() => {});
  }, []);

  const sources = useMemo(() => buildScanPlan(target), [target]);
  const groups = useMemo(() => groupByCategory(sources), [sources]);
  const related = useMemo(() => {
    const cats = CATALOG_CATEGORIES_BY_KIND[target.kind];
    return catalog.filter((it) => cats.includes(it.c));
  }, [catalog, target]);

  const openAll = () => {
    sources.forEach((s) => window.open(s.url(target.value, target), "_blank", "noopener,noreferrer"));
    toast.ok(`Abriendo ${sources.length} fuentes con el objetivo incrustado.`);
  };

  const copyLinks = async () => {
    const text = sources.map((s) => `${s.name}: ${s.url(target.value, target)}`).join("\n");
    await navigator.clipboard.writeText(text);
    toast.ok(`Copiados ${sources.length} enlaces prefijados.`);
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
      <div className="rounded-2xl border border-red-900/40 bg-gradient-to-b from-red-950/20 to-[#111]/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-600/20">
              <Layers className="h-4 w-4 text-red-400" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">Escaneo del directorio</div>
              <div className="text-[11px] text-neutral-400">
                {sources.length} fuentes consultables generadas automáticamente para este objetivo
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openAll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-red-500"
            >
              <Zap className="h-3.5 w-3.5" /> Abrir las {sources.length}
            </button>
            <button
              type="button"
              onClick={copyLinks}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-black/40 px-3 py-1.5 text-[11px] text-neutral-300 transition hover:border-neutral-700 hover:text-white"
            >
              <Copy className="h-3.5 w-3.5" /> Copiar enlaces
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {groups.map((g) => (
            <span
              key={g.category}
              className="rounded-full border border-neutral-800 bg-black/40 px-2.5 py-0.5 text-[10px] text-neutral-300"
            >
              {g.category} <span className="text-neutral-500">{g.sources.length}</span>
            </span>
          ))}
        </div>
      </div>

      {groups.map((g) => (
        <div key={g.category} className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-4">
          <div className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold text-neutral-200">
            <Layers className="h-3.5 w-3.5 text-red-500" /> {g.category}
            <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-[10px] text-neutral-400">{g.sources.length}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {g.sources.map((s) => (
              <a
                key={s.id}
                href={s.url(target.value, target)}
                target="_blank"
                rel="noreferrer"
                className="group flex items-start justify-between gap-2 rounded-xl border border-neutral-800 bg-black/40 p-2.5 transition hover:border-red-700/70"
              >
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-medium text-neutral-100 group-hover:text-white">{s.name}</div>
                  <div className="truncate text-[10.5px] text-neutral-500">{s.desc}</div>
                </div>
                <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-600 group-hover:text-red-400" />
              </a>
            ))}
          </div>
        </div>
      ))}

      {related.length > 0 && (
        <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-4">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-neutral-200">
              <BookMarked className="h-3.5 w-3.5 text-red-500" /> Herramientas relacionadas del directorio
              <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-[10px] text-neutral-400">{related.length}</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenDirectory(CATALOG_CATEGORIES_BY_KIND[target.kind][0])}
              className="text-[11px] text-red-400 transition hover:text-red-300"
            >
              Ver en el directorio →
            </button>
          </div>
          <p className="mb-2 text-[11px] text-neutral-500">
            Recursos del catálogo en las categorías que encajan con un objetivo de tipo {KIND_META[target.kind].short}.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {related.slice(0, 24).map((it) => (
              <a
                key={it.u + it.n}
                href={it.u}
                target="_blank"
                rel="noreferrer"
                className="inline-flex max-w-full items-center gap-1 rounded-lg border border-neutral-800 bg-black/50 px-2.5 py-1 text-[11px] text-neutral-300 transition hover:border-red-700/70 hover:text-white"
              >
                <span className="truncate">{it.n}</span>
                <ExternalLink className="h-3 w-3 shrink-0 text-neutral-500" />
              </a>
            ))}
            {related.length > 24 && (
              <button
                type="button"
                onClick={() => onOpenDirectory(CATALOG_CATEGORIES_BY_KIND[target.kind][0])}
                className="rounded-lg border border-dashed border-neutral-800 px-2.5 py-1 text-[11px] text-neutral-400 hover:border-red-800"
              >
                +{related.length - 24} más
              </button>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}

export function OsintView() {
  const [mode, setMode] = useState<"lookup" | "directory">("lookup");
  const [dirCat, setDirCat] = useState<string | undefined>(undefined);
  const [singleTarget, setSingleTarget] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [ipAddress, setIpAddress] = useState("");
  const [domain, setDomain] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [discordId, setDiscordId] = useState("");
  const [fullName, setFullName] = useState("");
  const [wallet, setWallet] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState(0);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [scanTarget, setScanTarget] = useState<DetectedTarget | null>(null);
  const [data, setData] = useState<OsintResponse | null>(null);

  const detected = useMemo(() => detectTarget(singleTarget), [singleTarget]);

  const manualFields: OsintFields = {
    ip_address: ipAddress.trim(),
    domain: domain.trim(),
    username: username.trim(),
    email: email.trim(),
    phone: phone.trim(),
    discord_id: discordId.trim(),
    full_name: fullName.trim(),
    wallet: wallet.trim(),
    password: password.trim(),
  };
  const hasManual = Object.values(manualFields).some(Boolean);
  const hasInput = !!detected || hasManual;

  useEffect(() => {
    if (!loading) {
      setStage(0);
      return;
    }
    setStage(1);
    const a = setTimeout(() => setStage(2), 1400);
    const b = setTimeout(() => setStage(3), 4200);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [loading]);

  const inferTargetFromFields = (f: OsintFields): DetectedTarget | null => {
    if (f.ip_address) return { kind: "ip", value: f.ip_address, label: "Dirección IP", hint: "", icon: "ip" };
    if (f.discord_id) return { kind: "discord", value: f.discord_id, label: "Discord ID", hint: "", icon: "discord" };
    if (f.email) return detectTarget(f.email);
    if (f.domain) return { kind: "domain", value: f.domain, label: "Dominio", hint: "", icon: "domain" };
    if (f.wallet) return detectTarget(f.wallet);
    if (f.phone) return { kind: "phone", value: f.phone, label: "Teléfono", hint: "", icon: "phone" };
    if (f.username) return { kind: "username", value: f.username.replace(/^@/, ""), label: "Username", hint: "", icon: "username" };
    if (f.full_name) return { kind: "person", value: f.full_name, label: "Persona", hint: "", icon: "person" };
    return null;
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    // Objetivo único -> detección automática; campos avanzados -> manual.
    let payload: OsintFields;
    let target: DetectedTarget | null;
    if (singleTarget.trim()) {
      target = detected;
      if (!target) {
        toast.error("No se reconoce el objetivo. Prueba con una IP, dominio, email, @usuario, teléfono, Discord ID, wallet o nombre completo.");
        return;
      }
      payload = targetToFields(target);
    } else {
      payload = manualFields;
      target = inferTargetFromFields(payload);
    }
    if (!Object.values(payload).some(Boolean)) return;

    const started = performance.now();
    setLoading(true);
    setElapsed(null);
    setData(null);
    try {
      const res = await admin<OsintResponse>("osint_lookup", { ...payload });

      // Expansión automática: si el objetivo es un dominio, escanea también su IP.
      if (!payload.ip_address && res.domain?.dns?.a?.length) {
        const ip = res.domain.dns.a.find((a) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(a));
        if (ip) {
          try {
            const extra = await admin<OsintResponse>("osint_lookup", { ip_address: ip });
            if (extra.ip) res.ip = extra.ip;
          } catch {
            /* la IP es un extra, no bloquea el resultado */
          }
        }
      }

      setData(res);
      setScanTarget(target);
      setElapsed(Math.round(performance.now() - started));
      toast.ok("Escaneo automático completado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error en la búsqueda OSINT");
    } finally {
      setLoading(false);
    }
  };

  const applyDemo = () => {
    // Rellena un objetivo de ejemplo detectando el tipo al vuelo.
    setSingleTarget("8.8.8.8");
  };

  const clearAll = () => {
    setSingleTarget("");
    setIpAddress("");
    setDomain("");
    setUsername("");
    setEmail("");
    setPhone("");
    setDiscordId("");
    setFullName("");
    setWallet("");
    setPassword("");
    setData(null);
    setScanTarget(null);
    setElapsed(null);
  };

  const copyJson = async () => {
    if (!data) return;
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    toast.ok("Reporte JSON copiado al portapapeles.");
  };

  return (
    <section className="h-full overflow-y-auto px-6 pb-10 pt-4">
      <div className="mx-auto mb-5 flex max-w-6xl items-center justify-between gap-4">
        <div className="inline-flex rounded-full border border-neutral-800 bg-black/50 p-1">
          <button
            type="button"
            onClick={() => setMode("lookup")}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
              mode === "lookup" ? "bg-red-600 text-white" : "text-neutral-400 hover:text-white"
            }`}
          >
            <Radar className="h-3.5 w-3.5" /> Investigación Activa
          </button>
          <button
            type="button"
            onClick={() => setMode("directory")}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
              mode === "directory" ? "bg-red-600 text-white" : "text-neutral-400 hover:text-white"
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" /> Directorio de Herramientas
          </button>
        </div>
      </div>

      {mode === "directory" ? (
        <OsintDirectory initialCat={dirCat} onCatChange={setDirCat} />
      ) : (
        <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[380px_1fr]">
          <GlowCard className="h-fit p-5 lg:sticky lg:top-0">
            <form onSubmit={runSearch} className="relative z-10 space-y-3">
              <div className="mb-1 flex items-center gap-2">
                <Radar className="h-4 w-4 text-red-500" />
                <h2 className="text-[15px] font-semibold text-white">OSINT Toolkit</h2>
              </div>
              <p className="text-[11px] text-neutral-500">
                Escribe el objetivo una sola vez. Se detecta el tipo, se investigan las fuentes y se generan todos los enlaces del directorio automáticamente.
              </p>

              <div className="rounded-xl border border-neutral-800 bg-black/50 p-2 transition focus-within:border-red-700 focus-within:shadow-[0_0_0_3px_rgba(220,38,38,0.15)]">
                <div className="flex items-center gap-2">
                  <Search className="h-4 w-4 shrink-0 text-neutral-500" />
                  <input
                    className="w-full bg-transparent text-[13px] text-neutral-100 outline-none placeholder:text-neutral-600"
                    placeholder="IP, dominio, email, @usuario, teléfono, Discord ID, wallet o nombre"
                    value={singleTarget}
                    onChange={(e) => setSingleTarget(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {singleTarget && (
                    <button
                      type="button"
                      onClick={() => setSingleTarget("")}
                      className="shrink-0 rounded p-1 text-neutral-500 transition hover:text-white"
                      title="Limpiar objetivo"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {singleTarget.trim() &&
                (detected ? (
                  <div className="space-y-1.5 rounded-xl border border-red-900/40 bg-red-950/20 p-2.5">
                    <TargetBadge target={detected} />
                    <p className="text-[10.5px] leading-relaxed text-neutral-400">
                      {detected.kind === "email" && (
                        <>También consultará el dominio <span className="font-mono text-neutral-300">{detected.value.split("@")[1]}</span> y el alias asociado.</>
                      )}
                      {detected.kind === "domain" && <>Resolverá DNS, RDAP, subdominios y escaneará además la IP resuelta.</>}
                      {detected.kind === "username" && <>Buscará el alias en redes sociales, leaks y dorks.</>}
                      {detected.kind === "ip" && <>Geolocalización, ASN, puertos, CVEs y reputación.</>}
                      {detected.kind === "phone" && <>País, operador, tipo de línea y presencia en leaks.</>}
                      {detected.kind === "discord" && <>Fecha de creación, perfil público y búsquedas asociadas.</>}
                      {(detected.kind === "wallet_btc" || detected.kind === "wallet_eth") && <>Balance, transacciones y atribución on-chain.</>}
                      {detected.kind === "person" && <>Registros públicos (USA), cortes, empresas y dorks de identidad.</>}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-400">
                    No se reconoce el objetivo. Revisa el formato o usa las opciones avanzadas.
                  </p>
                ))}

              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                disabled={!hasInput || loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-2.5 text-[13px] font-semibold text-white transition hover:bg-red-500 disabled:opacity-40"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                {loading ? "Escaneando todo…" : "Escanear todo"}
              </motion.button>

              <button
                type="button"
                onClick={() => setAdvanced((v) => !v)}
                className="flex w-full items-center justify-center gap-1.5 text-[11px] text-neutral-500 transition hover:text-neutral-300"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advanced ? "rotate-180" : ""}`} />
                {advanced ? "Ocultar opciones avanzadas" : "Opciones avanzadas (varios objetivos a la vez)"}
              </button>

              <AnimatePresence initial={false}>
                {advanced && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-2.5 border-t border-neutral-800 pt-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-neutral-400">
                            <Network className="h-3 w-3 text-red-400" /> IP Address
                          </label>
                          <input className={field} placeholder="8.8.8.8" value={ipAddress} onChange={(e) => setIpAddress(e.target.value)} />
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-neutral-400">
                            <Globe className="h-3 w-3 text-red-400" /> Dominio
                          </label>
                          <input className={field} placeholder="ejemplo.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-neutral-400">
                          <User className="h-3 w-3 text-red-400" /> Username / Alias
                        </label>
                        <input className={field} placeholder="@usuario o alias" value={username} onChange={(e) => setUsername(e.target.value)} />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-neutral-400">
                          <Mail className="h-3 w-3 text-red-400" /> Correo electrónico
                        </label>
                        <input className={field} placeholder="usuario@dominio.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-neutral-400">
                            <Phone className="h-3 w-3 text-red-400" /> Teléfono
                          </label>
                          <input className={field} placeholder="+53 5XXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-neutral-400">
                            <Hash className="h-3 w-3 text-red-400" /> Discord ID
                          </label>
                          <input className={field} placeholder="17-20 dígitos" value={discordId} onChange={(e) => setDiscordId(e.target.value)} />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-neutral-400">
                          <UserCheck className="h-3 w-3 text-red-400" /> Nombre completo (Persona / USA OSINT)
                        </label>
                        <input className={field} placeholder="Nombre y Apellido" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-neutral-400">
                          <Coins className="h-3 w-3 text-red-400" /> Wallet Crypto (BTC / ETH)
                        </label>
                        <input className={field} placeholder="bc1... o 0x..." value={wallet} onChange={(e) => setWallet(e.target.value)} />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-neutral-400">
                          <KeyRound className="h-3 w-3 text-red-400" /> Verificar Contraseña (HIBP k-anonimato)
                        </label>
                        <input type="password" className={field} placeholder="Comprueba si aparece en leaks" value={password} onChange={(e) => setPassword(e.target.value)} />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {(data || hasInput) && (
                <div className="flex gap-2 pt-1">
                  {data && (
                    <button
                      type="button"
                      onClick={copyJson}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-neutral-800 bg-black/40 py-2 text-xs text-neutral-300 transition hover:border-neutral-700 hover:text-white"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copiar JSON
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearAll}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-neutral-800 bg-black/40 px-3 py-2 text-xs text-neutral-400 transition hover:border-red-900/60 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Limpiar
                  </button>
                </div>
              )}
            </form>
          </GlowCard>

          <div className="space-y-4">
            {!data && !loading && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-800 py-20 text-center">
                <Radar className="mb-3 h-8 w-8 text-neutral-700" />
                <p className="text-sm font-medium text-neutral-400">Listo para escanear</p>
                <p className="mt-1 max-w-md text-xs text-neutral-600">
                  Escribe un objetivo y pulsa <span className="text-neutral-400">Escanear todo</span>: se detecta el tipo, se consultan las fuentes y se generan automáticamente los enlaces del directorio.
                </p>
                <button
                  type="button"
                  onClick={applyDemo}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-black/40 px-3 py-1.5 text-[11px] text-neutral-400 transition hover:border-red-800/70 hover:text-white"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Probar con 8.8.8.8
                </button>
              </div>
            )}

            {loading && (
              <div className="rounded-2xl border border-neutral-800 bg-[#111]/70 p-6">
                <div className="flex items-center gap-2 text-sm font-medium text-neutral-200">
                  <Loader2 className="h-4 w-4 animate-spin text-red-500" /> Escaneo automático en curso…
                </div>
                <div className="mt-4 space-y-2.5">
                  {[
                    ["Detección del tipo de objetivo", 1],
                    ["Consulta de fuentes (DNS, RDAP, Shodan, crt.sh, leaks, perfiles…)", 2],
                    ["Generación de enlaces del directorio", 3],
                  ].map(([label, step]) => {
                    const state = stage >= (step as number) ? "done" : stage + 1 === (step as number) ? "active" : "idle";
                    return (
                      <div key={label as string} className="flex items-center gap-2 text-xs">
                        {state === "done" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        ) : state === "active" ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-red-500" />
                        ) : (
                          <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-neutral-700" />
                        )}
                        <span className={state === "idle" ? "text-neutral-600" : "text-neutral-300"}>{label as string}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-4 text-[11px] text-neutral-500">Puede tardar unos segundos según el número de fuentes.</p>
              </div>
            )}

            <AnimatePresence>
              {data && !loading && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-neutral-800 bg-[#111]/80 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      <span className="font-semibold text-white">Escaneo completado</span>
                      {scanTarget && <TargetBadge target={scanTarget} />}
                      <span className="text-neutral-600">·</span>
                      <span>
                        {Object.keys(data).filter((k) => !["timestamp", "ok"].includes(k)).length} módulos consultados
                      </span>
                      {scanTarget && (
                        <>
                          <span className="text-neutral-600">·</span>
                          <span>{buildScanPlan(scanTarget).length} enlaces prefijados</span>
                        </>
                      )}
                      {elapsed != null && (
                        <>
                          <span className="text-neutral-600">·</span>
                          <span>{(elapsed / 1000).toFixed(1)}s</span>
                        </>
                      )}
                    </div>
                    {scanTarget && (
                      <button
                        type="button"
                        onClick={() => setMode("directory")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-black/40 px-2.5 py-1 text-[11px] text-neutral-300 transition hover:border-red-800/70 hover:text-white"
                      >
                        <BookMarked className="h-3 w-3" /> Ver directorio
                      </button>
                    )}
                  </div>
                  {data.ip && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <Network className="h-4 w-4 text-red-500" /> IP Lookup: <span className="font-mono text-red-400">{data.ip.query}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          {data.ip.version && <span className="rounded bg-neutral-900 px-2 py-0.5 text-neutral-400">{data.ip.version}</span>}
                          {data.ip.geo?.proxy && <span className="rounded bg-amber-950/70 px-2 py-0.5 text-amber-300">Proxy/VPN</span>}
                          {data.ip.geo?.hosting && <span className="rounded bg-blue-950/70 px-2 py-0.5 text-blue-300">Hosting/DC</span>}
                          {data.ip.geo?.mobile && <span className="rounded bg-purple-950/70 px-2 py-0.5 text-purple-300">Móvil</span>}
                        </div>
                      </div>
                      {data.ip.error ? (
                        <p className="text-xs text-red-400">{data.ip.error}</p>
                      ) : (
                        <div className="space-y-3 text-xs">
                          {data.ip.geo && (
                            <div className="grid gap-2 sm:grid-cols-3">
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">Ubicación</div>
                                <div className="mt-0.5 font-semibold text-neutral-100">
                                  {[data.ip.geo.city, data.ip.geo.regionName, data.ip.geo.country].filter(Boolean).join(", ")}
                                </div>
                                <div className="mt-0.5 text-[11px] text-neutral-500">
                                  {data.ip.geo.lat}, {data.ip.geo.lon} · {data.ip.geo.timezone}
                                </div>
                              </div>
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">ISP / Organización</div>
                                <div className="mt-0.5 font-semibold text-neutral-100">{data.ip.geo.isp}</div>
                                <div className="mt-0.5 text-[11px] text-neutral-500">{data.ip.geo.org}</div>
                              </div>
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">ASN / RDAP</div>
                                <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.ip.geo.as || "—"}</div>
                                <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                                  {data.ip.rdap?.cidr || data.ip.ptr?.[0] || data.ip.geo.reverse || "Sin PTR"}
                                </div>
                              </div>
                            </div>
                          )}

                          {data.ip.internetdb && (
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-neutral-200">
                                <Server className="h-3.5 w-3.5 text-red-400" /> Shodan InternetDB
                              </div>
                              <div className="space-y-1.5 font-mono text-[11px] text-neutral-300">
                                <div>Puertos abiertos: {data.ip.internetdb.ports.length ? data.ip.internetdb.ports.join(", ") : "Ninguno detectado"}</div>
                                {data.ip.internetdb.hostnames.length > 0 && (
                                  <div>Hostnames: {data.ip.internetdb.hostnames.join(", ")}</div>
                                )}
                                {data.ip.internetdb.vulns.length > 0 && (
                                  <div className="text-red-300">CVEs: {data.ip.internetdb.vulns.join(", ")}</div>
                                )}
                              </div>
                            </div>
                          )}

                          <LinkChips links={data.ip.links} />
                        </div>
                      )}
                    </div>
                  )}

                  {data.domain && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                        {data.domain.logo && (
                          <img src={data.domain.logo} alt="" className="h-5 w-5 rounded bg-neutral-900 object-contain" />
                        )}
                        <Globe className="h-4 w-4 text-red-500" /> Dominio: <span className="font-mono text-red-400">{data.domain.query}</span>
                      </div>
                      {data.domain.error ? (
                        <p className="text-xs text-red-400">{data.domain.error}</p>
                      ) : (
                        <div className="space-y-3 text-xs">
                          {data.domain.rdap && (
                            <div className="grid gap-2 sm:grid-cols-3">
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">Registrador</div>
                                <div className="mt-0.5 font-semibold text-neutral-100">{data.domain.rdap.registrar || "—"}</div>
                              </div>
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">Registro / Expira</div>
                                <div className="mt-0.5 font-mono text-neutral-100">
                                  {data.domain.rdap.registered || "?"} → {data.domain.rdap.expires || "?"}
                                </div>
                              </div>
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">Wayback Snapshot</div>
                                <div className="mt-0.5 text-neutral-100">
                                  {data.domain.wayback ? (
                                    <a href={data.domain.wayback.url} target="_blank" rel="noreferrer" className="text-red-400 underline">
                                      Ver archivo ({data.domain.wayback.timestamp.slice(0, 8)})
                                    </a>
                                  ) : (
                                    "No disponible"
                                  )}
                                </div>
                              </div>
                            </div>
                          )}

                          {data.domain.dns && (
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3 font-mono text-[11px] text-neutral-300 space-y-1">
                              {data.domain.dns.a.length > 0 && <div>A: {data.domain.dns.a.join(", ")}</div>}
                              {data.domain.dns.aaaa.length > 0 && <div>AAAA: {data.domain.dns.aaaa.join(", ")}</div>}
                              {data.domain.dns.mx.length > 0 && <div>MX: {data.domain.dns.mx.join(", ")}</div>}
                              {data.domain.dns.ns.length > 0 && <div>NS: {data.domain.dns.ns.join(", ")}</div>}
                              {data.domain.dns.txt.length > 0 && <div>TXT: {data.domain.dns.txt.slice(0, 3).join(" | ")}</div>}
                            </div>
                          )}

                          {data.domain.subdomains && data.domain.subdomains.length > 0 && (
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="mb-1.5 font-semibold text-neutral-200">
                                Subdominios en crt.sh ({data.domain.subdomains.length})
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {data.domain.subdomains.map((s) => (
                                  <span key={s} className="rounded bg-neutral-900 px-2 py-0.5 font-mono text-[10.5px] text-neutral-300">
                                    {s}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {data.domain.exposure && (
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="mb-1.5 font-semibold text-neutral-200">Exposición HTTP / TLS (OpenOSINT)</div>
                              <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                                <span className={`rounded px-2 py-0.5 ${data.domain.exposure.https ? "bg-emerald-950/60 text-emerald-300" : "bg-red-950/60 text-red-300"}`}>
                                  HTTPS: {data.domain.exposure.https ? `OK (${data.domain.exposure.status})` : "No"}
                                </span>
                                {data.domain.exposure.https && (
                                  <>
                                    <span className={`rounded px-2 py-0.5 ${data.domain.exposure.hsts ? "bg-emerald-950/60 text-emerald-300" : "bg-amber-950/60 text-amber-300"}`}>
                                      HSTS: {data.domain.exposure.hsts ? "Sí" : "No"}
                                    </span>
                                    <span className={`rounded px-2 py-0.5 ${data.domain.exposure.csp ? "bg-emerald-950/60 text-emerald-300" : "bg-amber-950/60 text-amber-300"}`}>
                                      CSP: {data.domain.exposure.csp ? "Sí" : "No"}
                                    </span>
                                    {data.domain.exposure.server && (
                                      <span className="rounded bg-neutral-900 px-2 py-0.5 text-neutral-300">Server: {data.domain.exposure.server}</span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          )}

                          <LeakCheckCard data={data.domain.leakcheck} title="LeakCheck (Dominio en filtraciones)" />

                          <LinkChips links={data.domain.links} />
                        </div>
                      )}
                    </div>
                  )}

                  {data.username && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <User className="h-4 w-4 text-red-500" /> Username: <span className="font-mono text-red-400">{data.username.query}</span>
                        </div>
                        <span className="rounded-full bg-neutral-900 px-2.5 py-0.5 text-[11px] text-neutral-400">
                          {data.username.checks.filter((c) => c.found).length} / {data.username.checks.length} encontrados
                        </span>
                      </div>

                      {data.username.profiles.length > 0 && (
                        <div className="mb-4 grid gap-3 sm:grid-cols-2">
                          {data.username.profiles.map((p) => (
                            <a
                              key={p.platform}
                              href={p.url}
                              target="_blank"
                              rel="noreferrer"
                              className="flex gap-3 rounded-xl border border-neutral-800 bg-black/40 p-3 transition hover:border-red-700/60"
                            >
                              {p.avatar ? (
                                <img src={p.avatar} alt={p.platform} className="h-11 w-11 shrink-0 rounded-full border border-neutral-800 object-cover" />
                              ) : (
                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-neutral-800 bg-neutral-900 text-xs font-bold text-neutral-400">
                                  {p.platform[0]}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-xs font-semibold text-white">{p.name || p.platform}</span>
                                  <span className="shrink-0 rounded bg-red-950/60 px-1.5 py-0.5 text-[10px] text-red-300">{p.platform}</span>
                                </div>
                                {p.bio && <p className="mt-1 line-clamp-2 text-[11px] text-neutral-400">{p.bio}</p>}
                                {p.meta.length > 0 && (
                                  <div className="mt-1.5 flex flex-wrap gap-1">
                                    {p.meta.map((m) => (
                                      <span key={m} className="rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] text-neutral-400">
                                        {m}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </a>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {data.username.checks.map((c) => (
                          <a
                            key={c.platform}
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition ${
                              c.found
                                ? "border-emerald-900/70 bg-emerald-950/30 text-emerald-300 hover:border-emerald-700"
                                : "border-neutral-800/80 bg-black/30 text-neutral-600 hover:text-neutral-400"
                            }`}
                          >
                            {c.found ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                            {c.platform}
                          </a>
                        ))}
                      </div>

                      <div className="mt-3 space-y-3">
                        <LeakCheckCard data={data.username.leakcheck} title="LeakCheck (Username en filtraciones)" />
                        {data.username.stealers_count ? (
                          <div className="rounded-xl border border-red-900/60 bg-red-950/20 p-3 text-xs text-red-300">
                            <ShieldAlert className="mr-1.5 inline h-3.5 w-3.5" />
                            HudsonRock: {data.username.stealers_count} registro(s) en infostealers asociados a este username.
                          </div>
                        ) : null}
                      </div>

                      <LinkChips links={data.username.dorks} />
                    </div>
                  )}

                  {data.email && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex items-center gap-3">
                        {data.email.avatar_url ? (
                          <img
                            src={data.email.avatar_url}
                            alt="Avatar del email"
                            className="h-12 w-12 shrink-0 rounded-full border border-neutral-700 object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900 text-sm font-bold text-neutral-500">
                            {(data.email.query[0] || "?").toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-white">
                            <Mail className="h-4 w-4 text-red-500" /> Email:{" "}
                            <span className="truncate font-mono text-red-400">{data.email.query}</span>
                          </div>
                          {data.email.avatar_url && (
                            <div className="text-[10px] text-neutral-500">
                              Foto de perfil vía {data.email.avatar_source || "Gravatar"}
                            </div>
                          )}
                        </div>
                      </div>
                      {data.email.error ? (
                        <p className="text-xs text-red-400">{data.email.error}</p>
                      ) : (
                        <div className="space-y-3 text-xs">
                          {data.email.gravatar && (
                            <div className="flex items-start gap-3 rounded-xl border border-neutral-800 bg-black/40 p-3">
                              {data.email.gravatar.avatar && (
                                <img src={data.email.gravatar.avatar} alt="Gravatar" className="h-11 w-11 rounded-full border border-neutral-800" />
                              )}
                              <div className="space-y-1">
                                <div className="font-semibold text-white">
                                  Gravatar: {data.email.gravatar.display_name || data.email.gravatar.username}
                                </div>
                                {data.email.gravatar.about && <p className="text-neutral-400">{data.email.gravatar.about}</p>}
                                {data.email.gravatar.location && <p className="text-neutral-500">Ubicación: {data.email.gravatar.location}</p>}
                              </div>
                            </div>
                          )}

                          {data.email.github_users && data.email.github_users.length > 0 && (
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="mb-1.5 font-semibold text-neutral-200">Cuentas GitHub vinculadas</div>
                              <div className="flex flex-wrap gap-2">
                                {data.email.github_users.map((u) => (
                                  <a
                                    key={u.login}
                                    href={u.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-neutral-200 hover:border-red-700"
                                  >
                                    {u.avatar && <img src={u.avatar} alt={u.login} className="h-4 w-4 rounded-full" />}@{u.login}
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {data.email.dns && (
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="mb-1 flex items-center gap-1.5 font-semibold text-neutral-200">
                                <Globe className="h-3.5 w-3.5 text-red-400" /> Dominio ({data.email.domain}) · {data.email.dns.provider}
                              </div>
                              <div className="space-y-1 font-mono text-[11px] text-neutral-400">
                                <div>MX: {data.email.dns.mx.length ? data.email.dns.mx.join(", ") : "Sin registros MX"}</div>
                                {data.email.dns.spf.length > 0 && <div>SPF: {data.email.dns.spf[0]}</div>}
                                {data.email.dns.dmarc.length > 0 && <div>DMARC: {data.email.dns.dmarc[0]}</div>}
                              </div>
                            </div>
                          )}

                          {data.email.breach_info && data.email.breach_info.stealers_count > 0 && (
                            <div className="rounded-xl border border-red-900/60 bg-red-950/20 p-3">
                              <div className="mb-1 flex items-center gap-1.5 font-semibold text-red-300">
                                <ShieldAlert className="h-3.5 w-3.5" /> Exposición en infostealers ({data.email.breach_info.stealers_count})
                              </div>
                              <div className="space-y-1 font-mono text-[11px] text-red-200/80">
                                {data.email.breach_info.stealers.map((s, idx) => (
                                  <div key={idx}>
                                    {s.date || "?"} · {s.os || "OS ?"} · {s.computer || "Host ?"} · IP {s.ip || "?"}
                                    {s.malware && <span className="block truncate text-[10px] text-red-300/70">Malware: {s.malware}</span>}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <LeakCheckCard data={data.email.leakcheck} title="LeakCheck (Email en filtraciones)" />

                          <BreachesCard analytics={data.email.xposed_analytics} />

                          {data.email.xposedornot && data.email.xposedornot.length > 0 && (
                            <div className="rounded-xl border border-amber-900/60 bg-amber-950/20 p-3">
                              <div className="mb-1.5 flex items-center justify-between font-semibold text-amber-300">
                                <span>Nombres de brechas (XposedOrNot)</span>
                                <span className="rounded-full bg-amber-950/80 px-2 py-0.5 text-[10px]">{data.email.xposedornot.length}</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {data.email.xposedornot.map((b) => (
                                  <span key={b} className="rounded bg-black/40 px-2 py-0.5 text-[10.5px] text-amber-200">
                                    {b}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          <LinkChips links={data.email.dorks} />
                        </div>
                      )}
                    </div>
                  )}

                  {data.phone && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                        <Phone className="h-4 w-4 text-red-500" /> Teléfono: <span className="font-mono text-red-400">{data.phone.e164 || data.phone.query}</span>
                      </div>
                      {data.phone.error ? (
                        <p className="text-xs text-red-400">{data.phone.error}</p>
                      ) : (
                        <>
                          <div className="grid gap-2 text-xs sm:grid-cols-3">
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="text-[10px] uppercase text-neutral-500">País / Región</div>
                              <div className="mt-0.5 font-semibold text-neutral-100">{data.phone.country}</div>
                            </div>
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="text-[10px] uppercase text-neutral-500">Tipo de línea</div>
                              <div className="mt-0.5 font-semibold text-neutral-100">{data.phone.line_type}</div>
                            </div>
                            <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                              <div className="text-[10px] uppercase text-neutral-500">Nacional / E.164</div>
                              <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.phone.national}</div>
                            </div>
                          </div>
                          <div className="mt-3">
                            <LeakCheckCard data={data.phone.leakcheck} title="LeakCheck (Teléfono en filtraciones)" />
                          </div>
                          <LinkChips links={data.phone.links} />
                        </>
                      )}
                    </div>
                  )}

                  {data.discord && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                        <Hash className="h-4 w-4 text-red-500" /> Discord ID: <span className="font-mono text-red-400">{data.discord.query}</span>
                      </div>
                      {data.discord.error ? (
                        <p className="text-xs text-red-400">{data.discord.error}</p>
                      ) : (
                        <div className="space-y-3 text-xs">
                          {data.discord.profile ? (
                            <div className="overflow-hidden rounded-xl border border-neutral-800 bg-black/40">
                              {data.discord.profile.banner_url && (
                                <img src={data.discord.profile.banner_url} alt="Banner" className="h-16 w-full object-cover" />
                              )}
                              <div className="flex items-center gap-3 p-3">
                                {data.discord.profile.avatar_url ? (
                                  <img
                                    src={data.discord.profile.avatar_url}
                                    alt="Discord Avatar"
                                    className="h-14 w-14 shrink-0 rounded-full border border-neutral-800 bg-neutral-900 object-cover"
                                  />
                                ) : (
                                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-neutral-800 bg-neutral-900 text-sm font-bold text-neutral-500">
                                    {(data.discord.profile.username || "?")[0]?.toUpperCase()}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-baseline gap-2 font-semibold text-white">
                                    <span>{data.discord.profile.global_name || data.discord.profile.username || "Desconocido"}</span>
                                    {data.discord.profile.username && (
                                      <span className="font-mono text-[11px] text-neutral-400">@{data.discord.profile.username}</span>
                                    )}
                                    {data.discord.profile.tag && (
                                      <span className="text-[10px] text-neutral-500">{data.discord.profile.tag}</span>
                                    )}
                                  </div>
                                  {data.discord.profile.created && (
                                    <div className="mt-0.5 text-[10.5px] text-neutral-500">
                                      Cuenta creada: <span className="font-mono text-neutral-300">{data.discord.profile.created}</span>
                                    </div>
                                  )}
                                  {data.discord.profile.badges && data.discord.profile.badges.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {data.discord.profile.badges.map((b) => (
                                        <span key={b} className="rounded bg-indigo-950/70 px-1.5 py-0.5 text-[10px] text-indigo-300">
                                          {b}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {data.discord.profile_source && (
                                    <div className="mt-1 text-[9.5px] text-neutral-600">vía {data.discord.profile_source}</div>
                                  )}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-amber-900/50 bg-amber-950/20 p-3 text-[11px] text-amber-300">
                              No se pudo obtener el perfil público (cuenta inexistente o datos no indexados). La fecha de creación del ID sí es válida.
                            </div>
                          )}

                          <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-neutral-200">
                              <Mail className="h-3.5 w-3.5 text-red-400" /> Email vinculado (correlación OSINT)
                            </div>
                            {data.discord.possible_emails && data.discord.possible_emails.length > 0 ? (
                              <div className="space-y-1.5">
                                {data.discord.possible_emails.map((e) => (
                                  <div
                                    key={e.email}
                                    className="flex items-center gap-2 rounded-lg border border-red-900/40 bg-red-950/20 px-2 py-1.5"
                                  >
                                    <img
                                      src={`https://unavatar.io/${encodeURIComponent(e.email)}?fallback=false`}
                                      alt=""
                                      className="h-6 w-6 rounded-full bg-neutral-900 object-cover"
                                      onError={(ev) => {
                                        (ev.currentTarget as HTMLImageElement).style.display = "none";
                                      }}
                                    />
                                    <span className="font-mono text-[11px] text-red-200">{e.email}</span>
                                    {e.origin && <span className="text-[10px] text-neutral-500">· {e.origin}</span>}
                                    {e.date && <span className="text-[10px] text-neutral-600">· {String(e.date).slice(0, 10)}</span>}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[10.5px] leading-relaxed text-neutral-500">
                                Discord <span className="text-neutral-300">no expone el email</span> por su API ni en el objeto público del usuario, así
                                que no existe una forma directa de obtenerlo desde el ID. Solo puede aparecer si el ID o el username están en
                                filtraciones (Stealer Logs, brechas de terceros). Sin resultados aquí, prueba los buscadores de abajo.
                              </p>
                            )}
                            {!data.discord.email_hunt?.available && (
                              <p className="mt-1.5 text-[10px] text-neutral-600">
                                Búsqueda automática de registros desactivada (sin clave de API de filtraciones). Los enlaces de abajo abren la
                                búsqueda manual ya prefijada con el ID.
                              </p>
                            )}
                          </div>

                          <LeakCheckCard data={data.discord.leakcheck} title="LeakCheck (ID de Discord en filtraciones)" />

                          {data.discord.snowflake && (
                            <div className="grid gap-2 sm:grid-cols-4">
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3 sm:col-span-2">
                                <div className="text-[10px] uppercase text-neutral-500">Cuenta creada (Snowflake)</div>
                                <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.discord.snowflake.created_utc}</div>
                              </div>
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">Worker / Process</div>
                                <div className="mt-0.5 font-mono font-semibold text-neutral-100">
                                  {data.discord.snowflake.worker_id} / {data.discord.snowflake.process_id}
                                </div>
                              </div>
                              <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                                <div className="text-[10px] uppercase text-neutral-500">Incremento</div>
                                <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.discord.snowflake.increment}</div>
                              </div>
                            </div>
                          )}

                          <LinkChips links={data.discord.links} />
                        </div>
                      )}
                    </div>
                  )}

                  {data.person && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                        <UserCheck className="h-4 w-4 text-red-500" /> Persona / USA OSINT: <span className="text-red-400">{data.person.query}</span>
                      </div>
                      <p className="text-xs text-neutral-400">
                        Búsquedas directas en registros públicos, cortes federales, empresas, SEC EDGAR, finanzas de campaña y buscadores de personas:
                      </p>
                      <LinkChips links={data.person.links} />
                    </div>
                  )}

                  {data.wallet && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-3 flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <Coins className="h-4 w-4 text-red-500" /> Wallet: <span className="font-mono text-xs text-red-400">{data.wallet.query}</span>
                        </div>
                        <span className="rounded-full bg-neutral-900 px-2.5 py-0.5 text-[11px] text-neutral-400">{data.wallet.chain}</span>
                      </div>
                      {data.wallet.btc_stats && (
                        <div className="grid gap-2 text-xs sm:grid-cols-3">
                          <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                            <div className="text-[10px] uppercase text-neutral-500">Balance actual</div>
                            <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.wallet.btc_stats.balance_btc} BTC</div>
                          </div>
                          <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                            <div className="text-[10px] uppercase text-neutral-500">Total recibido</div>
                            <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.wallet.btc_stats.total_received_btc} BTC</div>
                          </div>
                          <div className="rounded-xl border border-neutral-800 bg-black/40 p-3">
                            <div className="text-[10px] uppercase text-neutral-500">Transacciones</div>
                            <div className="mt-0.5 font-mono font-semibold text-neutral-100">{data.wallet.btc_stats.tx_count}</div>
                          </div>
                        </div>
                      )}
                      <LinkChips links={data.wallet.links} />
                    </div>
                  )}

                  {data.password && (
                    <div className="rounded-2xl border border-neutral-800 bg-[#111]/80 p-5">
                      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                        <KeyRound className="h-4 w-4 text-red-500" /> Contraseña (HIBP Pwned Passwords)
                      </div>
                      {data.password.error ? (
                        <p className="text-xs text-red-400">{data.password.error}</p>
                      ) : data.password.pwned_count && data.password.pwned_count > 0 ? (
                        <div className="rounded-xl border border-red-900/60 bg-red-950/20 p-3 text-xs text-red-300">
                          <ShieldAlert className="mr-1.5 inline h-4 w-4" />
                          ¡Comprometida! Esta contraseña aparece{" "}
                          <span className="font-mono font-bold">{data.password.pwned_count.toLocaleString()}</span> veces en filtraciones públicas.
                        </div>
                      ) : (
                        <div className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-3 text-xs text-emerald-300">
                          <CheckCircle2 className="mr-1.5 inline h-4 w-4" />
                          No aparece en las filtraciones de HaveIBeenPwned (prefijo SHA-1: {data.password.sha1_prefix}).
                        </div>
                      )}
                    </div>
                  )}

                  {scanTarget && <ScanPanel target={scanTarget} onOpenDirectory={(cat) => { setDirCat(cat); setMode("directory"); }} />}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </section>
  );
}
