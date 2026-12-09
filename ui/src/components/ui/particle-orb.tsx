
// From chatcn, chat, voice and agent UI for shadcn: https://chatcn.dev

import * as React from "react"
import { forwardRef, createElement, type SVGAttributes, type ForwardRefExoticComponent, type RefAttributes } from "react"
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"

/** chatcn theme variables and utilities this file uses, light and dark. */
const CHATCN_CSS = ":root{--chatcn-accent:var(--chatcn-gray-1000);--chatcn-bg:oklch(1 0 0);--chatcn-ease-out:cubic-bezier(0.23, 1, 0.32, 1);--chatcn-fg:var(--chatcn-gray-1000);--chatcn-fg-faint:var(--chatcn-gray-700);--chatcn-fg-muted:var(--chatcn-gray-900);--chatcn-fg-subtle:var(--chatcn-gray-800);--chatcn-fill:var(--chatcn-gray-100);--chatcn-fill-active:var(--chatcn-gray-300);--chatcn-gray-100:oklch(0.970 0 0);--chatcn-gray-1000:oklch(0.145 0 0);--chatcn-gray-300:oklch(0.930 0 0);--chatcn-gray-700:oklch(0.700 0 0);--chatcn-gray-800:oklch(0.525 0 0);--chatcn-gray-900:oklch(0.440 0 0);--chatcn-press-scale-icon:0.94;--chatcn-radius-md:8px;--chatcn-radius-sm:6px;--chatcn-red:oklch(0.560 0.200 27);--chatcn-shadow-md:0 0 0 1px oklch(0 0 0 / 0.06), 0 2px 4px -1px oklch(0 0 0 / 0.06), 0 8px 16px -4px oklch(0 0 0 / 0.08);--chatcn-shadow-sm:0 0 0 1px oklch(0 0 0 / 0.06), 0 1px 2px -1px oklch(0 0 0 / 0.06), 0 2px 4px oklch(0 0 0 / 0.04);--chatcn-surface:oklch(1 0 0)}.dark{--chatcn-accent:var(--chatcn-gray-1000);--chatcn-bg:oklch(0.145 0 0);--chatcn-fg:var(--chatcn-gray-1000);--chatcn-fg-faint:var(--chatcn-gray-700);--chatcn-fg-muted:var(--chatcn-gray-900);--chatcn-fg-subtle:var(--chatcn-gray-800);--chatcn-fill:var(--chatcn-gray-100);--chatcn-fill-active:var(--chatcn-gray-300);--chatcn-gray-100:oklch(0.195 0 0);--chatcn-gray-1000:oklch(0.970 0 0);--chatcn-gray-300:oklch(0.255 0 0);--chatcn-gray-700:oklch(0.500 0 0);--chatcn-gray-800:oklch(0.620 0 0);--chatcn-gray-900:oklch(0.720 0 0);--chatcn-red:oklch(0.700 0.175 22);--chatcn-shadow-md:0 0 0 1px oklch(1 0 0 / 0.09), inset 0 1px 0 oklch(1 0 0 / 0.04), 0 8px 16px -4px oklch(0 0 0 / 0.5);--chatcn-shadow-sm:0 0 0 1px oklch(1 0 0 / 0.08), inset 0 1px 0 oklch(1 0 0 / 0.03), 0 2px 4px oklch(0 0 0 / 0.4);--chatcn-surface:oklch(0.205 0 0)}.chatcn-focus{}.chatcn-focus:focus-visible{outline: 2px solid var(--chatcn-accent); outline-offset: 2px;}"
if (typeof document !== "undefined" && !document.getElementById("chatcn-particle-orb")) {
  const style = document.createElement("style")
  style.id = "chatcn-particle-orb"
  style.textContent = CHATCN_CSS
  document.head.appendChild(style)
}

/**
 * chatcn Pro voice orbs: the form every effect orb (dither, halftone, ASCII) shares. One set of
 * form parameters per voice state, how the audio level bends them, and the sphere's tone at any
 * point, as GLSL for the shader orbs and as plain JS for the ASCII orb and the canvas fallbacks.
 * No React and no DOM.
 *
 * The form is a lit sphere. Every state is a target form; the driver eases the current form
 * toward it every frame (critically damped, never overshooting), so any state can follow any
 * other and the orb morphs instead of cutting.
 *
 * - idle: breathing slowly, the surface barely drifting.
 * - connecting: smaller, a band of light sweeping around it.
 * - listening: the surface stirs and the marks thicken with the user's voice.
 * - thinking: smaller, the light orbiting it like a moon's phases.
 * - speaking: the sphere swells with the agent's voice and its grain comes alive.
 * - interrupted: a quick contraction, pressed flat.
 * - muted: still and faint, with fewer marks.
 * - error: dim, broken along a crack, in the red token.
 */

type OrbState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "muted"
  | "error"

/* -------------------------------------------------------------------------------------------------
 * Level and band sources
 *
 * Voice components take audio levels as plain values or as getters. A number re-renders the
 * component on every change, which is fine at 20 updates a second. A getter is read once per
 * animation frame and never re-renders anything, which is what a 60 fps meter wants.
 * -----------------------------------------------------------------------------------------------*/

/** A level from 0 to 1, or a function that returns the current one. */
type ChatcnLevel = number | (() => number)

type OrbSize = "sm" | "md" | "lg" | "xl"

type EffectRenderer = "auto" | "webgl" | "2d"

/* -------------------------------------------------------------------------------------------------
 * Shared props and shell
 *
 * Every effect orb takes the free voice orb's props, so any of them swaps in for `VoiceOrb`
 * without touching the call site. The shell holds the accessible name, the state attribute,
 * the forced colors fallback and the pause control.
 * -----------------------------------------------------------------------------------------------*/

/** `canvas` and `svg` are the free orb's names; both mean the canvas 2D path here. */
type OrbRenderer = EffectRenderer | "canvas" | "svg"

interface EffectOrbProps extends Omit<React.ComponentProps<"div">, "children"> {
  state?: OrbState
  /**
   * Audio level from 0 to 1: the user's input while listening, the agent's output while speaking.
   * Pass a getter (`() => number`) to animate at the frame rate without re-rendering.
   */
  level?: ChatcnLevel
  /** Input level, when you meter both sides. Used while listening. Falls back to `level`. */
  inputLevel?: ChatcnLevel
  /** Output level, when you meter both sides. Used while speaking. Falls back to `level`. */
  outputLevel?: ChatcnLevel
  /** Drive listening and speaking with the built-in speech simulator where no level is passed. */
  simulate?: boolean
  /** 40, 72, 144 or 224 px, or any number of px. Default `lg`. */
  size?: OrbSize | number
  /** `auto` (default) prefers the shared WebGL2 context and falls back to canvas 2D. */
  renderer?: OrbRenderer
  /** Force reduced motion on or off. Defaults to the user's setting. */
  reducedMotion?: boolean
  /** Accessible name. Defaults to the state, for example "Voice: listening". */
  label?: string
  /** Marks. Any CSS color or token. Default `var(--chatcn-fg)`. */
  ink?: string
  /** Controlled pause of the loop. */
  paused?: boolean
  defaultPaused?: boolean
  onPausedChange?: (paused: boolean) => void
  /** Show the pause button (WCAG 2.2.2). Default on from 120 px, where it has room. */
  pauseControl?: boolean
}

/* -------------------------------------------------------------------------------------------------
 * Form
 *
 * A point cloud on a sphere, spread evenly with a Fibonacci lattice. Near points are larger and
 * darker, the far side shows through faintly, and the light of the shared orb form sweeps over
 * the points, so it reads as volume without a gradient.
 *
 * The voice moves the points along their normals. While the user talks the sphere breathes in:
 * it swells with the input level and rings travel inward to the front. While the agent talks the
 * rings ripple outward from the front and the points grow and sparkle with the output level.
 * -----------------------------------------------------------------------------------------------*/

export interface ParticleOrbProps extends EffectOrbProps {
  /** Point density multiplier. Default 1, about 1,400 points at 144 px, capped at 3,200. */
  density?: number
}

