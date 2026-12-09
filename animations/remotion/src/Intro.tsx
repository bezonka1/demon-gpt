import React, { useLayoutEffect, useRef } from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
// @ts-expect-error shared untyped sprite, also used by the web app
import Demon from "../../../static/demon/demon.js";

const SIZE = 476; // 14 canvas px per sprite pixel keeps edges crisp
const TITLE = "DEMON GPT";

export const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const ref = useRef<HTMLCanvasElement>(null);
  const state = frame < 44 ? "greet" : frame < 52 ? "error" : "done";

  useLayoutEffect(() => {
    Demon.draw(ref.current!.getContext("2d"), { state, t: frame / fps, size: SIZE });
  }, [frame, fps, state]);

  const rise = spring({ frame: frame - 8, fps, config: { damping: 12, stiffness: 90 } });
  const glow = interpolate(frame, [0, 45, 52, 90], [0, 0.35, 0.8, 0.4], { extrapolateRight: "clamp" });
  const letters = Math.floor(interpolate(frame, [52, 72], [0, TITLE.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const fade = interpolate(frame, [durationInFrames - 14, durationInFrames - 1], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ background: "#0a0a0a", alignItems: "center", justifyContent: "center" }}>
      <AbsoluteFill style={{ opacity: fade }}>
        <AbsoluteFill style={{ opacity: glow, background: "radial-gradient(circle at 50% 42%, #dc2626 0%, #7f1d1d 24%, transparent 58%)" }} />
        <AbsoluteFill style={{ alignItems: "center", paddingTop: 42 }}>
          <canvas
            ref={ref}
            width={SIZE}
            height={SIZE}
            style={{ imageRendering: "pixelated", opacity: rise, transform: `translateY(${(1 - rise) * 180}px)` }}
          />
          <div style={{ height: 110, marginTop: 14, fontFamily: "monospace", fontSize: 88, fontWeight: 800, letterSpacing: 16, color: "#f5f5f5", whiteSpace: "pre" }}>
            {TITLE.slice(0, Math.min(letters, 6))}
            <span style={{ color: "#dc2626" }}>{TITLE.slice(6, Math.max(letters, 6))}</span>
          </div>
        </AbsoluteFill>
        <AbsoluteFill style={{ background: "repeating-linear-gradient(0deg, rgba(0,0,0,.28) 0 2px, transparent 2px 5px)" }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
