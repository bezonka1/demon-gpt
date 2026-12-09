// Adaptado: "Glass Sidebar" (@deepraj21): superficie de cristal líquido. El fondo de detrás se refracta en los
// bordes con un filtro SVG (Chromium) o se esmerila (resto). Adaptado: sin radix Slot (no se usa asChild).
import * as React from "react";
import { cn } from "@/lib/utils";
import { createDisplacementMap, createSpecularMap, DEFAULT_IOR, DEFAULT_THICKNESS_RATIO, preloadDisplacementMap, supportsLiquidGlass, type GlassSurface } from "@/components/ui/glass-sidebar-utils/glass-refraction";

type GlassSettings = {
  ior?: number;
  surface?: GlassSurface;
  thickness?: number;
  refraction?: number;
  bezel?: number;
  blur?: number;
  saturation?: number;
  dispersion?: number;
  specular?: number;
  lightAngle?: number;
  tint?: string;
  variant?: "clear" | "frosted";
  shadow?: boolean;
};

type LiquidGlassProps = React.ComponentProps<"div"> & GlassSettings;
type MapEntry = { url: string; scale: number; specular: string; key: number };

function useSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = React.useState({ width: 0, height: 0, radius: 0 });
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, width / 2, height / 2);
      setSize((s) => (s.width === width && s.height === height && s.radius === radius ? s : { width, height, radius }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

function GlassFilter({ id, map, width, height, blur, scale, dispersion, saturation, specularMap, specular }: { id: string; map: string; specularMap: string; specular: number; width: number; height: number; blur: number; scale: number; dispersion: number; saturation: number }) {
  const displace = (k: number, result: string) => <feDisplacementMap in="blur" in2="map" scale={scale * k} xChannelSelector="R" yChannelSelector="G" result={result} />;
  return (
    <filter id={id} x="0" y="0" width={width} height={height} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="blur" />
      <feImage href={map} x="0" y="0" width={width} height={height} preserveAspectRatio="none" result="map" />
      {dispersion > 0 ? (
        <>
          {displace(1, "dr")}
          <feColorMatrix in="dr" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          {displace(1 - dispersion, "dg")}
          <feColorMatrix in="dg" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          {displace(1 - dispersion * 2, "db")}
          <feColorMatrix in="db" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
          <feBlend in="r" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" result="refracted" />
        </>
      ) : (
        displace(1, "refracted")
      )}
      <feColorMatrix in="refracted" type="saturate" values={String(saturation)} result="saturated" />
      {specular > 0 && specularMap ? (
        <>
          <feImage href={specularMap} x="0" y="0" width={width} height={height} preserveAspectRatio="none" result="specularMap" />
          <feComponentTransfer in="specularMap" result="specular">
            <feFuncA type="linear" slope={specular} />
          </feComponentTransfer>
          <feComposite in="specular" in2="saturated" operator="over" />
        </>
      ) : null}
    </filter>
  );
}

export function LiquidGlass({ ref, className, style, children, ...rest }: LiquidGlassProps) {
  const { ior = DEFAULT_IOR, surface = "squircle", thickness, refraction, bezel, blur, saturation = 1.6, dispersion = 0.12, specular = 0.2, lightAngle = -60, tint, variant = "clear", shadow = true, ...props } = rest;
  const innerRef = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => innerRef.current as HTMLDivElement);

  const id = "lg" + React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [enabled, setEnabled] = React.useState(false);
  React.useLayoutEffect(() => setEnabled(supportsLiquidGlass()), []);

  const { width, height, radius } = useSize(innerRef);
  const rim = bezel ?? Math.max(6, Math.min(Math.min(width, height) * 0.4, 40));
  const depth = rim * (thickness ?? DEFAULT_THICKNESS_RATIO);
  const blurPx = blur ?? (variant === "frosted" ? 2 : 0.5);

  // primer mapa síncrono (refracta desde el primer fotograma); los siguientes, con retardo y doble búfer
  const [current, setCurrent] = React.useState<MapEntry | null>(null);
  const [next, setNext] = React.useState<MapEntry | null>(null);
  const counter = React.useRef(0);
  const currentUrl = React.useRef("");
  const hasMap = current !== null;

  const build = React.useCallback(() => {
    const geometry = { width, height, radius, bezel: rim };
    const map = createDisplacementMap({ ...geometry, surface, ior, thickness: depth });
    if (!map.url) return null;
    const spec = specular > 0 ? createSpecularMap({ ...geometry, surface, angle: lightAngle }) : "";
    return { ...map, specular: spec };
  }, [width, height, radius, rim, surface, ior, depth, specular > 0, lightAngle]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useLayoutEffect(() => {
    if (hasMap || !enabled || width === 0 || height === 0) return;
    const map = build();
    if (!map) return;
    currentUrl.current = map.url + map.specular;
    setCurrent({ ...map, key: ++counter.current });
    void preloadDisplacementMap(map.url);
  }, [enabled, width, height, hasMap, build]);

  React.useEffect(() => {
    if (!hasMap || !enabled || width === 0 || height === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const map = build();
      if (!map) return;
      const key = map.url + map.specular;
      if (key === currentUrl.current) {
        setCurrent((c) => (c && c.scale !== map.scale ? { ...c, scale: map.scale } : c));
        return;
      }
      const entry = { ...map, key: ++counter.current };
      setNext(entry);
      Promise.all([preloadDisplacementMap(map.url), map.specular ? preloadDisplacementMap(map.specular) : null]).then(() => {
        if (cancelled) return;
        currentUrl.current = key;
        setCurrent(entry);
        setNext(null);
      });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, width, height, hasMap, build]);

  const filterId = (entry: MapEntry) => `${id}-${entry.key}`;
  const backdrop = current ? `url(#${filterId(current)})` : `blur(${blur ?? (variant === "frosted" ? 10 : 5)}px) saturate(${saturation + 0.2}) brightness(1.04)`;
  const filters = [current, next].filter((e): e is MapEntry => e !== null);

  return (
    <div ref={innerRef} data-slot="liquid-glass" data-refracting={current ? "" : undefined} className={cn("relative isolate", className)} style={style} {...props}>
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]" style={{ backdropFilter: backdrop, WebkitBackdropFilter: backdrop }} />
      <span aria-hidden className={cn("pointer-events-none absolute inset-0 -z-10 rounded-[inherit]", variant === "frosted" ? "bg-(--glass-tint-frosted)" : "bg-(--glass-tint)")} style={tint ? { background: tint } : undefined} />
      <span aria-hidden className={cn("pointer-events-none absolute inset-0 -z-10 rounded-[inherit] shadow-(--glass-rim)", shadow && "[box-shadow:var(--glass-rim),var(--glass-shadow)]")} />
      {filters.length ? (
        <svg aria-hidden width="0" height="0" className="pointer-events-none absolute size-0">
          {filters.map((entry) => (
            <GlassFilter key={entry.key} id={filterId(entry)} map={entry.url} width={width} height={height} blur={blurPx} scale={refraction ?? entry.scale} dispersion={dispersion} saturation={saturation} specularMap={entry.specular} specular={specular} />
          ))}
        </svg>
      ) : null}
      {children}
    </div>
  );
}