/** Same steps as the free voice orb: 40, 72, 144 and 224 px. */
const ORB_SIZES: Record<OrbSize, number> = { sm: 40, md: 72, lg: 144, xl: 224 }

function orbPixels(size: OrbSize | number) {
  return typeof size === "number" ? size : ORB_SIZES[size]
}

interface OrbForm {
  /** Sphere radius as a share of half the box. */
  scale: number
  /** Surface noise added to the tone. */
  noise: number
  /** Silhouette wobble. */
  edge: number
  /** How fast the surface noise moves. */
  stir: number
  /** Light orbit speed around the vertical axis, radians per second. */
  orbit: number
  /** Surface turn speed, radians per second. */
  turn: number
  /** Band sweep speed, radians per second. */
  sweep: number
  /** 0 none, 1 a full band of light sweeping around the sphere. */
  band: number
  /** 0 round, 1 flat. */
  squash: number
  /** 0 whole, 1 broken in two. */
  split: number
  /** Overall density. */
  ink: number
  /** Added to the tone: more or fewer marks. */
  bias: number
  /** Threshold jitter that moves every frame: the live grain of a voice. */
  grain: number
  /** 0 ink, 1 the alert color. */
  alert: number
  /** Breathing amplitude, as a share of the radius. */
  breathe: number
}

/** Phases the driver integrates, so a speed change never makes the orb jump. */
interface OrbPhases {
  /** Noise time. */
  t: number
  light: number
  turn: number
  sweep: number
}

/** Everything an orb needs to draw one frame. */
interface OrbFrame {
  form: OrbForm
  phases: OrbPhases
  /** Breathing offset added to `form.scale`. */
  breath: number
  /** Smoothed voice level, 0 to 1. */
  level: number
  /** Seconds since the orb started, paused time excluded. */
  time: number
}

/**
 * Who the waves belong to. `outward` eases to 1 while the agent speaks, `inward` while the user
 * does; both ease back to 0 otherwise, so the direction never flips mid wave.
 */
interface OrbFlow {
  outward: number
  inward: number
}

/* -------------------------------------------------------------------------------------------------
 * useCanvasOrb
 * -----------------------------------------------------------------------------------------------*/

interface CanvasOrbPaint {
  ctx: CanvasRenderingContext2D
  /** CSS px of the square canvas. */
  px: number
  frame: OrbFrame
  /** Who the waves belong to, eased. */
  flow: OrbFlow
  /** Ink mixed toward the alert color by the form, as a CSS color. */
  color: string
  /** True for the single still frame drawn under reduced motion. */
  still: boolean
  /** Seconds since the previous frame, 0 for stills. */
  dt: number
}

/** Points for an orb of `px`: dense enough to read as a surface, capped for canvas 2D. */
function particleCount(px: number, density = 1) {
  return Math.round(Math.min(3200, Math.max(160, ((px * px) / 15) * density)))
}

/* -------------------------------------------------------------------------------------------------
 * Particle orb
 * -----------------------------------------------------------------------------------------------*/

const sphereCache = new Map<number, Float32Array>()

/** `count` points spread evenly over the unit sphere (a Fibonacci lattice), as x, y, z triples. */
function fibonacciSphere(count: number) {
  const cached = sphereCache.get(count)
  if (cached) return cached
  const out = new Float32Array(count * 3)
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    const a = golden * i
    out[i * 3] = Math.cos(a) * r
    out[i * 3 + 1] = y
    out[i * 3 + 2] = Math.sin(a) * r
  }
  sphereCache.set(count, out)
  return out
}

/** Alpha steps the particles are batched into: one fill per step, so a frame is a few draws. */
const STEPS = 10

const fract = (x: number) => x - Math.floor(x)

/** Stable hash in [0, 1). */
const hash01 = (a: number, b = 0) => fract(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453)

/** View tilt: the top of the sphere leans toward the viewer, so latitude lines open up. */
const ORB_TILT = 0.38

const COS_TILT = Math.cos(ORB_TILT)

const SIN_TILT = Math.sin(ORB_TILT)

/**
 * A unit vector on the sphere's surface, turned by `turn` around the vertical axis and tilted
 * toward the viewer. Returns view space with y down and z toward the viewer.
 */
function toView(x: number, y: number, z: number, turn: number): [number, number, number] {
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const rx = c * x + s * z
  const rz = -s * x + c * z
  // y up on the sphere, y down on screen.
  const vy = -(y * COS_TILT - rz * SIN_TILT)
  const vz = y * SIN_TILT + rz * COS_TILT
  return [rx, vy, vz]
}

const smooth = (t: number) => t * t * (3 - 2 * t)

/* -------------------------------------------------------------------------------------------------
 * The same sphere in JS
 * -----------------------------------------------------------------------------------------------*/

function hash3(x: number, y: number, z: number) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return h - Math.floor(h)
}

/** Smooth value noise in about -1 to 1. Cheaper than simplex and close enough for 2D paths. */
function orbNoise(x: number, y: number, z: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const u = smooth(x - xi)
  const v = smooth(y - yi)
  const w = smooth(z - zi)
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz)
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), u)
  const x10 = lerp(c(0, 1, 0), c(1, 1, 0), u)
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), u)
  const x11 = lerp(c(0, 1, 1), c(1, 1, 1), u)
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w) * 2 - 1
}

/**
 * Radial displacement at a view normal, as a share of the radius: the surface noise of the
 * shared form plus rings running out of (speaking) or into (listening) the front of the sphere.
 * `sx, sy, sz` are surface coordinates, so the noise turns with the sphere.
 */
function orbDisplacement(
  frame: OrbFrame,
  flow: OrbFlow,
  view: [number, number, number],
  sx: number,
  sy: number,
  sz: number,
  rings = 7,
) {
  const f = frame.form
  let d = 0
  if (f.noise > 0.001)
    d += 0.55 * f.noise * orbNoise(sx * 2 + 9, sy * 2 + 9, sz * 2 + frame.phases.t * 0.4)
  const level = frame.level
  if (level > 0.002 && (flow.outward > 0.01 || flow.inward > 0.01)) {
    const front = Math.max(0, view[2])
    const dist = Math.acos(Math.min(1, Math.max(-1, view[2])))
    const t = frame.time * 5.2
    const out = Math.sin(dist * rings - t) * flow.outward * 0.085
    const inn = Math.sin(dist * rings + t * 0.8) * flow.inward * 0.05
    d += level * (out + inn) * (0.25 + 0.75 * front)
  }
  return d
}

/** Squash and split, applied in screen space around (cx, cy). Null when the point is in the crack. */
function orbWarp(
  frame: OrbFrame,
  x: number,
  y: number,
  cx: number,
  cy: number,
  radius: number,
): [number, number] | null {
  const f = frame.form
  let px = x - cx
  let py = (y - cy) * (1 - f.squash)
  px *= 1 + f.squash * 0.35
  if (f.split > 0.001) {
    const across = (px * 0.6 + py * 0.8) / radius
    if (Math.abs(across) < f.split * 0.05) return null
    const shift = Math.sign(across) * f.split * 0.075 * radius
    px += 0.6 * shift
    py += 0.8 * shift
  }
  return [cx + px, cy + py]
}

/** Mark density 0 to 1 for a view normal. Mirrors `chatcnOrbTone`. */
function orbTone([nx, ny, nz]: [number, number, number], frame: OrbFrame) {
  const f = frame.form
  const phi = -0.62 + frame.phases.light
  let lx = 0.78 * Math.sin(phi)
  let ly = -0.55
  let lz = 0.78 * Math.cos(phi)
  const len = Math.hypot(lx, ly, lz)
  lx /= len
  ly /= len
  lz /= len
  const dot = nx * lx + ny * ly + nz * lz
  const k = Math.min(1, Math.max(0, (dot + 0.2) / 1.2))
  const shade = k * k * (3 - 2 * k)
  const a = frame.phases.turn
  const sx = Math.cos(a) * nx + Math.sin(a) * nz
  const sz = -Math.sin(a) * nx + Math.cos(a) * nz
  const s = orbNoise(sx * 2.1 + 9, ny * 2.1 + 9, sz * 2.1 + frame.phases.t * 0.35)
  let tone = (0.04 + 0.7 * shade) * f.ink + s * f.noise + f.bias
  if (f.band > 0.001) {
    const lon = Math.atan2(sx, sz) + frame.phases.sweep
    const c = Math.min(1, Math.max(0, (Math.cos(lon) - 0.25) / 0.75))
    const mask = 0.18 + 0.82 * c * c * (3 - 2 * c)
    tone *= 1 + (mask - 1) * f.band
  }
  return Math.min(1, Math.max(0, tone))
}

