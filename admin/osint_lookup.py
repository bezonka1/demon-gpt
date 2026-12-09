"""Módulo OSINT completo para Demon GPT (invocado desde hermes_admin.py vía /api/admin)."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import ipaddress
import json
import os
import re
import subprocess
import ssl
import socket
import urllib.error
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
TIMEOUT = 5

PHONE_PREFIXES = [
    ("53", "Cuba", lambda n: "Móvil (ETECSA)" if len(n) == 8 and n.startswith("5") else "Fijo / Especial"),
    ("1", "EE. UU. / Canadá (NANP)", lambda n: "Móvil / Fijo"),
    ("34", "España", lambda n: "Móvil" if n[:1] in ("6", "7") else "Fijo"),
    ("52", "México", lambda n: "Móvil / Fijo"),
    ("57", "Colombia", lambda n: "Móvil" if n.startswith("3") else "Fijo"),
    ("54", "Argentina", lambda n: "Móvil / Fijo"),
    ("55", "Brasil", lambda n: "Móvil / Fijo"),
    ("56", "Chile", lambda n: "Móvil" if n.startswith("9") else "Fijo"),
    ("51", "Perú", lambda n: "Móvil" if n.startswith("9") else "Fijo"),
    ("58", "Venezuela", lambda n: "Móvil" if n[:2] in ("41", "42") else "Fijo"),
    ("44", "Reino Unido", lambda n: "Móvil" if n.startswith("7") else "Fijo"),
    ("33", "Francia", lambda n: "Móvil" if n[:1] in ("6", "7") else "Fijo"),
    ("49", "Alemania", lambda n: "Móvil / Fijo"),
    ("39", "Italia", lambda n: "Móvil" if n.startswith("3") else "Fijo"),
    ("7", "Rusia / Kazajistán", lambda n: "Móvil" if n.startswith("9") else "Fijo"),
]

DISCORD_EPOCH_MS = 1420070400000
DISCORD_BADGE_FLAGS = [
    (1 << 0, "Discord Staff"),
    (1 << 1, "Partner"),
    (1 << 2, "HypeSquad Events"),
    (1 << 3, "Bug Hunter Lv1"),
    (1 << 6, "HypeSquad Bravery"),
    (1 << 7, "HypeSquad Brilliance"),
    (1 << 8, "HypeSquad Balance"),
    (1 << 9, "Early Supporter"),
    (1 << 14, "Bug Hunter Lv2"),
    (1 << 17, "Early Verified Bot Dev"),
    (1 << 18, "Moderator Programs Alumni"),
    (1 << 22, "Active Developer"),
]


def _http_json(url: str, headers: dict | None = None, timeout: int = TIMEOUT):
    hdrs = {"User-Agent": UA, "Accept": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception:
        return 0, None


def _http_status(url: str, timeout: int = TIMEOUT) -> int:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def _dig(target: str, rtype: str, reverse: bool = False) -> list[str]:
    cmd = ["dig", "+short", "+time=3", "+tries=1"]
    if reverse:
        cmd.extend(["-x", target])
    else:
        cmd.extend([target, rtype])
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
        if r.returncode != 0:
            return []
        return [line.strip().strip('"') for line in r.stdout.splitlines() if line.strip()]
    except Exception:
        return []


def _leakcheck_records(query: str, query_type: str = "email") -> list[dict] | None:
    """Registros reales de LeakCheck (requiere LEAKCHECK_API_KEY en el entorno)."""
    key = os.environ.get("LEAKCHECK_API_KEY", "").strip()
    if not key:
        return None
    url = f"https://leakcheck.io/api/v2/query/{urllib.parse.quote(query)}?type={query_type}&limit=100"
    st, data = _http_json(url, headers={"X-API-Key": key}, timeout=12)
    if st != 200 or not isinstance(data, dict):
        return None
    rows = data.get("result") or []
    out = []
    for row in rows[:100]:
        if not isinstance(row, dict):
            continue
        out.append({
            "email": row.get("email"),
            "username": row.get("username"),
            "password": row.get("password"),
            "name": row.get("name") or row.get("first_name"),
            "phone": row.get("phone"),
            "ip": row.get("ip"),
            "origin": row.get("origin") or row.get("source"),
            "date": row.get("last_breach") or row.get("date"),
            "fields": [k for k, v in row.items() if k not in ("email", "origin", "last_breach", "date", "source") and v],
        })
    return out


def _leakcheck_public(query: str, query_type: str = "email") -> dict | None:
    st, data = _http_json(f"https://leakcheck.io/api/public?check={urllib.parse.quote(query)}")
    if st == 200 and isinstance(data, dict) and data.get("success"):
        sources = [
            {"name": str(s.get("name") or "?"), "date": str(s.get("date") or "")}
            for s in (data.get("sources") or [])[:60]
            if isinstance(s, dict)
        ]
        sources.sort(key=lambda s: s["date"] or "0000", reverse=True)
        dates = [s["date"] for s in sources if s["date"]]
        return {
            "found": int(data.get("found") or 0),
            "fields": list(data.get("fields") or [])[:40],
            "sources": sources,
            "first_breach": min(dates) if dates else None,
            "last_breach": max(dates) if dates else None,
            "stealer_logs": any("stealer" in s["name"].lower() for s in sources),
            "records": _leakcheck_records(query, query_type),
            "api_records_available": bool(os.environ.get("LEAKCHECK_API_KEY", "").strip()),
        }
    return None


def _xposedornot_email(email: str) -> list[str]:
    st, data = _http_json(f"https://api.xposedornot.com/v1/check-email/{urllib.parse.quote(email)}")
    if st == 200 and isinstance(data, dict):
        breaches = data.get("breaches") or []
        if breaches and isinstance(breaches[0], list):
            return [str(b) for b in breaches[0][:50]]
        return [str(b) for b in breaches[:50]]
    return []


def _xposedornot_analytics(email: str) -> dict | None:
    """Detalle de brechas de XposedOrNot: qué datos se filtraron, cuándo y en qué sitio."""
    st, data = _http_json(
        f"https://api.xposedornot.com/v1/breach-analytics?email={urllib.parse.quote(email)}",
        timeout=9,
    )
    if st != 200 or not isinstance(data, dict):
        return None
    details = ((data.get("ExposedBreaches") or {}).get("breaches_details")) or []
    breaches = []
    for b in details[:60]:
        if not isinstance(b, dict):
            continue
        breaches.append({
            "name": b.get("breach"),
            "domain": b.get("domain"),
            "industry": b.get("industry"),
            "logo": b.get("logo"),
            "date": b.get("xposed_date"),
            "records": b.get("xposed_records"),
            "data": [x.strip() for x in str(b.get("xposed_data") or "").split(";") if x.strip()],
            "password_risk": b.get("password_risk"),
            "verified": b.get("verified"),
            "description": b.get("details"),
        })
    risk = (data.get("BreachMetrics") or {}).get("risk") or []
    exposed = (data.get("BreachMetrics") or {}).get("xposed_data") or []
    data_groups = []
    for group in exposed:
        name = group.get("name") or group.get("colname")
        children = [
            {"name": (c.get("name") or "").replace("data_", ""), "count": c.get("value")}
            for c in (group.get("children") or [])
            if isinstance(c, dict)
        ]
        if children:
            data_groups.append({"group": name, "items": children})
    summary = data.get("BreachesSummary") or {}
    pastes = data.get("ExposedPastes") or {}
    return {
        "risk": risk[0] if risk else None,
        "breach_count": len(details),
        "breaches": breaches,
        "data_groups": data_groups,
        "summary": summary,
        "pastes": len((pastes or {}).get("pastes_details") or []),
    }


def _gravatar_avatar(md5: str) -> str | None:
    url = f"https://www.gravatar.com/avatar/{md5}?d=404&s=240"
    return url if _http_status(url) == 200 else None


def _unavatar(email: str) -> str | None:
    url = f"https://unavatar.io/{urllib.parse.quote(email)}?fallback=false"
    return url if _http_status(url) == 200 else None



def _check_ip(ip_raw: str) -> dict:
    ip_str = ip_raw.strip()
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return {"query": ip_str, "error": "Dirección IPv4/IPv6 no válida."}

    out: dict = {
        "query": str(ip_obj),
        "version": f"IPv{ip_obj.version}",
        "is_private": ip_obj.is_private,
        "geo": None,
        "internetdb": None,
        "rdap": None,
        "ptr": [],
        "links": [
            {"label": "Shodan", "url": f"https://www.shodan.io/host/{ip_obj}"},
            {"label": "Censys", "url": f"https://search.censys.io/hosts/{ip_obj}"},
            {"label": "VirusTotal", "url": f"https://www.virustotal.com/gui/ip-address/{ip_obj}"},
            {"label": "AbuseIPDB", "url": f"https://www.abuseipdb.com/check/{ip_obj}"},
            {"label": "GreyNoise", "url": f"https://viz.greynoise.io/ip/{ip_obj}"},
            {"label": "BGP.he.net", "url": f"https://bgp.he.net/ip/{ip_obj}"},
            {"label": "IPinfo", "url": f"https://ipinfo.io/{ip_obj}"},
        ],
    }
    if ip_obj.is_private:
        return out

    def get_geo():
        fields = "status,message,country,countryCode,regionName,city,zip,lat,lon,timezone,isp,org,as,asname,reverse,mobile,proxy,hosting,query"
        st, data = _http_json(f"http://ip-api.com/json/{ip_obj}?fields={fields}")
        if st == 200 and isinstance(data, dict) and data.get("status") == "success":
            out["geo"] = data

    def get_internetdb():
        st, data = _http_json(f"https://internetdb.shodan.io/{ip_obj}")
        if st == 200 and isinstance(data, dict):
            out["internetdb"] = {
                "ports": data.get("ports") or [],
                "hostnames": data.get("hostnames") or [],
                "cpes": data.get("cpes") or [],
                "vulns": data.get("vulns") or [],
                "tags": data.get("tags") or [],
            }

    def get_rdap():
        st, data = _http_json(f"https://rdap.org/ip/{ip_obj}")
        if st == 200 and isinstance(data, dict):
            out["rdap"] = {
                "name": data.get("name"),
                "handle": data.get("handle"),
                "country": data.get("country"),
                "type": data.get("type"),
                "cidr": f"{data.get('startAddress', '')} - {data.get('endAddress', '')}".strip(" -"),
            }

    def get_ptr():
        out["ptr"] = _dig(str(ip_obj), "PTR", reverse=True)[:5]

    with ThreadPoolExecutor(max_workers=4) as pool:
        for f in [pool.submit(fn) for fn in (get_geo, get_internetdb, get_rdap, get_ptr)]:
            try:
                f.result()
            except Exception:
                pass
    return out


def _check_domain(domain_raw: str) -> dict:
    dom = domain_raw.strip().lower()
    dom = re.sub(r"^https?://", "", dom).split("/")[0].split(":")[0]
    if not dom or "." not in dom:
        return {"query": domain_raw, "error": "Dominio no válido (ej: ejemplo.com)."}

    q = urllib.parse.quote(dom)
    out: dict = {
        "query": dom,
        "logo": f"https://www.google.com/s2/favicons?sz=128&domain={q}",
        "dns": {},
        "rdap": None,
        "subdomains": [],
        "wayback": None,
        "exposure": None,
        "leakcheck": None,
        "links": [
            {"label": "crt.sh", "url": f"https://crt.sh/?q=%25.{q}"},
            {"label": "VirusTotal", "url": f"https://www.virustotal.com/gui/domain/{q}"},
            {"label": "urlscan.io", "url": f"https://urlscan.io/search/#{q}"},
            {"label": "SecurityTrails", "url": f"https://securitytrails.com/domain/{q}/dns"},
            {"label": "Shodan", "url": f"https://www.shodan.io/search?query=hostname:{q}"},
            {"label": "Wayback Machine", "url": f"https://web.archive.org/web/*/{q}"},
            {"label": "DNSDumpster", "url": "https://dnsdumpster.com/"},
        ],
    }

    def get_dns():
        out["dns"] = {
            "a": _dig(dom, "A")[:8],
            "aaaa": _dig(dom, "AAAA")[:6],
            "mx": _dig(dom, "MX")[:6],
            "ns": _dig(dom, "NS")[:6],
            "txt": _dig(dom, "TXT")[:6],
        }

    def get_rdap():
        st, data = _http_json(f"https://rdap.org/domain/{q}")
        if st == 200 and isinstance(data, dict):
            events = {e.get("eventAction"): str(e.get("eventDate", ""))[:10] for e in (data.get("events") or [])}
            registrar = None
            for ent in data.get("entities") or []:
                if "registrar" in (ent.get("roles") or []):
                    vcard = (ent.get("vcardArray") or [None, []])[1]
                    for item in vcard:
                        if isinstance(item, list) and item and item[0] == "fn":
                            registrar = item[3]
                            break
            out["rdap"] = {
                "registrar": registrar,
                "status": (data.get("status") or [])[:4],
                "registered": events.get("registration"),
                "expires": events.get("expiration"),
                "changed": events.get("last changed"),
            }

    def get_crtsh():
        st, data = _http_json(f"https://crt.sh/?q=%25.{q}&output=json", timeout=7)
        if st == 200 and isinstance(data, list):
            subs = set()
            for row in data[:250]:
                for name in str(row.get("name_value") or "").splitlines():
                    name = name.strip().lower().lstrip("*.")
                    if name.endswith(dom) and name != dom:
                        subs.add(name)
            out["subdomains"] = sorted(subs)[:30]

    def get_wayback():
        st, data = _http_json(f"https://archive.org/wayback/available?url={q}")
        if st == 200 and isinstance(data, dict):
            snap = ((data.get("archived_snapshots") or {}).get("closest")) or None
            if snap and snap.get("available"):
                out["wayback"] = {"url": snap.get("url"), "timestamp": snap.get("timestamp")}

    def get_exposure():
        # Inspirado en OpenOSINT exposure: cabeceras de seguridad HTTPS y servidor
        try:
            req = urllib.request.Request(f"https://{dom}", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                hdrs = {k.lower(): v for k, v in resp.headers.items()}
                out["exposure"] = {
                    "https": True,
                    "status": resp.status,
                    "server": hdrs.get("server"),
                    "hsts": "strict-transport-security" in hdrs,
                    "csp": "content-security-policy" in hdrs,
                    "xfo": "x-frame-options" in hdrs,
                }
        except Exception:
            out["exposure"] = {"https": False}

    def get_leaks():
        out["leakcheck"] = _leakcheck_public(dom, "domain")

    with ThreadPoolExecutor(max_workers=6) as pool:
        for f in [pool.submit(fn) for fn in (get_dns, get_rdap, get_crtsh, get_wayback, get_exposure, get_leaks)]:
            try:
                f.result()
            except Exception:
                pass
    return out


def _check_username(username: str) -> dict:
    u = username.strip().lstrip("@")
    q = urllib.parse.quote(u)
    profiles = []
    checks = []

    def check_github():
        st, data = _http_json(f"https://api.github.com/users/{q}")
        if st == 200 and isinstance(data, dict):
            profiles.append({
                "platform": "GitHub",
                "url": data.get("html_url"),
                "avatar": data.get("avatar_url"),
                "name": data.get("name") or data.get("login"),
                "bio": data.get("bio"),
                "meta": [
                    f"Repos: {data.get('public_repos', 0)}",
                    f"Seguidores: {data.get('followers', 0)}",
                    *(["Ubicación: " + data["location"]] if data.get("location") else []),
                    *(["Empresa: " + data["company"]] if data.get("company") else []),
                    *(["Web: " + data["blog"]] if data.get("blog") else []),
                    *(["Creado: " + str(data["created_at"])[:10]] if data.get("created_at") else []),
                ],
            })
            checks.append({"platform": "GitHub", "found": True, "url": data.get("html_url")})
        else:
            checks.append({"platform": "GitHub", "found": False, "url": f"https://github.com/{q}"})

    def check_reddit():
        st, data = _http_json(f"https://www.reddit.com/user/{q}/about.json")
        if st == 200 and isinstance(data, dict) and isinstance(data.get("data"), dict):
            d = data["data"]
            created = datetime.fromtimestamp(d["created_utc"], tz=timezone.utc).strftime("%Y-%m-%d") if d.get("created_utc") else None
            profiles.append({
                "platform": "Reddit",
                "url": f"https://www.reddit.com/user/{u}",
                "avatar": (d.get("icon_img") or "").split("?")[0] or None,
                "name": d.get("name"),
                "bio": (d.get("subreddit") or {}).get("public_description") or None,
                "meta": [
                    f"Karma total: {d.get('total_karma', 0)}",
                    *(["Creado: " + created] if created else []),
                ],
            })
            checks.append({"platform": "Reddit", "found": True, "url": f"https://www.reddit.com/user/{u}"})
        else:
            checks.append({"platform": "Reddit", "found": False, "url": f"https://www.reddit.com/user/{q}"})

    def check_gitlab():
        st, data = _http_json(f"https://gitlab.com/api/v4/users?username={q}")
        if st == 200 and isinstance(data, list) and data:
            d = data[0]
            profiles.append({
                "platform": "GitLab",
                "url": d.get("web_url"),
                "avatar": d.get("avatar_url"),
                "name": d.get("name") or d.get("username"),
                "bio": None,
                "meta": [f"Estado: {d.get('state', 'active')}"],
            })
            checks.append({"platform": "GitLab", "found": True, "url": d.get("web_url")})
        else:
            checks.append({"platform": "GitLab", "found": False, "url": f"https://gitlab.com/{q}"})

    def check_keybase():
        st, data = _http_json(f"https://keybase.io/_/api/1.0/user/lookup.json?usernames={q}")
        them = (data or {}).get("them") if isinstance(data, dict) else None
        if st == 200 and isinstance(them, list) and them and them[0]:
            d = them[0]
            proofs = [f"{p.get('proof_type')}: {p.get('nametag')}" for p in ((d.get("proofs_summary") or {}).get("all") or [])]
            prof = d.get("profile") or {}
            profiles.append({
                "platform": "Keybase",
                "url": f"https://keybase.io/{u}",
                "avatar": ((d.get("pictures") or {}).get("primary") or {}).get("url"),
                "name": prof.get("full_name") or u,
                "bio": prof.get("bio"),
                "meta": proofs[:6] + ([f"Ubicación: {prof['location']}"] if prof.get("location") else []),
            })
            checks.append({"platform": "Keybase", "found": True, "url": f"https://keybase.io/{u}"})
        else:
            checks.append({"platform": "Keybase", "found": False, "url": f"https://keybase.io/{q}"})

    def check_devto():
        st, data = _http_json(f"https://dev.to/api/users/by_username?url={q}")
        if st == 200 and isinstance(data, dict) and data.get("id"):
            profiles.append({
                "platform": "Dev.to",
                "url": f"https://dev.to/{data.get('username', u)}",
                "avatar": data.get("profile_image"),
                "name": data.get("name") or data.get("username"),
                "bio": data.get("summary"),
                "meta": [
                    *(["Ubicación: " + data["location"]] if data.get("location") else []),
                    *(["Desde: " + data["joined_at"]] if data.get("joined_at") else []),
                ],
            })
            checks.append({"platform": "Dev.to", "found": True, "url": f"https://dev.to/{data.get('username', u)}"})
        else:
            checks.append({"platform": "Dev.to", "found": False, "url": f"https://dev.to/{q}"})

    def check_hn():
        st, data = _http_json(f"https://hacker-news.firebaseio.com/v0/user/{q}.json")
        if st == 200 and isinstance(data, dict) and data.get("id"):
            created = datetime.fromtimestamp(data["created"], tz=timezone.utc).strftime("%Y-%m-%d") if data.get("created") else None
            profiles.append({
                "platform": "HackerNews",
                "url": f"https://news.ycombinator.com/user?id={u}",
                "avatar": None,
                "name": data.get("id"),
                "bio": re.sub(r"<[^>]+>", " ", data.get("about") or "").strip()[:200] or None,
                "meta": [f"Karma: {data.get('karma', 0)}", *(["Creado: " + created] if created else [])],
            })
            checks.append({"platform": "HackerNews", "found": True, "url": f"https://news.ycombinator.com/user?id={u}"})
        else:
            checks.append({"platform": "HackerNews", "found": False, "url": f"https://news.ycombinator.com/user?id={q}"})

    def check_chess():
        st, data = _http_json(f"https://api.chess.com/pub/player/{q.lower()}")
        if st == 200 and isinstance(data, dict) and data.get("username"):
            profiles.append({
                "platform": "Chess.com",
                "url": data.get("url") or f"https://www.chess.com/member/{u}",
                "avatar": data.get("avatar"),
                "name": data.get("name") or data.get("username"),
                "bio": None,
                "meta": [f"Seguidores: {data.get('followers', 0)}", *(["País: " + str(data.get("country", "")).split("/")[-1]] if data.get("country") else [])],
            })
            checks.append({"platform": "Chess.com", "found": True, "url": data.get("url") or f"https://www.chess.com/member/{u}"})
        else:
            checks.append({"platform": "Chess.com", "found": False, "url": f"https://www.chess.com/member/{q}"})

    simple_sites = [
        ("PyPI", f"https://pypi.org/user/{q}/"),
        ("npm", f"https://www.npmjs.com/~{q}"),
        ("DockerHub", f"https://hub.docker.com/v2/users/{q}/"),
        ("HuggingFace", f"https://huggingface.co/{q}"),
        ("Lichess", f"https://lichess.org/@/{q}"),
        ("Pastebin", f"https://pastebin.com/u/{q}"),
        ("Linktree", f"https://linktr.ee/{q}"),
        ("Telegram", f"https://t.me/{q}"),
        ("TikTok", f"https://www.tiktok.com/@{q}"),
        ("Twitch", f"https://www.twitch.tv/{q}"),
        ("Steam", f"https://steamcommunity.com/id/{q}"),
        ("Roblox", f"https://www.roblox.com/users/profile?username={q}"),
    ]

    def check_simple(name: str, url: str):
        st = _http_status(url)
        found = st == 200
        if name == "Telegram" and found:
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=TIMEOUT) as r:
                    body = r.read(16000).decode("utf-8", "replace")
                    found = 'class="tgme_page_title"' in body
            except Exception:
                found = False
        checks.append({"platform": name, "found": found, "url": url, "status": st})

    leak_data: dict = {}

    def check_leaks_and_stealers():
        lc = _leakcheck_public(u, "username")
        if lc:
            leak_data["leakcheck"] = lc
        st, data = _http_json(f"https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-username?username={q}")
        if st == 200 and isinstance(data, dict):
            stealers = data.get("stealers") or []
            if stealers:
                leak_data["stealers_count"] = len(stealers)

    tasks = [check_github, check_reddit, check_gitlab, check_keybase, check_devto, check_hn, check_chess, check_leaks_and_stealers]
    with ThreadPoolExecutor(max_workers=12) as pool:
        futs = [pool.submit(fn) for fn in tasks] + [pool.submit(check_simple, n, url) for n, url in simple_sites]
        for f in as_completed(futs):
            try:
                f.result()
            except Exception:
                pass

    checks.sort(key=lambda c: (not c["found"], c["platform"]))
    dorks = [
        {"label": "Google Exacto", "url": f"https://www.google.com/search?q=%22{q}%22"},
        {"label": "Pastes / Leaks", "url": f"https://www.google.com/search?q=site:pastebin.com+OR+site:github.com+%22{q}%22"},
        {"label": "WhatsMyName", "url": f"https://whatsmyname.app/?q={q}"},
        {"label": "InstantUsername", "url": f"https://instantusername.com/?q={q}"},
    ]
    return {"query": u, "profiles": profiles, "checks": checks, "dorks": dorks, **leak_data}


def _check_email(email: str) -> dict:
    em = email.strip().lower()
    if "@" not in em:
        return {"query": em, "error": "Formato de email no válido"}
    _, domain = em.split("@", 1)
    md5 = hashlib.md5(em.encode()).hexdigest()

    result: dict = {
        "query": em,
        "domain": domain,
        "md5": md5,
        "avatar_url": None,
        "avatar_source": None,
        "gravatar": None,
        "github_users": [],
        "breach_info": None,
        "leakcheck": None,
        "xposedornot": [],
        "xposed_analytics": None,
        "dns": {},
        "dorks": [
            {"label": "Epieos", "url": f"https://epieos.com/?q={urllib.parse.quote(em)}"},
            {"label": "HaveIBeenPwned", "url": f"https://haveibeenpwned.com/account/{urllib.parse.quote(em)}"},
            {"label": "DeHashed", "url": f"https://dehashed.com/search?query={urllib.parse.quote(em)}"},
            {"label": "Google Exacto", "url": f"https://www.google.com/search?q=%22{urllib.parse.quote(em)}%22"},
            {"label": "GitHub Commits", "url": f"https://github.com/search?q={urllib.parse.quote(em)}&type=commits"},
        ],
    }

    def get_avatar():
        g = _gravatar_avatar(md5)
        if g:
            result["avatar_url"] = g
            result["avatar_source"] = "Gravatar"
            return
        u = _unavatar(em)
        if u:
            result["avatar_url"] = u
            result["avatar_source"] = "Unavatar"

    def get_gravatar():
        st, data = _http_json(f"https://en.gravatar.com/{md5}.json")
        if st == 200 and isinstance(data, dict) and data.get("entry"):
            e = data["entry"][0]
            result["gravatar"] = {
                "display_name": e.get("displayName"),
                "username": e.get("preferredUsername"),
                "about": e.get("aboutMe"),
                "location": e.get("currentLocation"),
                "avatar": e.get("thumbnailUrl"),
                "profile_url": e.get("profileUrl"),
                "urls": [u.get("value") for u in (e.get("urls") or []) if u.get("value")],
            }

    def get_github():
        st, data = _http_json(f"https://api.github.com/search/users?q={urllib.parse.quote(em)}+in:email")
        if st == 200 and isinstance(data, dict):
            result["github_users"] = [
                {"login": u.get("login"), "url": u.get("html_url"), "avatar": u.get("avatar_url")}
                for u in (data.get("items") or [])[:5]
            ]

    def get_hudsonrock():
        st, data = _http_json(f"https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-email?email={urllib.parse.quote(em)}")
        if st == 200 and isinstance(data, dict):
            stealers = data.get("stealers") or []
            result["breach_info"] = {
                "stealers_count": len(stealers),
                "message": data.get("message") or "",
                "stealers": [
                    {
                        "date": s.get("date_compromised"),
                        "os": s.get("operating_system"),
                        "computer": s.get("computer_name"),
                        "ip": s.get("ip"),
                        "malware": s.get("malware_path"),
                    }
                    for s in stealers[:5]
                ],
            }

    def get_dns():
        mx = _dig(domain, "MX")
        txt = _dig(domain, "TXT")
        spf = [t for t in txt if "spf1" in t.lower()]
        dmarc = _dig(f"_dmarc.{domain}", "TXT")
        provider = "Desconocido"
        mx_joined = " ".join(mx).lower()
        if "google" in mx_joined or "gmail" in mx_joined:
            provider = "Google / Google Workspace"
        elif "outlook" in mx_joined or "protection.outlook" in mx_joined:
            provider = "Microsoft 365 / Outlook"
        elif "protonmail" in mx_joined or "proton" in mx_joined:
            provider = "Proton Mail"
        elif "icloud" in mx_joined or "apple" in mx_joined:
            provider = "Apple iCloud"
        elif "yahoodns" in mx_joined:
            provider = "Yahoo Mail"
        elif "zoho" in mx_joined:
            provider = "Zoho Mail"
        elif "yandex" in mx_joined:
            provider = "Yandex"
        result["dns"] = {"provider": provider, "mx": mx[:5], "spf": spf[:2], "dmarc": dmarc[:2]}

    def get_leakcheck():
        result["leakcheck"] = _leakcheck_public(em, "email")

    def get_xposedornot():
        analytics = _xposedornot_analytics(em)
        if analytics:
            result["xposed_analytics"] = analytics
            result["xposedornot"] = [b["name"] for b in analytics["breaches"] if b.get("name")][:50]
        else:
            result["xposedornot"] = _xposedornot_email(em)

    with ThreadPoolExecutor(max_workers=8) as pool:
        for f in [pool.submit(fn) for fn in (get_gravatar, get_avatar, get_github, get_hudsonrock, get_dns, get_leakcheck, get_xposedornot)]:
            try:
                f.result()
            except Exception:
                pass
    return result


def _check_phone(phone: str) -> dict:
    raw = phone.strip()
    digits = re.sub(r"\D", "", raw)
    if not digits:
        return {"query": raw, "error": "Número sin dígitos"}

    country = "Desconocido"
    line_type = "Desconocido"
    national = digits
    cc = ""
    for prefix, cname, classifier in sorted(PHONE_PREFIXES, key=lambda x: -len(x[0])):
        if digits.startswith(prefix) and len(digits) > len(prefix) + 4:
            cc = prefix
            country = cname
            national = digits[len(prefix):]
            line_type = classifier(national)
            break

    e164 = f"+{digits}"
    lc = _leakcheck_public(digits, "phone") or _leakcheck_public(e164, "phone")
    return {
        "query": raw,
        "e164": e164,
        "digits": digits,
        "country_code": f"+{cc}" if cc else None,
        "country": country,
        "line_type": line_type,
        "national": national,
        "leakcheck": lc,
        "links": [
            {"label": "WhatsApp", "url": f"https://wa.me/{digits}"},
            {"label": "Telegram", "url": f"https://t.me/+{digits}"},
            {"label": "Google Exacto", "url": f"https://www.google.com/search?q=%22{urllib.parse.quote(e164)}%22+OR+%22{national}%22"},
            {"label": "Truecaller", "url": f"https://www.truecaller.com/search/{cc or 'global'}/{national}"},
            {"label": "Sync.me", "url": f"https://sync.me/search/?number={urllib.parse.quote(e164)}"},
        ],
    }


def _check_discord(discord_id: str) -> dict:
    raw = discord_id.strip()
    if not re.fullmatch(r"\d{17,20}", raw):
        return {"query": raw, "error": "Un Discord ID debe ser un Snowflake numérico de 17 a 20 dígitos."}

    sf = int(raw)
    ts_ms = (sf >> 22) + DISCORD_EPOCH_MS
    created_dt = datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc)
    worker_id = (sf & 0x3E0000) >> 17
    process_id = (sf & 0x1F000) >> 12
    increment = sf & 0xFFF

    profile = None
    profile_source = None

    # japi.rest responde con el usuario y el hash del avatar actual.
    st2, data2 = _http_json(f"https://japi.rest/discord/v1/user/{raw}")
    u2 = data2.get("data") if isinstance(data2, dict) else None
    if st2 == 200 and isinstance(u2, dict) and u2.get("id"):
        flags = int(u2.get("public_flags") or u2.get("flags") or 0)
        badges = [label for bit, label in DISCORD_BADGE_FLAGS if flags & bit]
        if not badges and isinstance(u2.get("public_flags_array"), list):
            badges = [str(b) for b in u2["public_flags_array"] if b]
        av_hash = u2.get("avatar")
        profile = {
            "username": u2.get("username"),
            "global_name": u2.get("global_name") or u2.get("display_name"),
            "tag": u2.get("tag"),
            "avatar_url": (
                f"https://cdn.discordapp.com/avatars/{raw}/{av_hash}.png?size=256"
                if av_hash
                else u2.get("defaultAvatarURL")
            ),
            "banner_url": (
                f"https://cdn.discordapp.com/banners/{raw}/{u2.get('banner')}.png?size=600"
                if u2.get("banner")
                else None
            ),
            "accent_color": u2.get("accent_color"),
            "badges": badges,
            "created": u2.get("createdAt") or created_dt.strftime("%Y-%m-%d %H:%M:%S UTC"),
        }
        profile_source = "japi.rest"

    st, data = (0, None)
    if profile is None:
        st, data = _http_json(f"https://discordlookup.com/api/v1/user/{raw}")
    if profile is None and st == 200 and isinstance(data, dict) and data.get("id"):
        avatar_obj = data.get("avatar") or {}
        banner_obj = data.get("banner") or {}
        badges = data.get("badges") or []
        if not badges and isinstance(data.get("public_flags"), int):
            flags = data["public_flags"]
            badges = [label for bit, label in DISCORD_BADGE_FLAGS if flags & bit]
        profile = {
            "username": data.get("username"),
            "global_name": data.get("global_name"),
            "tag": None,
            "avatar_url": avatar_obj.get("link") if isinstance(avatar_obj, dict) else None,
            "banner_url": banner_obj.get("link") if isinstance(banner_obj, dict) else None,
            "accent_color": data.get("accent_color"),
            "badges": badges,
            "created": created_dt.strftime("%Y-%m-%d %H:%M:%S UTC"),
        }
        profile_source = "discordlookup"

    # --- Correlación de email (OSINT indirecto) ---
    # Discord NUNCA expone el email por API pública ni por el objeto usuario.
    # Solo cabe correlacionar el ID / username con bases de filtraciones.
    possible_emails: list[dict] = []
    discord_leaks = None
    uname = (profile or {}).get("username")
    queries = [(raw, "username")]
    if uname:
        queries.append((uname, "username"))
    try:
        seen = set()
        for q, qtype in queries:
            lc = _leakcheck_public(q, qtype)
            if not lc:
                continue
            if discord_leaks is None:
                discord_leaks = lc
            for rec in lc.get("records") or []:
                em = str(rec.get("email") or "").strip().lower()
                if not em or "@" not in em or em in seen:
                    continue
                seen.add(em)
                possible_emails.append({
                    "email": em,
                    "origin": rec.get("origin"),
                    "date": rec.get("date"),
                    "username": rec.get("username"),
                    "matched": q,
                })
    except Exception:
        pass

    links = [
        {"label": "Discord.id", "url": f"https://discord.id/?prefill={raw}"},
        {"label": "DiscordLookup", "url": f"https://discordlookup.com/user/{raw}"},
        {"label": "DeHashed (ID)", "url": f"https://dehashed.com/search?query={raw}"},
        {"label": "LeakCheck (ID)", "url": f"https://leakcheck.io/?query={raw}"},
        {"label": "Intelligence X", "url": f"https://intelx.io/?s={raw}"},
        {"label": "Google Exacto", "url": f"https://www.google.com/search?q=%22{raw}%22"},
    ]
    if uname:
        links.append({"label": "Google (username + email)", "url": f"https://www.google.com/search?q=%22{uname}%22+%22%40gmail.com%22+OR+%22%40hotmail.com%22+OR+%22%40outlook.com%22"})

    return {
        "query": raw,
        "avatar_url": (profile or {}).get("avatar_url"),
        "profile_source": profile_source,
        "snowflake": {
            "created_utc": created_dt.strftime("%Y-%m-%d %H:%M:%S UTC"),
            "timestamp_ms": ts_ms,
            "worker_id": worker_id,
            "process_id": process_id,
            "increment": increment,
        },
        "profile": profile,
        "possible_emails": possible_emails,
        "leakcheck": discord_leaks,
        "email_hunt": {
            "available": bool(os.environ.get("LEAKCHECK_API_KEY", "").strip()),
            "queries": [q for q, _ in queries],
            "note": "Discord no publica el email. Esto solo correlaciona el ID y el username con filtraciones conocidas; puede no devolver nada.",
        },
        "links": links,
    }


def _check_person(full_name: str) -> dict:
    name = full_name.strip()
    q = urllib.parse.quote(name)
    slug = urllib.parse.quote(name.replace(" ", "-"))
    return {
        "query": name,
        "links": [
            {"label": "Google Exacto", "url": f"https://www.google.com/search?q=%22{q}%22"},
            {"label": "Google PDF/Docs", "url": f"https://www.google.com/search?q=%22{q}%22+(filetype:pdf+OR+filetype:docx)"},
            {"label": "LinkedIn (Dork)", "url": f"https://www.google.com/search?q=site:linkedin.com/in+%22{q}%22"},
            {"label": "TruePeopleSearch (USA)", "url": f"https://www.truepeoplesearch.com/results?name={q}"},
            {"label": "FastPeopleSearch (USA)", "url": f"https://www.fastpeoplesearch.com/name/{slug}"},
            {"label": "FamilyTreeNow (USA)", "url": f"https://www.familytreenow.com/search/genealogy/results?first={urllib.parse.quote(name.split()[0])}&last={urllib.parse.quote(name.split()[-1] if len(name.split()) > 1 else '')}"},
            {"label": "CourtListener (USA Courts)", "url": f"https://www.courtlistener.com/?q=%22{q}%22"},
            {"label": "OpenCorporates", "url": f"https://opencorporates.com/officers?q={q}"},
            {"label": "SEC EDGAR", "url": f"https://www.sec.gov/edgar/search/#/q={q}"},
            {"label": "FEC Campaign Finance", "url": f"https://www.fec.gov/data/receipts/individual-contributions/?contributor_name={q}"},
        ],
    }


def _check_wallet(wallet_raw: str) -> dict:
    addr = wallet_raw.strip()
    is_eth = bool(re.fullmatch(r"0x[a-fA-F0-9]{40}", addr))
    is_btc = bool(re.fullmatch(r"(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,59}", addr))
    chain = "Ethereum / EVM" if is_eth else ("Bitcoin" if is_btc else "Desconocida")
    info = None
    eth_info = None

    if is_btc:
        st, data = _http_json(f"https://mempool.space/api/address/{addr}")
        if st == 200 and isinstance(data, dict):
            cs = data.get("chain_stats") or {}
            funded = cs.get("funded_txo_sum", 0)
            spent = cs.get("spent_txo_sum", 0)
            info = {
                "balance_btc": round((funded - spent) / 1e8, 8),
                "tx_count": cs.get("tx_count", 0),
                "total_received_btc": round(funded / 1e8, 8),
            }
    elif is_eth:
        st, data = _http_json(f"https://eth.blockscout.com/api/v2/addresses/{addr}")
        if st == 200 and isinstance(data, dict):
            try:
                wei = int(data.get("coin_balance") or 0)
            except (TypeError, ValueError):
                wei = 0
            eth_info = {
                "balance_eth": round(wei / 1e18, 6),
                "is_contract": bool(data.get("is_contract")),
                "ens_name": data.get("ens_domain_name"),
                "tx_count": int(data.get("transactions_count") or 0) if str(data.get("transactions_count") or "").isdigit() else None,
            }

    links = (
        [
            {"label": "Etherscan", "url": f"https://etherscan.io/address/{addr}"},
            {"label": "Blockscout", "url": f"https://eth.blockscout.com/address/{addr}"},
            {"label": "Arkham Intel", "url": f"https://platform.arkhamintelligence.com/explorer/address/{addr}"},
            {"label": "DeBank", "url": f"https://debank.com/profile/{addr}"},
        ]
        if is_eth
        else [
            {"label": "Mempool.space", "url": f"https://mempool.space/address/{addr}"},
            {"label": "Blockchain.com", "url": f"https://www.blockchain.com/explorer/addresses/btc/{addr}"},
            {"label": "OXT.me", "url": f"https://oxt.me/address/{addr}"},
            {"label": "WalletExplorer", "url": f"https://www.walletexplorer.com/address/{addr}"},
        ]
    )
    return {"query": addr, "chain": chain, "btc_stats": info, "eth_stats": eth_info, "links": links}


def _check_password(password: str) -> dict:
    # HIBP k-anonymity: solo se envían los primeros 5 caracteres del hash SHA-1
    sha1 = hashlib.sha1(password.encode("utf-8")).hexdigest().upper()
    prefix, suffix = sha1[:5], sha1[5:]
    count = 0
    try:
        req = urllib.request.Request(f"https://api.pwnedpasswords.com/range/{prefix}", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            for line in resp.read().decode("utf-8", "replace").splitlines():
                if ":" in line:
                    h_suf, c = line.strip().split(":", 1)
                    if h_suf.upper() == suffix:
                        count = int(c)
                        break
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}
    return {"sha1_prefix": prefix, "pwned_count": count}


def osint_lookup(req: dict) -> dict:
    ip_addr = str(req.get("ip_address") or "").strip()
    domain = str(req.get("domain") or "").strip()
    username = str(req.get("username") or "").strip()
    email = str(req.get("email") or "").strip()
    phone = str(req.get("phone") or "").strip()
    discord_id = str(req.get("discord_id") or "").strip()
    full_name = str(req.get("full_name") or "").strip()
    wallet = str(req.get("wallet") or "").strip()
    password = str(req.get("password") or "").strip()

    if not any((ip_addr, domain, username, email, phone, discord_id, full_name, wallet, password)):
        return {"ok": False, "error": "Introduce al menos un dato para investigar."}

    out: dict = {"ok": True, "timestamp": datetime.now(timezone.utc).isoformat()}
    jobs = {}
    with ThreadPoolExecutor(max_workers=9) as pool:
        if ip_addr:
            jobs["ip"] = pool.submit(_check_ip, ip_addr)
        if domain:
            jobs["domain"] = pool.submit(_check_domain, domain)
        if username:
            jobs["username"] = pool.submit(_check_username, username)
        if email:
            jobs["email"] = pool.submit(_check_email, email)
        if phone:
            jobs["phone"] = pool.submit(_check_phone, phone)
        if discord_id:
            jobs["discord"] = pool.submit(_check_discord, discord_id)
        if full_name:
            jobs["person"] = pool.submit(_check_person, full_name)
        if wallet:
            jobs["wallet"] = pool.submit(_check_wallet, wallet)
        if password:
            jobs["password"] = pool.submit(_check_password, password)

        for key, fut in jobs.items():
            try:
                out[key] = fut.result()
            except Exception as e:
                out[key] = {"error": f"{type(e).__name__}: {e}"}
    return out
