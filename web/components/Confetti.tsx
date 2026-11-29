"use client";

import { useEffect, useRef, useState } from "react";

/** Where a burst starts, in viewport pixels. */
export interface BurstOrigin {
  x: number;
  y: number;
}

/** The centre of the element matching `selector`, or null if it isn't on the page. */
export function burstOrigin(selector: string): BurstOrigin | null {
  const r = document.querySelector(selector)?.getBoundingClientRect();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

const COUNT = 110;
const SAMPLES = 32;
const GRAVITY = 1300; // px/s²
// Gold-led, from the brand palette (gold-500, gold-400, gain, green-900).
const COLORS = ["#e8b33f", "#f2c75c", "#16794a", "#e8b33f", "#12372a", "#f2c75c"];
const SHAPES = [
  { w: 8, h: 15, radius: "1px" }, // strip
  { w: 10, h: 10, radius: "2px" }, // square
  { w: 9, h: 9, radius: "50%" }, // dot
  { w: 8, h: 15, radius: "1px" },
  { w: 5, h: 23, radius: "2px" }, // streamer
];

interface Piece {
  w: number;
  h: number;
  radius: string;
  color: string;
  delay: number;
  frames: Keyframe[];
  duration: number;
}

/** A small seeded generator (mulberry32), so every burst has the same, tuned shape. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Paper thrown from a point: a fast launch that air drag slows, then a swaying,
 * flipping fall. The path is sampled up front into transform and opacity
 * keyframes, so the browser can run it off the main thread.
 */
function makePieces(): Piece[] {
  const rand = seeded(20261129);
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  return Array.from({ length: COUNT }, (_, i) => {
    const shape = SHAPES[i % SHAPES.length]!;
    // Mostly upwards, fanning out past horizontal on both sides.
    const angle = -Math.PI / 2 + between(-0.58, 0.58) * Math.PI;
    const speed = between(550, 2000);
    const vx = Math.cos(angle) * speed * 0.75;
    const vy = Math.sin(angle) * speed;
    const drag = between(3.1, 4.3);
    const terminal = GRAVITY / drag;
    const x0 = between(-50, 50);
    const y0 = between(-24, 12);
    const sway = between(5, 18);
    const swayRate = between(1, 2.2) * 2 * Math.PI;
    const phase = between(0, 2 * Math.PI);
    const tilt = between(0, 360);
    const spin = between(-420, 420);
    const flip = between(260, 720);
    const duration = between(1900, 2500);

    const frames = Array.from({ length: SAMPLES + 1 }, (_, j): Keyframe => {
      const progress = j / SAMPLES;
      const t = (progress * duration) / 1000;
      const eased = (1 - Math.exp(-drag * t)) / drag;
      const x = x0 + vx * eased + sway * Math.sin(swayRate * t + phase) * Math.min(1, t * 1.5);
      const y = y0 + (vy - terminal) * eased + terminal * t;
      const scale = Math.min(1, 0.5 + t * 7);
      return {
        offset: progress,
        opacity: progress < 0.65 ? 1 : (1 - progress) / 0.35,
        transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${(tilt + spin * t).toFixed(1)}deg) rotateX(${(flip * t).toFixed(1)}deg) scale(${scale.toFixed(2)})`,
      };
    });

    return {
      w: shape.w,
      h: shape.h,
      radius: shape.radius,
      color: COLORS[i % COLORS.length]!,
      delay: between(0, 90),
      duration,
      frames,
    };
  });
}

/**
 * A one-off gold and green burst. Purely decorative: hidden from assistive tech,
 * ignores the pointer, takes no space, and calls `onDone` when the last piece
 * has faded so the caller can remove it. Don't render it under reduced motion.
 */
export function Confetti({ origin, onDone }: { origin: BurstOrigin; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pieces] = useState(makePieces);
  // Keep the latest callback without restarting the burst.
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const els = ref.current?.children;
    if (!els) return;
    let live = true;
    const running = pieces.map((p, i) =>
      els[i]!.animate(p.frames, { duration: p.duration, delay: p.delay, fill: "both", easing: "linear" }),
    );
    Promise.all(running.map((a) => a.finished)).then(
      () => live && done.current(),
      () => undefined, // cancelled on unmount
    );
    return () => {
      live = false;
      for (const a of running) a.cancel();
    };
  }, [pieces]);

  return (
    <div className="confetti" aria-hidden="true" ref={ref}>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="confetti__piece"
          style={{
            left: origin.x - p.w / 2,
            top: origin.y - p.h / 2,
            width: p.w,
            height: p.h,
            borderRadius: p.radius,
            background: p.color,
          }}
        />
      ))}
    </div>
  );
}