/**
 * Paints the particle orb: a point cloud on the sphere, near points larger and darker, the far
 * side faint behind it. Points take the form's light, noise and band from the shared driver;
 * the voice level pushes them out in rings (speaking) or draws rings in (listening).
 */
function paintParticleOrb(
  ctx: CanvasRenderingContext2D,
  px: number,
  frame: OrbFrame,
  flow: OrbFlow,
  color: string,
  density = 1,
) {
  const f = frame.form
  const count = particleCount(px, density)
  const base = fibonacciSphere(count)
  const cx = px / 2
  const cy = px / 2
  const radius = (px / 2) * Math.max(0.1, f.scale + frame.breath) * 0.98
  const dot = Math.min(1.45, Math.max(0.6, px / 150))
  const turn = frame.phases.turn * 2.2
  const tick = Math.floor(frame.time * 12)
  // Muted thins the cloud: the bias pulls marks away, so drop points with it.
  const thin = Math.max(0, -f.bias) * 3
  const paths: Path2D[] = Array.from({ length: STEPS * 2 }, () => new Path2D())
  const used = new Uint8Array(STEPS * 2)

  for (let i = 0; i < count; i++) {
    if (thin > 0 && hash01(i, 3) < thin) continue
    const x = base[i * 3] as number
    const y = base[i * 3 + 1] as number
    const z = base[i * 3 + 2] as number
    const v = toView(x, y, z, turn)
    const d = orbDisplacement(frame, flow, v, x, y, z)
    // A thin shell, not a lattice: each point sits a little above or below the surface.
    const r = radius * (1 + d + (hash01(i, 7) - 0.5) * 0.045)
    const warped = orbWarp(frame, cx + v[0] * r, cy + v[1] * r, cx, cy, radius)
    if (!warped) continue
    let alpha: number
    let size: number
    let layer: number
    if (v[2] >= 0) {
      const tone = orbTone(v, frame)
      alpha = 0.2 + 0.8 * Math.min(1, tone * 1.15)
      if (f.grain > 0.001) alpha *= 1 - f.grain * 0.55 * hash01(i, tick)
      size = dot * (0.55 + 0.7 * v[2]) * (1 + 0.45 * frame.level)
      layer = 1
    } else {
      alpha = 0.22 * (1 + v[2] * 0.6) * f.ink
      size = dot * 0.6
      layer = 0
    }
    const step = Math.min(STEPS - 1, Math.max(0, Math.round(alpha * (STEPS - 1))))
    if (step === 0 && layer === 1) continue
    const key = layer * STEPS + step
    const path = paths[key] as Path2D
    path.moveTo(warped[0] + size, warped[1])
    path.arc(warped[0], warped[1], size, 0, Math.PI * 2)
    used[key] = 1
  }

  ctx.fillStyle = color
  for (let k = 0; k < paths.length; k++) {
    if (!used[k]) continue
    const step = k % STEPS
    ctx.globalAlpha = Math.max(0.04, step / (STEPS - 1))
    ctx.fill(paths[k] as Path2D)
  }
  ctx.globalAlpha = 1
}

interface UseCanvasOrbOptions {
  rootRef: React.RefObject<HTMLDivElement | null>
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  px: number
  state: OrbState
  level?: ChatcnLevel
  inputLevel?: ChatcnLevel
  outputLevel?: ChatcnLevel
  simulate?: boolean
  reducedMotion?: boolean
  paused?: boolean
  defaultPaused?: boolean
  onPausedChange?: (paused: boolean) => void
  /** Marks. Default `var(--chatcn-fg)`. */
  ink?: string
  fps?: number
  paint: (paint: CanvasOrbPaint) => void
  /** Anything else the picture depends on; a change redraws the held frame. */
  deps?: React.DependencyList
}

/**
 * chatcn Pro effect runtime: one WebGL2 context for every effect on the page.
 *
 * Usage
 * ```ts
 * import { createEffect, GLSL } from "@/lib/chatcn-pro-effects"
 *
 * const effect = createEffect(canvas, {
 *   fragment: `${GLSL.luminance}${GLSL.bayer}
 *     uniform sampler2D u_image;
 *     uniform vec4 u_ink;
 *     uniform vec4 u_paper;
 *     void main() {
 *       float l = chatcnLuma(texture(u_image, v_uv).rgb);
 *       out_color = l > chatcnBayer(chatcnPx(), 4) ? u_paper : u_ink;
 *     }`,
 *   // Optional: the same picture in canvas 2D, used when WebGL2 is missing or lost.
 *   fallback: ({ ctx, width, height, uniforms, textures }) => { ... },
 * })
 * effect.resize(cssWidth, cssHeight)        // backing store: css px x DPR, under the pixel cap
 * effect.setUniforms({ u_ink: ink, u_paper: paper })
 * effect.setTexture("u_image", image)       // HTMLImageElement, canvas, ImageBitmap or data
 * effect.render()                           // draws one frame; loops call it from a frame clock
 * effect.dispose()
 * ```
 *
 * Fragment contract (GLSL ES 3.00; `#version`, precision and these declarations are added):
 * - `in vec2 v_uv` 0 to 1 with the origin at the top left, `out vec4 out_color` (straight alpha).
 * - `uniform vec2 u_resolution` backing store size in px, `uniform float u_time` seconds,
 *   `uniform float u_dpr` the effective pixel ratio after the cap.
 * - `vec2 chatcnPx()` the pixel coordinate with the origin at the top left.
 * - Snippets in `GLSL` are opt in: prepend the ones you use. `GLSL.blueNoise` expects the tile
 *   from `blueNoiseTexture()` in `@/lib/chatcn-pro-dither` bound as `u_blueNoise`.
 *
 * Why one context: browsers cap live WebGL contexts at about 16, and a feed of 40 dithered tiles
 * must not hit it. Every effect renders into one hidden WebGL2 canvas and is copied into its own
 * 2D canvas in the same task, so each tile stays a normal DOM element that scrolls and clips.
 *
 * Also here: a shared frame clock with an fps cap (`addFrameCallback`), one IntersectionObserver
 * for every effect (`observeVisibility`), page visibility, media query subscriptions, a cached
 * CORS-safe image loader (`loadEffectImage`) and `getEffectStats()` for the engine demo.
 */

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

/** A color as four 0 to 1 floats, straight alpha. */
type EffectRGBA = readonly [number, number, number, number]

type ThemeColorInput = string | EffectRGBA

interface EffectColorsInput {
  /** Marks: dots, dither pixels, glyphs. Default `var(--chatcn-fg)`. */
  ink?: ThemeColorInput
  /** The ground. Default `var(--chatcn-bg)`. Pass `transparent` to let the surface show. */
  paper?: ThemeColorInput
}

interface EffectColors {
  ink: EffectRGBA
  paper: EffectRGBA
  /** True under `prefers-contrast: more`, where the pair snaps to the text and canvas tokens. */
  contrastMore: boolean
  /** 0 until the first resolve, then bumps on every theme change. Redraw when it moves. */
  version: number
}

/** Subscribes to a media query. Returns the unsubscribe function. */
function subscribeMedia(query: string, callback: (matches: boolean) => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {}
  const list = window.matchMedia(query)
  const handler = () => callback(list.matches)
  list.addEventListener("change", handler)
  return () => list.removeEventListener("change", handler)
}

/** Current value of a media query; false on the server. */
function matchesMedia(query: string) {
  return typeof window !== "undefined" && window.matchMedia?.(query).matches === true
}

