import { useEffect, useRef, useState } from "react";
import { MAP, N, ROUTES } from "./cambodia-freight-data.js";

const project = (longitude, latitude, ox, oy, scale) => [
  ox + (longitude - 102.3) * scale * 0.978,
  oy + (14.72 - latitude) * scale
];

function pointAt(path, distance) {
  let index = 1;
  while (index < path.lengths.length - 1 && path.lengths[index] < distance) index += 1;
  const previous = path.lengths[index - 1];
  const fraction = (distance - previous) / (path.lengths[index] - previous || 1);
  const start = path.points[index - 1];
  const end = path.points[index];
  return [start[0] + (end[0] - start[0]) * fraction, start[1] + (end[1] - start[1]) * fraction];
}

function strokePath(context, path) {
  context.beginPath();
  context.moveTo(...path.points[0]);
  for (let index = 1; index < path.points.length; index += 1) context.lineTo(...path.points[index]);
  context.stroke();
}

function drawTruck(context, path, distance, returning, rgb, scale) {
  const before = pointAt(path, Math.max(0, distance - 4));
  const after = pointAt(path, Math.min(path.length, distance + 4));
  const position = pointAt(path, distance);
  context.save();
  context.globalCompositeOperation = "source-over";
  context.translate(...position);
  context.rotate(Math.atan2(after[1] - before[1], after[0] - before[0]) + (returning ? Math.PI : 0));
  context.scale(scale, scale);
  context.translate(3, 0);
  context.fillStyle = "#02070d";
  for (const x of [-18, -12, 5]) for (const y of [-8, 6]) context.fillRect(x, y, 4, 2);
  context.fillStyle = "#e8eef2";
  context.beginPath();
  context.roundRect(-20, -7, 22, 14, 2);
  context.fill();
  context.save();
  context.translate(-9, 0);
  context.rotate(Math.cos(Math.atan2(after[1] - before[1], after[0] - before[0]) + (returning ? Math.PI : 0)) < 0 ? Math.PI : 0);
  context.fillStyle = "#0c2033";
  context.font = "900 10px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("NM", 0, 0.5);
  context.restore();
  context.fillStyle = "#9fb2bd";
  for (const x of [-14, -8, -2]) context.fillRect(x, -7, 1, 14);
  context.fillStyle = `rgb(${rgb})`;
  context.beginPath();
  context.roundRect(4, -6, 9, 12, 3);
  context.fill();
  context.fillStyle = "#0c2033";
  context.fillRect(9, -4.5, 2.5, 9);
  context.fillStyle = "#fffbe8";
  context.fillRect(12, -5, 1.5, 3);
  context.fillRect(12, 2, 1.5, 3);
  context.fillStyle = "#ff5a5a";
  context.fillRect(-20, -6, 1.5, 3);
  context.fillRect(-20, 3, 1.5, 3);
  context.restore();
}

