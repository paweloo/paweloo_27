import { useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

// Ordered far → near the silhouette edge
const RAMP = ".·:-=+*#%@";
const GLYPHS = "{}[]<>/\\=+*;:01";
const FONT_FAMILY = '"JetBrains Mono Variable", ui-monospace, monospace';

type Cell = { x: number; y: number; ch: string; alpha: number };

/**
 * A halo of accent ASCII characters around the image's silhouette (its
 * non-transparent pixels). Characters are dense at the edge and thin out with
 * distance; a few at a time flicker into code glyphs.
 *
 * The canvas is expected to extend `bleed` (fraction of the image size) past
 * the image on every side, so the halo isn't clipped at the image bounds.
 */
export function AsciiAura({
  src,
  className = "",
  style,
  bleed = 0.12,
  band = 0.16,
  fontSize = 7,
}: {
  src: string;
  className?: string;
  style?: React.CSSProperties;
  bleed?: number;
  /** Halo thickness as a fraction of the image width */
  band?: number;
  fontSize?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion() ?? false;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const accent =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--color-accent")
        .trim() || "#4d7cff";
    const cellW = fontSize * 0.62;
    const cellH = fontSize * 1.1;
    let cells: Cell[] = [];
    let width = 0;
    let timer = 0;
    let disposed = false;

    const drawCell = (cell: Cell, ch: string) => {
      ctx.clearRect(cell.x, cell.y, cellW, cellH);
      ctx.globalAlpha = cell.alpha;
      ctx.fillText(ch, cell.x, cell.y);
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      const height = rect.height;
      if (!width || !height || !img.naturalWidth) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cols = Math.floor(width / cellW);
      const rows = Math.floor(height / cellH);

      // Image box inside the canvas (the canvas bleeds past it on every side)
      const boxW = width / (1 + 2 * bleed);
      const boxH = height / (1 + 2 * bleed);
      const boxX = boxW * bleed;
      const boxY = boxH * bleed;

      // One sample per character cell, image drawn object-fit: cover into its box
      const sample = document.createElement("canvas");
      sample.width = cols;
      sample.height = rows;
      const sctx = sample.getContext("2d", { willReadFrequently: true });
      if (!sctx) return;
      const sx = cols / width;
      const sy = rows / height;
      const scale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      sctx.save();
      sctx.beginPath();
      sctx.rect(boxX * sx, boxY * sy, boxW * sx, boxH * sy);
      sctx.clip();
      sctx.drawImage(
        img,
        (boxX + (boxW - dw) / 2) * sx,
        (boxY + (boxH - dh) / 2) * sy,
        dw * sx,
        dh * sy,
      );
      sctx.restore();
      const data = sctx.getImageData(0, 0, cols, rows).data;

      // Chamfer distance transform (in px) from every cell to the silhouette
      const n = cols * rows;
      const dist = new Float32Array(n);
      for (let j = 0; j < n; j++) dist[j] = data[j * 4 + 3] > 100 ? 0 : 1e9;
      const diag = Math.hypot(cellW, cellH);
      const relax = (j: number, k: number, w: number) => {
        if (dist[k] + w < dist[j]) dist[j] = dist[k] + w;
      };
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const j = r * cols + c;
          if (c > 0) relax(j, j - 1, cellW);
          if (r > 0) {
            relax(j, j - cols, cellH);
            if (c > 0) relax(j, j - cols - 1, diag);
            if (c < cols - 1) relax(j, j - cols + 1, diag);
          }
        }
      for (let r = rows - 1; r >= 0; r--)
        for (let c = cols - 1; c >= 0; c--) {
          const j = r * cols + c;
          if (c < cols - 1) relax(j, j + 1, cellW);
          if (r < rows - 1) {
            relax(j, j + cols, cellH);
            if (c < cols - 1) relax(j, j + cols + 1, diag);
            if (c > 0) relax(j, j + cols - 1, diag);
          }
        }

      // Halo cells: outside the silhouette, within the band, thinning out with distance
      const bandPx = boxW * band;
      cells = [];
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const d = dist[r * cols + c];
          if (d === 0 || d > bandPx) continue;
          const t = 1 - d / bandPx; // 1 at the edge, 0 at the band's end
          if (Math.random() > 0.15 + 0.85 * t * t) continue;
          const jitter = (Math.random() - 0.5) * 0.25;
          const level = Math.max(0, Math.min(0.999, t + jitter));
          cells.push({
            x: c * cellW,
            y: r * cellH,
            ch: RAMP[Math.floor(level * RAMP.length)],
            alpha: 0.12 + 0.78 * t,
          });
        }

      ctx.clearRect(0, 0, width, height);
      ctx.font = `${fontSize}px ${FONT_FAMILY}`;
      ctx.textBaseline = "top";
      ctx.fillStyle = accent;
      for (const cell of cells) drawCell(cell, cell.ch);
    };

    // Flicker: swap a handful of cells to glyphs, restore them shortly after
    const flicker = () => {
      if (disposed || !cells.length) return;
      const picked = Array.from(
        { length: 12 },
        () => cells[(Math.random() * cells.length) | 0],
      );
      for (const cell of picked)
        drawCell(cell, GLYPHS[(Math.random() * GLYPHS.length) | 0]);
      window.setTimeout(() => {
        if (disposed) return;
        for (const cell of picked) drawCell(cell, cell.ch);
      }, 180);
      timer = window.setTimeout(flicker, 120);
    };

    const img = new Image();
    img.onload = () => {
      document.fonts
        .load(`10px ${FONT_FAMILY}`)
        .catch(() => undefined)
        .finally(() => {
          if (disposed) return;
          build();
          if (!reduced) flicker();
        });
    };
    img.src = src;

    let resizeTimer = 0;
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (Math.abs(canvas.getBoundingClientRect().width - width) > 1) build();
      }, 120);
    });
    observer.observe(canvas);

    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(resizeTimer);
      observer.disconnect();
    };
  }, [src, reduced, fontSize, bleed, band]);

  return (
    <canvas ref={canvasRef} aria-hidden className={className} style={style} />
  );
}