function useMedia(query: string) {
  return React.useSyncExternalStore(
    (onChange) => subscribeMedia(query, onChange),
    () => matchesMedia(query),
    () => false,
  )
}

const CONTRAST_MORE = "(prefers-contrast: more)"

/** True under `prefers-contrast: more`. */
function usePrefersContrastMore() {
  return useMedia(CONTRAST_MORE)
}

const BLACK: EffectRGBA = [0, 0, 0, 1]

const WHITE: EffectRGBA = [1, 1, 1, 1]

/* -------------------------------------------------------------------------------------------------
 * Hooks
 * -----------------------------------------------------------------------------------------------*/

const useIsoLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

const byComputed = new Map<string, EffectRGBA>()

/* -------------------------------------------------------------------------------------------------
 * Resolution
 * -----------------------------------------------------------------------------------------------*/

let paintCtx: CanvasRenderingContext2D | null | undefined

function painter() {
  if (paintCtx !== undefined) return paintCtx
  const canvas = document.createElement("canvas")
  canvas.width = 1
  canvas.height = 1
  paintCtx = canvas.getContext("2d", { willReadFrequently: true })
  return paintCtx
}

function paint(computed: string): EffectRGBA {
  const cached = byComputed.get(computed)
  if (cached) return cached
  const ctx = painter()
  if (!ctx) return BLACK
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = "#000"
  ctx.fillStyle = computed
  ctx.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, a = 255] = ctx.getImageData(0, 0, 1, 1).data
  const rgba: EffectRGBA = [r / 255, g / 255, b / 255, a / 255]
  if (byComputed.size > 256) byComputed.clear()
  byComputed.set(computed, rgba)
  return rgba
}

/**
 * Resolves any CSS color (`var(--chatcn-fg)`, `oklch(...)`, `currentColor`, a name) to RGBA in
 * the context of `scope`, so scoped variables and preview themes apply. Falls back to black.
 */
function resolveThemeColor(color: ThemeColorInput, scope?: Element | null): EffectRGBA {
  if (typeof color !== "string") return color
  if (typeof document === "undefined") return BLACK
  const host = scope?.isConnected ? scope : document.body
  if (!host) return BLACK
  const probe = document.createElement("span")
  probe.setAttribute("aria-hidden", "true")
  probe.style.display = "none"
  probe.style.color = color
  host.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  return paint(computed)
}

/** Relative luminance of an RGBA color, for picking the darker of two. */
function colorLuminance([r, g, b]: EffectRGBA) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function same(a: EffectRGBA, b: EffectRGBA) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]
}

/* -------------------------------------------------------------------------------------------------
 * Theme changes
 * -----------------------------------------------------------------------------------------------*/

const themeListeners = new Set<() => void>()

let teardown: (() => void) | null = null

let pending = 0

function notify() {
  if (pending) return
  // Batch: a theme switch flips several attributes at once; every effect re-resolves once.
  pending = requestAnimationFrame(() => {
    pending = 0
    for (const listener of themeListeners) listener()
  })
}

const FORCED_COLORS = "(forced-colors: active)"

function startWatching() {
  const observer = new MutationObserver(notify)
  observer.observe(document.documentElement, { attributes: true })
  if (document.body) observer.observe(document.body, { attributes: true })
  observer.observe(document.head, { childList: true })
  const media = ["(prefers-color-scheme: dark)", CONTRAST_MORE, FORCED_COLORS].map((query) =>
    subscribeMedia(query, notify),
  )
  return () => {
    observer.disconnect()
    for (const off of media) off()
    if (pending) cancelAnimationFrame(pending)
    pending = 0
  }
}

/**
 * Calls `callback` (batched to one frame) whenever the page theme may have changed. Returns the
 * unsubscribe function.
 */
function subscribeTheme(callback: () => void) {
  if (typeof document === "undefined") return () => {}
  themeListeners.add(callback)
  if (!teardown) teardown = startWatching()
  return () => {
    themeListeners.delete(callback)
    if (themeListeners.size === 0 && teardown) {
      teardown()
      teardown = null
    }
  }
}

/**
 * Ink and paper for an effect. Under `prefers-contrast: more` both snap to `--chatcn-fg` and
 * `--chatcn-bg` (whichever is nearer each one), so there are no mid tones; a transparent paper
 * stays transparent.
 */
function useEffectColors(
  { ink = "var(--chatcn-fg)", paper = "var(--chatcn-bg)" }: EffectColorsInput,
  ref?: React.RefObject<Element | null>,
): EffectColors {
  const contrastMore = usePrefersContrastMore()
  const [state, setState] = React.useState<EffectColors>(() => ({
    ink: typeof ink === "string" ? BLACK : ink,
    paper: typeof paper === "string" ? WHITE : paper,
    contrastMore,
    version: 0,
  }))
  const inkKey = typeof ink === "string" ? ink : ink.join(",")
  const paperKey = typeof paper === "string" ? paper : paper.join(",")

  useIsoLayoutEffect(() => {
    const resolve = () => {
      const scope = ref?.current ?? null
      let nextInk = resolveThemeColor(ink, scope)
      let nextPaper = resolveThemeColor(paper, scope)
      if (contrastMore) {
        const fg = resolveThemeColor("var(--chatcn-fg, CanvasText)", scope)
        const bg = resolveThemeColor("var(--chatcn-bg, Canvas)", scope)
        const fgL = colorLuminance(fg)
        const bgL = colorLuminance(bg)
        const nearest = (c: EffectRGBA) =>
          Math.abs(colorLuminance(c) - fgL) <= Math.abs(colorLuminance(c) - bgL) ? fg : bg
        const inkPure = nearest(nextInk)
        // Keep ink and paper apart even when both were nearer the same end.
        const paperPure = inkPure === fg ? bg : fg
        nextInk = inkPure
        nextPaper = nextPaper[3] === 0 ? nextPaper : paperPure
      }
      setState((prev) =>
        prev.version > 0 &&
        same(prev.ink, nextInk) &&
        same(prev.paper, nextPaper) &&
        prev.contrastMore === contrastMore
          ? prev
          : { ink: nextInk, paper: nextPaper, contrastMore, version: prev.version + 1 },
      )
    }
    resolve()
    return subscribeTheme(resolve)
  }, [inkKey, paperKey, contrastMore, ref])

  return state
}

/** One color, resolved where `ref` sits and kept in step with the theme. */
function useThemeColor(
  color: ThemeColorInput,
  ref?: React.RefObject<Element | null>,
): EffectRGBA {
  return useEffectColors({ ink: color, paper: color }, ref).ink
}

function orbFlowTarget(state: string): OrbFlow {
  return { outward: state === "speaking" ? 1 : 0, inward: state === "listening" ? 1 : 0 }
}

/* -------------------------------------------------------------------------------------------------
 * Orb canvas and direction
 * -----------------------------------------------------------------------------------------------*/

/**
 * Sizes a canvas for an orb of `px` CSS pixels at the device ratio (capped at 2, the pixel cap
 * for a tile this small), scales the context to CSS pixels and clears it. Null without 2D.
 */
function fitOrbCanvas(canvas: HTMLCanvasElement, px: number, maxDpr = 2) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  const dpr = Math.min(maxDpr, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1)
  const size = Math.max(1, Math.round(px * dpr))
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size
    canvas.height = size
  }
  ctx.setTransform(size / px, 0, 0, size / px, 0, 0)
  ctx.clearRect(0, 0, px, px)
  ctx.globalAlpha = 1
  return ctx
}

const approach = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt))

/** Packs an RGBA tuple for a canvas 2D fill without writing a color function by hand. */
function rgbaToCss([r, g, b, a]: EffectRGBA) {
  const to = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255)
  // design-lint-ignore-next-line raw-color: converts a resolved theme token for canvas 2D
  return `rgb(${to(r)} ${to(g)} ${to(b)} / ${Math.min(1, Math.max(0, a)).toFixed(3)})`
}