export default function CambodiaBackground({ intensity = 1 }) {
  const canvasRef = useRef(null);
  const [sloganIndex, setSloganIndex] = useState(0);
  const slogans = ["Every province, one road", "Your cargo, our promise", "We keep Cambodia moving"];

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = window.setInterval(() => setSloganIndex((index) => (index + 1) % slogans.length), 4500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!context) return undefined;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let scale = 1;
    let offsetX = 0;
    let offsetY = 0;
    let paths = [];
    let lastTime = 0;
    let frameId = 0;
    const trucks = ROUTES.map((route, index) => ({ route: index, progress: (index * 0.618) % 1, returning: index % 3 === 2 }));
    const projectPoint = ([longitude, latitude]) => project(longitude, latitude, offsetX, offsetY, scale);

    function build() {
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * pixelRatio;
      canvas.height = height * pixelRatio;
      scale = Math.min(width * 0.9 / 5.25, height * (width < 900 ? 0.62 : 0.67) / 4.35);
      offsetX = (width - 5.25 * scale) / 2;
      offsetY = (height - 4.35 * scale) / 2 + height * (width < 900 ? 0.08 : 0.115);

      const map = new Path2D();
      for (const ring of MAP) {
        ring.forEach((coordinate, index) => map[index ? "lineTo" : "moveTo"](...projectPoint(coordinate)));
        map.closePath();
      }

      const background = document.createElement("canvas");
      background.width = width * pixelRatio;
      background.height = height * pixelRatio;
      const base = background.getContext("2d");
      base.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      base.fillStyle = "#07111f";
      base.fillRect(0, 0, width, height);
      base.shadowColor = "#2f8f9d";
      base.shadowBlur = 40;
      base.fillStyle = "#0c2033";
      base.fill(map);
      base.shadowBlur = 0;
      base.save();
      base.clip(map);
      base.fillStyle = "#7fd6d028";
      for (let x = 0; x < width; x += 13) for (let y = 0; y < height; y += 13) base.fillRect(x, y, 1.4, 1.4);
      base.restore();
      base.strokeStyle = "#4f9ea3";
      base.lineWidth = 1.2;
      base.stroke(map);

      paths = ROUTES.map((ids) => {
        const coordinates = ids.map((id) => projectPoint(N[id]));
        const points = [];
        for (let index = 0; index < coordinates.length - 1; index += 1) {
          const previous = coordinates[Math.max(index - 1, 0)];
          const start = coordinates[index];
          const end = coordinates[index + 1];
          const next = coordinates[Math.min(index + 2, coordinates.length - 1)];
          for (let t = 0; t < 1; t += 1 / 30) {
            points.push([0, 1].map((axis) => 0.5 * (2 * start[axis]
              + (end[axis] - previous[axis]) * t
              + (2 * previous[axis] - 5 * start[axis] + 4 * end[axis] - next[axis]) * t * t
              + (3 * start[axis] - previous[axis] - 3 * end[axis] + next[axis]) * t * t * t)));
          }
        }
        points.push(coordinates.at(-1));
        const lengths = [0];
        for (let index = 1; index < points.length; index += 1) {
          lengths[index] = lengths[index - 1] + Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]);
        }
        return { ids, points, lengths, length: lengths.at(-1) };
      });

      base.lineCap = "round";
      base.strokeStyle = "#6fb9c038";
      base.lineWidth = 2;
      paths.forEach((path) => strokePath(base, path));
      return background;
    }

    let background = build();
    function draw(time) {
      const delta = Math.min((time - lastTime) / 1000, 0.05);
      lastTime = time;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.drawImage(background, 0, 0, width, height);
      context.globalCompositeOperation = "lighter";
      for (const truck of trucks) {
        const path = paths[truck.route];
        if (!reducedMotion) truck.progress += delta * scale * 0.22 / path.length;
        if (truck.progress > 1) {
          truck.progress = -0.08;
          truck.returning = !truck.returning;
        }
        const progress = Math.max(0, truck.progress);
        const distance = (truck.returning ? 1 - progress : progress) * path.length;
        const direction = truck.returning ? 1 : -1;
        const fade = Math.min(1, progress * 12, (1 - progress) * 12);
        const rgb = truck.returning ? "80,230,210" : "255,184,77";
        for (let segment = 0; segment < 14; segment += 1) {
          const from = Math.max(0, Math.min(path.length, distance + direction * segment * 4));
          const to = Math.max(0, Math.min(path.length, distance + direction * (segment + 1) * 4));
          context.strokeStyle = `rgba(${rgb},${(1 - segment / 14) * 0.8 * fade * intensity})`;
          context.lineWidth = 4 - segment * 0.2;
          context.beginPath();
          context.moveTo(...pointAt(path, from));
          context.lineTo(...pointAt(path, to));
          context.stroke();
        }
        drawTruck(context, path, distance, truck.returning, rgb, Math.max(0.8, Math.min(1.35, scale / 170)));
      }
      context.globalCompositeOperation = "source-over";
      const hub = projectPoint(N.PP);
      const pulse = reducedMotion ? 0 : (time / 2600) % 1;
      context.strokeStyle = `rgba(255,184,77,${0.6 * (1 - pulse)})`;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(...hub, 8 + pulse * scale * 0.3, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = "#ffb84d";
      context.beginPath();
      context.arc(...hub, 7, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#07111f";
      context.beginPath();
      context.arc(...hub, 3, 0, Math.PI * 2);
      context.fill();

      for (const id of Object.keys(N)) {
        if (id === "PP" || !N[id][2]) continue;
        const position = projectPoint(N[id]);
        context.fillStyle = "#9ee8df";
        context.beginPath();
        context.arc(...position, 3, 0, Math.PI * 2);
        context.fill();
        let side = N[id][3] || 1;
        context.font = `600 ${scale < 130 ? 10 : 14}px system-ui, sans-serif`;
        if (side < 0 && position[0] - context.measureText(N[id][2]).width - 11 < 8) side = 1;
        const labelX = position[0] + side * 11;
        const labelY = position[1] + (id === "KD" ? 5 : 0);
        context.textBaseline = "middle";
        context.textAlign = side > 0 ? "left" : "right";
        context.lineWidth = 4;
        context.lineJoin = "round";
        context.strokeStyle = "#07111fdd";
        context.strokeText(N[id][2], labelX, labelY);
        context.fillStyle = "#d5e8ee";
        context.fillText(N[id][2], labelX, labelY);
      }
      if (!reducedMotion) frameId = requestAnimationFrame(draw);
    }

    draw(0);
    if (!reducedMotion) frameId = requestAnimationFrame(draw);
    function resize() {
      background = build();
      draw(0);
    }
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
    };
  }, [intensity]);

  return <div aria-hidden="true" className="login-background pointer-events-none z-0 overflow-hidden bg-[#07111f]">
    <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    <div className="absolute left-1/2 top-[max(1.5vh,env(safe-area-inset-top))] flex -translate-x-1/2 flex-col items-center">
      <svg className="h-[clamp(46px,10vh,90px)] w-auto drop-shadow-[0_0_10px_#ffb84d55]" viewBox="0 0 128 66" fill="none">
        <g stroke="#50e6d2" strokeWidth="4" strokeLinecap="round"><path d="M4 16h16M9 27h11M2 38h18" /></g>
        <path fill="#ffb84d" d="M31 6h55q4 0 4 4v36H24Z" />
        <text x="58" y="37" textAnchor="middle" fontFamily="Arial Black,system-ui,sans-serif" fontWeight="900" fontStyle="italic" fontSize="29" fill="#07111f">NM</text>
        <path fill="#eaf6f8" d="M94 18h14q3 0 5 3l10 14v11H94Z" />
        <path fill="#07111f" d="M99 23h9l7 10H99Z" />
        <g fill="#07111f" stroke="#eaf6f8" strokeWidth="3.5"><circle cx="39" cy="48" r="8"/><circle cx="75" cy="48" r="8"/><circle cx="109" cy="48" r="8"/></g>
        <path d="M8 62q56-6 116 0" stroke="#50e6d2" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <div className="mt-1 text-center">
        <h1 className="whitespace-nowrap font-[Arial_Narrow,system-ui,sans-serif] text-[clamp(24px,5.5vw,48px)] font-extrabold italic tracking-[0.08em] text-[#eaf6f8] [text-shadow:0_0_18px_#2f8f9d]">
          {[..."NM LOGISTIC"].map((letter, index) => <span key={`${letter}-${index}`} className="freight-letter inline-block" style={{ animationDelay: `${index * 0.07}s,${1.2 + index * 0.12}s` }}>{letter === " " ? "\u00a0" : letter}</span>)}
        </h1>
        <p key={sloganIndex} className="freight-slogan mt-2 text-[clamp(14px,2.4vw,22px)] font-semibold tracking-wide text-[#ffd98a]">{slogans[sloganIndex]}</p>
        <div className="freight-road mt-1 h-0.5 w-full bg-[repeating-linear-gradient(90deg,#6fb9c0_0_12px,transparent_12px_20px)]" />
      </div>
    </div>
    <style>{`@keyframes freight-letter-in{from{opacity:0;transform:translateX(-1.2em) skewX(-20deg)}}@keyframes freight-letter-shine{0%,30%,100%{color:#eaf6f8}15%{color:#ffb84d;text-shadow:0 0 24px #ffb84d}}@keyframes freight-slogan-in{0%{clip-path:inset(0 100% 0 0)}30%,100%{clip-path:inset(0)}}@keyframes freight-road{to{background-position:-20px 0}}.freight-letter{animation:freight-letter-in .7s cubic-bezier(.2,.8,.2,1) both,freight-letter-shine 5s ease-in-out infinite}.freight-slogan{animation:freight-slogan-in 4.5s linear infinite}.freight-road{background-image:repeating-linear-gradient(90deg,#6fb9c0 0 12px,transparent 12px 20px);animation:freight-road .5s linear infinite}.freight-letter:nth-child(n){animation-delay:0s,1.2s}@media(prefers-reduced-motion:reduce){.freight-letter,.freight-slogan,.freight-road{animation:none!important}}`}</style>
  </div>;
}