interface OrbDriverOptions {
  state: OrbState
  level?: ChatcnLevel
  inputLevel?: ChatcnLevel
  outputLevel?: ChatcnLevel
  simulate?: boolean
  /** Force reduced motion on or off. Defaults to the user's setting. */
  reducedMotion?: boolean
  paused?: boolean
  defaultPaused?: boolean
  onPausedChange?: (paused: boolean) => void
  /** Frame cap. Default 30. */
  fps?: number
}

interface OrbDriver {
  /** Draws the held frame again, after a color, size or renderer change. */
  redraw: () => void
  reducedMotion: boolean
  paused: boolean
  setPaused: (paused: boolean) => void
  /** True while the loop runs. */
  running: boolean
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)"

/** True under `prefers-reduced-motion: reduce`. */
function useReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => subscribeMedia(REDUCED_MOTION, onChange),
    () => matchesMedia(REDUCED_MOTION),
    () => false,
  )
}

/* -------------------------------------------------------------------------------------------------
 * useEffectMotion
 * -----------------------------------------------------------------------------------------------*/

interface UseEffectMotionOptions {
  /** Controlled pause. */
  paused?: boolean
  /** Uncontrolled initial pause. Default false. */
  defaultPaused?: boolean
  onPausedChange?: (paused: boolean) => void
  /** Set false for effects that never loop; `running` then stays false. Default true. */
  loop?: boolean
}

interface EffectMotion {
  /** True when the loop may run: motion allowed, on screen, tab visible, not paused. */
  running: boolean
  reducedMotion: boolean
  /** On screen (with a 100 px margin). */
  visible: boolean
  pageVisible: boolean
  paused: boolean
  setPaused: (paused: boolean) => void
  togglePaused: () => void
}

/** True while the tab is visible. */
function isPageVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden"
}

/** Calls back on `visibilitychange`. Returns the unsubscribe function. */
function onPageVisibility(callback: (visible: boolean) => void) {
  if (typeof document === "undefined") return () => {}
  const handler = () => callback(isPageVisible())
  document.addEventListener("visibilitychange", handler)
  return () => document.removeEventListener("visibilitychange", handler)
}

/** True while the tab is visible. */
function usePageVisible() {
  return React.useSyncExternalStore(
    (onChange) => onPageVisibility(onChange),
    isPageVisible,
    () => true,
  )
}

let intersection: IntersectionObserver | null = null

/* -------------------------------------------------------------------------------------------------
 * Visibility: one IntersectionObserver, page visibility and media queries
 * -----------------------------------------------------------------------------------------------*/

const visibilityCallbacks = new WeakMap<Element, Set<(visible: boolean) => void>>()

/**
 * Reports whether `element` is on screen (with a 100 px margin, so loops start just before they
 * scroll in). One observer serves every effect on the page. Returns the unsubscribe function.
 */
function observeVisibility(element: Element, callback: (visible: boolean) => void) {
  if (typeof IntersectionObserver === "undefined") {
    callback(true)
    return () => {}
  }
  if (!intersection) {
    intersection = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const set = visibilityCallbacks.get(entry.target)
          if (set) for (const cb of set) cb(entry.isIntersecting)
        }
      },
      { rootMargin: "100px" },
    )
  }
  let set = visibilityCallbacks.get(element)
  if (!set) {
    set = new Set()
    visibilityCallbacks.set(element, set)
    intersection.observe(element)
  }
  set.add(callback)
  return () => {
    const current = visibilityCallbacks.get(element)
    if (!current) return
    current.delete(callback)
    if (current.size === 0) {
      visibilityCallbacks.delete(element)
      intersection?.unobserve(element)
    }
  }
}

/** True while `ref` is on screen, through the shared IntersectionObserver. */
function useOnScreen(ref: React.RefObject<Element | null>) {
  const [visible, setVisible] = React.useState(false)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    return observeVisibility(el, setVisible)
  }, [ref])
  return visible
}

function useEffectMotion(
  ref: React.RefObject<Element | null>,
  {
    paused: pausedProp,
    defaultPaused = false,
    onPausedChange,
    loop = true,
  }: UseEffectMotionOptions = {},
): EffectMotion {
  const reducedMotion = useReducedMotion()
  const pageVisible = usePageVisible()
  const visible = useOnScreen(ref)
  const [inner, setInner] = React.useState(defaultPaused)
  const paused = pausedProp ?? inner
  const callback = React.useRef(onPausedChange)
  callback.current = onPausedChange

  const setPaused = React.useCallback(
    (next: boolean) => {
      if (pausedProp === undefined) setInner(next)
      callback.current?.(next)
    },
    [pausedProp],
  )
  const togglePaused = React.useCallback(() => setPaused(!paused), [paused, setPaused])

  return {
    running: loop && !reducedMotion && visible && pageVisible && !paused,
    reducedMotion,
    visible,
    pageVisible,
    paused,
    setPaused,
    togglePaused,
  }
}

interface ChatcnSpeechLevel {
  /** Current smoothed level from 0 to 1. Call it every frame. */
  getLevel: () => number
  /** `count` band levels from 0 to 1, lowest first, with two moving formant humps. */
  getBands: (count: number) => Float32Array
  setSpeaking: (speaking: boolean) => void
  isSpeaking: () => boolean
}

/* -------------------------------------------------------------------------------------------------
 * Simulated speech levels
 *
 * Demos, tests and design reviews need a voice without a microphone. A random walk reads as
 * noise; speech has syllables (about four a second), short gaps between words and a slower phrase
 * contour. This generator models those three layers so a meter driven by it looks like someone
 * talking.
 * -----------------------------------------------------------------------------------------------*/

interface ChatcnSpeechLevelOptions {
  /** Changes the rhythm, so two voices never move in lockstep. Default 1. */
  seed?: number
  /** Syllables per second. Default 4.2. */
  syllableRate?: number
  /** Peak level from 0 to 1. Default 0.8. */
  loudness?: number
  /** Level while silent, so a live meter never looks dead. Default 0.02. */
  floor?: number
}

const fract2 = (x: number) => x - Math.floor(x)

const hash = (n: number, seed: number) => fract2(Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453)

/** A speech-like level source you start and stop. Framework free; see `useChatcnSimulatedLevel`. */
export function createChatcnSpeechLevel(options: ChatcnSpeechLevelOptions = {}): ChatcnSpeechLevel {
  const { seed = 1, syllableRate = 4.2, loudness = 0.8, floor = 0.02 } = options
  let speaking = false
  let envelope = floor
  let last = 0
  let phase = 0
  let syllable = 0

  const target = (t: number) => {
    if (!speaking) return floor + 0.01 * (0.5 + 0.5 * Math.sin(t * 7.3 + seed))
    const k = Math.floor(phase)
    const u = phase - k
    let amp = 0.45 + 0.55 * hash(k, seed)
    // Roughly one slot in six is the gap between words.
    if (hash(k * 1.7 + 3, seed) < 0.17) amp *= 0.08
    const shape = u < 0.22 ? (u / 0.22) ** 0.7 : (1 - (u - 0.22) / 0.78) ** 1.5
    const contour = 0.78 + 0.22 * Math.sin(t * 0.55 + seed * 2)
    return loudness * contour * (0.12 + 0.88 * amp * shape)
  }

  const getLevel = () => {
    const now = performance.now()
    if (now - last < 8) return envelope
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60
    last = now
    const t = now / 1000
    // Syllable length jitters by up to 40 percent, so the rhythm never ticks like a clock.
    const k = Math.floor(phase)
    phase += dt * syllableRate * (0.8 + 0.4 * hash(k * 3.1, seed))
    syllable = k
    const goal = target(t)
    const rate = goal > envelope ? 28 : 9
    envelope += (goal - envelope) * (1 - Math.exp(-rate * dt))
    return envelope
  }

  const getBands = (count: number) => {
    const level = getLevel()
    const out = new Float32Array(Math.max(0, count))
    const t = performance.now() / 1000
    // Formants move per syllable: vowels change where the energy sits.
    const f1 = 0.16 + 0.1 * hash(syllable * 2.3, seed)
    const f2 = 0.42 + 0.18 * hash(syllable * 5.9 + 1, seed)
    for (let i = 0; i < count; i++) {
      const x = count === 1 ? 0.5 : i / (count - 1)
      const bump = Math.exp(-(((x - f1) / 0.14) ** 2)) + 0.75 * Math.exp(-(((x - f2) / 0.2) ** 2))
      const air = 0.18 * (1 - x)
      const flicker = 0.85 + 0.15 * Math.sin(t * 23 + i * 1.9 + seed)
      out[i] = Math.min(1, level * (bump + air) * flicker * 1.15)
    }
    return out
  }

  return {
    getLevel,
    getBands,
    setSpeaking: (next) => {
      speaking = next
    },
    isSpeaking: () => speaking,
  }
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)

/** Reads a level source. Undefined reads as silence. */
function readLevel(level: ChatcnLevel | undefined): number {
  if (level === undefined) return 0
  return clamp01(typeof level === "function" ? level() : level)
}

/** Level used for still frames, so listening and speaking still read differently. */
const ORB_STILL_LEVEL = 0.4

/** The form with the voice level applied. Only listening and speaking listen to it. */
function orbWithLevel(base: OrbForm, state: OrbState, level: number): OrbForm {
  if (state === "listening") {
    return {
      ...base,
      noise: base.noise + 0.22 * level,
      edge: base.edge + 0.025 * level,
      stir: base.stir + 1.2 * level,
      bias: base.bias + 0.1 * level,
      scale: base.scale + 0.04 * level,
    }
  }
  if (state === "speaking") {
    return {
      ...base,
      scale: base.scale + 0.1 * level,
      noise: base.noise + 0.1 * level,
      edge: base.edge + 0.02 * level,
      grain: base.grain + 0.55 * level,
      bias: base.bias + 0.1 * level,
    }
  }
  return base
}

function form(partial: Partial<OrbForm>): OrbForm {
  return {
    scale: 0.86,
    noise: 0.05,
    edge: 0.008,
    stir: 0.25,
    orbit: 0,
    turn: 0.04,
    sweep: 0,
    band: 0,
    squash: 0,
    split: 0,
    ink: 1,
    bias: 0,
    grain: 0,
    alert: 0,
    breathe: 0,
    ...partial,
  }
}

const ORB_FORMS: Record<OrbState, OrbForm> = {
  idle: form({ breathe: 0.016 }),
  connecting: form({ scale: 0.78, noise: 0.03, stir: 0.3, turn: 0.1, sweep: 2.4, band: 1 }),
  listening: form({ scale: 0.88, noise: 0.08, edge: 0.01, stir: 0.55, turn: 0.06, breathe: 0.01 }),
  thinking: form({ scale: 0.8, noise: 0.07, stir: 0.8, orbit: 1.15, turn: 0.38, breathe: 0.018 }),
  speaking: form({ scale: 0.88, noise: 0.06, edge: 0.01, stir: 0.7, turn: 0.08 }),
  interrupted: form({ scale: 0.8, noise: 0.02, edge: 0, stir: 0.1, squash: 0.2, ink: 0.85 }),
  muted: form({ scale: 0.8, noise: 0, edge: 0, stir: 0, turn: 0, ink: 0.6, bias: -0.14 }),
  error: form({
    scale: 0.8,
    noise: 0.02,
    edge: 0,
    stir: 0.05,
    turn: 0,
    split: 1,
    ink: 0.72,
    alert: 1,
  }),
}

/** Phases for still frames: the light a little off center, the band on the front. */
const ORB_STILL_PHASES: OrbPhases = { t: 1.7, light: 0, turn: 0.6, sweep: 0.5 }

/** A frame for tests and server rendering: the state's still form. */
function stillOrbFrame(state: OrbState): OrbFrame {
  const level = state === "listening" || state === "speaking" ? ORB_STILL_LEVEL : 0
  return {
    form: orbWithLevel(ORB_FORMS[state], state, level),
    phases: ORB_STILL_PHASES,
    breath: 0,
    level,
    time: 0,
  }
}

/** Still frames per state: thinking shows the light partway round, a crescent. */
function stillFrame(state: OrbState): OrbFrame {
  const frame = stillOrbFrame(state)
  if (state === "thinking") return { ...frame, phases: { ...ORB_STILL_PHASES, light: 1.05 } }
  return frame
}

/* -------------------------------------------------------------------------------------------------
 * Frame clock: one requestAnimationFrame loop for every effect, each with its own fps cap
 * -----------------------------------------------------------------------------------------------*/

interface FrameSubscriber {
  callback: (timeMs: number) => void
  interval: number
  last: number
}

const subscribers = new Set<FrameSubscriber>()

let rafId = 0

function tick(now: number) {
  rafId = 0
  for (const sub of subscribers) {
    // Small slack so a 30 fps cap on a 60 Hz display lands on every second frame, not every third.
    if (now - sub.last >= sub.interval - 2) {
      sub.last = now
      sub.callback(now)
    }
  }
  if (subscribers.size > 0) rafId = requestAnimationFrame(tick)
}

/**
 * Calls `callback(timeMs)` at most `fps` times a second from a loop shared by every effect.
 * Returns the unsubscribe function. The loop stops by itself when nothing is subscribed.
 */
function addFrameCallback(callback: (timeMs: number) => void, fps = 30) {
  const sub: FrameSubscriber = { callback, interval: 1000 / Math.max(1, fps), last: -Infinity }
  subscribers.add(sub)
  if (!rafId && typeof requestAnimationFrame !== "undefined") rafId = requestAnimationFrame(tick)
  return () => {
    subscribers.delete(sub)
    if (subscribers.size === 0 && rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  }
}

const approach2 = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt))

/** How fast the form follows a state change. Interrupted snaps; the rest settle. */
function orbEaseRate(state: OrbState) {
  return state === "interrupted" ? 16 : 5
}

const ORB_KEYS = Object.keys(ORB_FORMS.idle) as (keyof OrbForm)[]

/** Breathing period per state, in seconds. */
const ORB_BREATH: Partial<Record<OrbState, number>> = {
  idle: 4.6,
  listening: 3.4,
  thinking: 1.8,
}

function useOrbDriver(
  ref: React.RefObject<Element | null>,
  {
    state,
    level,
    inputLevel,
    outputLevel,
    simulate = false,
    reducedMotion: reducedProp,
    paused,
    defaultPaused,
    onPausedChange,
    fps = 30,
  }: OrbDriverOptions,
  draw: (frame: OrbFrame) => void,
): OrbDriver {
  const prefersReduced = useReducedMotion()
  const reducedMotion = reducedProp ?? prefersReduced
  const motion = useEffectMotion(ref, { paused, defaultPaused, onPausedChange })
  const running = !reducedMotion && motion.visible && motion.pageVisible && !motion.paused

  // Two simulated voices, made on first use, so a plain orb costs nothing extra.
  const sims = React.useRef<{ user: ChatcnSpeechLevel; agent: ChatcnSpeechLevel } | null>(null)
  if (simulate && !sims.current) {
    sims.current = {
      user: createChatcnSpeechLevel({ seed: 3 }),
      agent: createChatcnSpeechLevel({ seed: 7, loudness: 0.85 }),
    }
  }
  React.useEffect(() => {
    const s = sims.current
    if (!s) return
    s.user.setSpeaking(simulate && state === "listening")
    s.agent.setSpeaking(simulate && state === "speaking")
  }, [simulate, state])

  const sources = React.useRef({ level, inputLevel, outputLevel, state, simulate })
  sources.current = { level, inputLevel, outputLevel, state, simulate }
  const levelFor = React.useCallback(() => {
    const { level: l, inputLevel: i, outputLevel: o, state: st, simulate: sim } = sources.current
    const s = sim ? sims.current : null
    if (st === "listening") {
      const source = i ?? l
      return source === undefined && s ? s.user.getLevel() : readLevel(source)
    }
    if (st === "speaking") {
      const source = o ?? l
      return source === undefined && s ? s.agent.getLevel() : readLevel(source)
    }
    return 0
  }, [])

  const drawRef = React.useRef(draw)
  drawRef.current = draw
  const live = React.useRef<{
    form: OrbForm
    phases: OrbPhases
    level: number
    time: number
    frame: OrbFrame
  } | null>(null)
  if (!live.current) {
    const frame = stillFrame(state)
    live.current = {
      form: { ...ORB_FORMS[state] },
      phases: { ...ORB_STILL_PHASES },
      level: 0,
      time: 0,
      frame,
    }
  }

  const stateRef = React.useRef(state)
  stateRef.current = state
  const reducedRef = React.useRef(reducedMotion)
  reducedRef.current = reducedMotion

  const redraw = React.useCallback(() => {
    const st = live.current
    if (!st) return
    drawRef.current(reducedRef.current ? stillFrame(stateRef.current) : st.frame)
  }, [])

  // Reduced motion: one still per state. Paused or offscreen: the held frame.
  React.useEffect(() => {
    if (running) return
    redraw()
  }, [running, state, reducedMotion, redraw])

  React.useEffect(() => {
    if (!running) return
    let last = -1
    return addFrameCallback((now) => {
      const st = live.current
      if (!st) return
      const dt = last < 0 ? 1 / fps : Math.min(now - last, 100) / 1000
      last = now
      st.time += dt
      const current = stateRef.current
      const raw = levelFor()
      st.level = approach2(st.level, raw, raw > st.level ? 16 : 5, dt)
      const target = orbWithLevel(ORB_FORMS[current], current, st.level)
      const rate = orbEaseRate(current)
      for (const key of ORB_KEYS) st.form[key] = approach2(st.form[key], target[key], rate, dt)
      // Voice-driven fields follow the level directly; the state rate would smear syllables.
      if (current === "listening" || current === "speaking") {
        st.form.noise = approach2(st.form.noise, target.noise, 14, dt)
        st.form.grain = approach2(st.form.grain, target.grain, 14, dt)
        st.form.scale = approach2(st.form.scale, target.scale, 12, dt)
      }
      st.phases.t += st.form.stir * dt
      st.phases.light += st.form.orbit * dt
      st.phases.turn += st.form.turn * dt
      st.phases.sweep += st.form.sweep * dt
      const period = ORB_BREATH[current] ?? 4.6
      const breath = Math.sin((st.time * Math.PI * 2) / period) * st.form.breathe
      st.frame = {
        form: { ...st.form },
        phases: { ...st.phases },
        breath,
        level: st.level,
        time: st.time,
      }
      drawRef.current(st.frame)
    }, fps)
  }, [running, fps, levelFor])

  return {
    redraw,
    reducedMotion,
    paused: motion.paused,
    setPaused: motion.setPaused,
    running,
  }
}

/**
 * The shared driver from the effect orbs, drawn into a canvas 2D of `px`. Theme colors resolve
 * where the orb sits, the error state mixes in the red token, and the direction of the voice
 * (inward for the user, outward for the agent) eases so waves never flip mid ring.
 */
function useCanvasOrb({
  rootRef,
  canvasRef,
  px,
  state,
  level,
  inputLevel,
  outputLevel,
  simulate,
  reducedMotion,
  paused,
  defaultPaused,
  onPausedChange,
  ink,
  fps = 30,
  paint,
  deps = [],
}: UseCanvasOrbOptions) {
  const colors = useEffectColors({ ink, paper: "transparent" }, rootRef)
  const alert = useThemeColor("var(--chatcn-red)", rootRef)
  const latest = React.useRef({ paint, px, ink: colors.ink, alert, state })
  latest.current = { paint, px, ink: colors.ink, alert, state }
  const flow = React.useRef<OrbFlow & { time: number }>({ ...orbFlowTarget(state), time: -1 })

  const draw = React.useCallback(
    (frame: OrbFrame) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const { paint: paintFrame, px: size, ink: inkColor, alert: alertColor } = latest.current
      const ctx = fitOrbCanvas(canvas, size)
      if (!ctx) return
      const target = orbFlowTarget(latest.current.state)
      const still = frame.time === 0
      const f = flow.current
      const dt = still || f.time < 0 ? 0 : Math.max(0, Math.min(0.1, frame.time - f.time))
      if (still || f.time < 0) {
        f.outward = target.outward
        f.inward = target.inward
      } else {
        f.outward = approach(f.outward, target.outward, 5, dt)
        f.inward = approach(f.inward, target.inward, 5, dt)
      }
      f.time = frame.time
      const mix = Math.min(1, Math.max(0, frame.form.alert))
      const rgba = inkColor.map((v, i) => v + ((alertColor[i] ?? v) - v) * mix) as [
        number,
        number,
        number,
        number,
      ]
      paintFrame({
        ctx,
        px: size,
        frame,
        flow: { outward: f.outward, inward: f.inward },
        color: rgbaToCss(rgba),
        still,
        dt,
      })
    },
    [canvasRef],
  )

  const orb = useOrbDriver(
    rootRef,
    {
      state,
      level,
      inputLevel,
      outputLevel,
      simulate,
      reducedMotion,
      paused,
      defaultPaused,
      onPausedChange,
      fps,
    },
    draw,
  )

  // Theme, size or picture options changed: draw the held frame again.
  React.useEffect(() => {
    orb.redraw()
  }, [colors.version, alert, px, orb.redraw, ...deps])

  return orb
}

interface OrbShellProps extends Omit<React.ComponentProps<"div">, "children"> {
  slot: string
  rootRef: React.RefObject<HTMLDivElement | null>
  px: number
  state: OrbState
  label?: string
  renderer: string
  pauseControl: boolean
  paused: boolean
  onPausedChange: (paused: boolean) => void
  children: React.ReactNode
}

/* -------------------------------------------------------------------------------------------------
 * Types
 * -----------------------------------------------------------------------------------------------*/

export type VoiceOrbState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "muted"
  | "error"

export const voiceOrbStateLabels: Record<VoiceOrbState, string> = {
  idle: "Ready",
  connecting: "Connecting",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  interrupted: "Interrupted",
  muted: "Muted",
  error: "Disconnected",
}

type Corner = "top-start" | "top-end" | "bottom-start" | "bottom-end"

interface EffectPauseControlProps
  extends Omit<React.ComponentProps<"button">, "onClick" | "children"> {
  paused: boolean
  onPausedChange: (paused: boolean) => void
  /** Corner of the nearest positioned ancestor. Logical, so it mirrors in RTL. Default `bottom-end`. */
  corner?: Corner
  /**
   * `hover` (default) keeps the button quiet until the frame is hovered (add `group/effect` to the
   * frame) or the button has focus. It always shows on touch screens and while paused.
   * `always` keeps it on screen.
   */
  reveal?: "hover" | "always"
  /** Names the animation in the label, for example "noise field". */
  label?: string
}

interface TooltipProps {
  content: React.ReactNode
  children: React.ReactElement
  side?: "top" | "bottom" | "left" | "right"
  align?: "start" | "center" | "end"
  /** A shortcut hint shown after the label, for example `⌘C`. */
  shortcut?: React.ReactNode
}

function Tooltip({ content, children, side = "top", align = "center", shortcut }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger render={children} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner side={side} align={align} sideOffset={6} className="z-50">
          <TooltipPrimitive.Popup
            data-slot="tooltip"
            className={cn(
              "rounded-(--chatcn-radius-sm) bg-(color:--chatcn-fg) text-[0.75rem]/[1rem] text-(color:--chatcn-bg) shadow-(--chatcn-shadow-md) flex max-w-xs origin-(--transform-origin) items-center gap-2 px-2 py-1 font-medium text-pretty",
              "ease-(--chatcn-ease-out) transition-[opacity,scale] duration-125",
              "data-[ending-style]:scale-97 data-[ending-style]:opacity-0 data-[ending-style]:duration-100 data-[starting-style]:scale-97 data-[starting-style]:opacity-0",
              // Once one tooltip is open, the next appears without animation. Reduced motion keeps
              // only the fade.
              "data-[instant]:transition-none motion-reduce:transition-opacity motion-reduce:data-[ending-style]:scale-100 motion-reduce:data-[starting-style]:scale-100",
            )}
          >
            {content}
            {shortcut ? <span className="font-normal opacity-60">{shortcut}</span> : null}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

const corners: Record<Corner, string> = {
  "top-start": "top-2 start-2",
  "top-end": "top-2 end-2",
  "bottom-start": "bottom-2 start-2",
  "bottom-end": "bottom-2 end-2",
}

interface IconProps extends SVGAttributes<SVGSVGElement> {
  /** Width and height. Number means px. Default 24. */
  size?: number | string
  /** Stroke width in viewBox units (24 grid). Default 1.5. */
  strokeWidth?: number | string
  /** Keep the rendered stroke at `strokeWidth` px at any size. */
  absoluteStrokeWidth?: boolean
  /** Stroke color. Default currentColor. */
  color?: string
  /** Accessible name. Renders <title> and sets role="img"; without it the icon is aria-hidden. */
  title?: string
}

type Icon = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>

/** Shape elements an icon may contain. */
type IconElement = "path" | "circle" | "rect" | "ellipse" | "line" | "polyline" | "polygon"

/** An icon's drawing: a flat list of [element, attributes] pairs, lucide compatible. */
type IconNode = ReadonlyArray<readonly [IconElement, Readonly<Record<string, string>>]>

const toPascal = (name: string): string =>
  name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")

/**
 * Builds a React icon component from an icon node.
 * `name` is the kebab-case icon name, used for the class `chatcn-icon-<name>` and displayName.
 */
function createIcon(name: string, iconNode: IconNode): Icon {
  // biome-ignore lint/correctness/noComponentHookFactories: runs once per icon at module load
  const Component = forwardRef<SVGSVGElement, IconProps>(function ChatcnIcon(
    {
      size = 24,
      strokeWidth = 1.5,
      absoluteStrokeWidth = false,
      color = "currentColor",
      title,
      className,
      children,
      ...rest
    },
    ref,
  ) {
    const stroke = absoluteStrokeWidth
      ? (Number(strokeWidth) * 24) / Number.parseFloat(String(size))
      : strokeWidth
    const labelled = Boolean(title || rest["aria-label"] || rest["aria-labelledby"])
    return createElement(
      "svg",
      {
        ref,
        xmlns: "http://www.w3.org/2000/svg",
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: color,
        strokeWidth: stroke,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "data-slot": "icon",
        className: className
          ? `chatcn-icon chatcn-icon-${name} ${className}`
          : `chatcn-icon chatcn-icon-${name}`,
        ...(labelled ? { role: "img" } : { "aria-hidden": true }),
        ...rest,
      },
      title ? createElement("title", null, title) : null,
      ...iconNode.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs })),
      children,
    )
  })
  Component.displayName = `${toPascal(name)}Icon`
  return Component
}

const iconNode: IconNode = [
  ["path", {"d":"m9.51 5.75 7.4 4.31a2.25 2.25 0 0 1 0 3.88l-7.4 4.31a2 2 0 0 1-3.01-1.73V7.48a2 2 0 0 1 3.01-1.73"}],
]

const PlayIcon: Icon = /* @__PURE__ */ createIcon("play", iconNode)

const iconNode2: IconNode = [
  ["path", {"d":"M8.5 5v14"}],
  ["path", {"d":"M15.5 5v14"}],
]

const PauseIcon: Icon = /* @__PURE__ */ createIcon("pause", iconNode2)

/**
 * The pause and play button for any effect that loops longer than 5 s (WCAG 2.2.2). Sits in a
 * corner of the effect's frame, reachable by keyboard, with a 44 px hit area on touch screens.
 */
function EffectPauseControl({
  paused,
  onPausedChange,
  corner = "bottom-end",
  reveal = "hover",
  label = "animation",
  className,
  ...props
}: EffectPauseControlProps) {
  const text = `${paused ? "Play" : "Pause"} ${label}`
  return (
    <Tooltip content={text}>
      <button
        type="button"
        data-slot="effect-pause-control"
        data-paused={paused ? "" : undefined}
        aria-label={text}
        onClick={() => onPausedChange(!paused)}
        className={cn(
          "chatcn-focus rounded-(--chatcn-radius-sm) absolute z-10 grid size-7 place-items-center",
          "bg-(color:--chatcn-surface) text-(color:--chatcn-fg-muted) shadow-(--chatcn-shadow-sm) hover:text-(color:--chatcn-fg)",
          "ease-(--chatcn-ease-out) transition-[opacity,color,scale] duration-150",
          "active:scale-(--chatcn-press-scale-icon) active:duration-100 motion-reduce:active:scale-100",
          // A 44 px target on coarse pointers without a bigger button.
          "after:absolute after:-inset-2 after:content-[''] pointer-fine:after:inset-0",
          "[&_svg]:size-3.5",
          reveal === "hover" &&
            "opacity-0 group-hover/effect:opacity-100 focus-visible:opacity-100 data-[paused]:opacity-100 pointer-coarse:opacity-100",
          corners[corner],
          className,
        )}
        {...props}
      >
        {paused ? <PlayIcon /> : <PauseIcon />}
      </button>
    </Tooltip>
  )
}

/** The frame every effect orb shares. */
function OrbShell({
  slot,
  rootRef,
  px,
  state,
  label,
  renderer,
  pauseControl,
  paused,
  onPausedChange,
  className,
  style,
  children,
  ...props
}: OrbShellProps) {
  return (
    <div
      ref={rootRef}
      data-slot={slot}
      data-voice-state={state}
      data-renderer={renderer}
      style={{ width: px, height: px, ...style }}
      className={cn("group/effect text-(color:--chatcn-fg) relative shrink-0 select-none", className)}
      {...props}
    >
      {/* The picture has the name; the pause control sits beside it, not inside an image. */}
      <div
        role="img"
        aria-label={label ?? `Voice: ${voiceOrbStateLabels[state].toLowerCase()}`}
        className="absolute inset-0"
      >
        {children}
      </div>
      {/* Forced colors: the effect hides and a plain outline keeps the orb's place and shape. */}
      <span
        aria-hidden
        className="absolute inset-[8%] hidden rounded-full border border-current forced-colors:block"
      />
      {pauseControl ? (
        <EffectPauseControl
          paused={paused}
          onPausedChange={onPausedChange}
          label="voice orb animation"
          corner="bottom-end"
          className="end-0 bottom-0"
        />
      ) : null}
    </div>
  )
}

/**
 * The voice presence as a point cloud sphere that breathes with the user's voice and ripples
 * with the agent's. Takes the free voice orb's props, so it swaps in for `VoiceOrb`.
 */
export function ParticleOrb({
  state = "idle",
  level,
  inputLevel,
  outputLevel,
  simulate = false,
  size = "lg",
  renderer,
  reducedMotion,
  label,
  ink,
  paused,
  defaultPaused,
  onPausedChange,
  pauseControl,
  density = 1,
  ...props
}: ParticleOrbProps) {
  void renderer
  const px = orbPixels(size)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)

  const paint = React.useCallback(
    ({ ctx, px: s, frame, flow, color }: CanvasOrbPaint) =>
      paintParticleOrb(ctx, s, frame, flow, color, density),
    [density],
  )

  const orb = useCanvasOrb({
    rootRef,
    canvasRef,
    px,
    state,
    level,
    inputLevel,
    outputLevel,
    simulate,
    reducedMotion,
    paused,
    defaultPaused,
    onPausedChange,
    ink,
    paint,
    deps: [density],
  })

  return (
    <OrbShell
      slot="particle-orb"
      rootRef={rootRef}
      px={px}
      state={state}
      label={label}
      renderer="2d"
      pauseControl={pauseControl ?? px >= 120}
      paused={orb.paused}
      onPausedChange={orb.setPaused}
      {...props}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        data-slot="particle-orb-canvas"
        className="absolute inset-0 size-full forced-colors:hidden"
      />
    </OrbShell>
  )
}

export default ParticleOrb

