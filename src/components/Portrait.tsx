import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { useEffect, useId, useRef } from "react";
import { AsciiAura } from "./AsciiAura";

const spring = { stiffness: 120, damping: 20, mass: 0.8 };

/**
 * The photo stays sharp, wrapped in a halo of ASCII characters that hugs its
 * silhouette. Moving the pointer anywhere on the page
 * tilts the stack and slides the layers at different depths.
 */
export function Portrait({
  src,
  label,
  className = "",
}: {
  src: string;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const filterId = `portrait-grade-${useId().replace(/:/g, "")}`;
  const reduced = useReducedMotion() ?? false;

  // Pointer position relative to the portrait centre, roughly -1..1
  const px = useSpring(useMotionValue(0), spring);
  const py = useSpring(useMotionValue(0), spring);

  useEffect(() => {
    if (reduced) return;
    const onMove = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      px.set(clamp((e.clientX - (r.left + r.width / 2)) / (r.width * 1.5)));
      py.set(clamp((e.clientY - (r.top + r.height / 2)) / (r.height * 1.5)));
    };
    const reset = () => {
      px.set(0);
      py.set(0);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", reset);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", reset);
    };
  }, [reduced, px, py]);

  const rotateY = useTransform(px, [-1, 1], [-7, 7]);
  const rotateX = useTransform(py, [-1, 1], [6, -6]);
  // The halo drifts slightly against the photo, so it reads as "behind"
  const auraX = useTransform(px, [-1, 1], [7, -7]);
  const auraY = useTransform(py, [-1, 1], [5, -5]);
  const photoX = useTransform(px, [-1, 1], [-8, 8]);
  const photoY = useTransform(py, [-1, 1], [-6, 6]);

  // Limits a layer to the subject's silhouette (the photo has a transparent background)
  const silhouette = {
    maskImage: `url(${src})`,
    WebkitMaskImage: `url(${src})`,
    maskSize: "cover",
    WebkitMaskSize: "cover",
    maskPosition: "center",
    WebkitMaskPosition: "center",
  } as const;

  return (
    <div ref={ref} className={`relative select-none ${className}`}>
      <GradeFilter id={filterId} />
      <motion.div
        className="absolute inset-0"
        style={{ rotateX, rotateY, transformPerspective: 900 }}
      >
        {/* Extends 12% past the photo on each side (matches `bleed`) */}
        <motion.div
          aria-hidden
          className="pointer-events-none absolute -inset-[12%] [mask-image:linear-gradient(to_bottom,#000_62%,transparent_86%)]"
          style={{ x: auraX, y: auraY }}
        >
          <AsciiAura src={src} bleed={0.12} className="block size-full" />
        </motion.div>
        <motion.div
          className="absolute inset-0 [mask-image:linear-gradient(to_bottom,#000_68%,transparent_98%)]"
          style={{ x: photoX, y: photoY }}
        >
          <img
            src={src}
            alt={label}
            draggable={false}
            className="absolute inset-0 size-full object-cover"
            style={{ filter: `url(#${filterId}) saturate(1.08)` }}
          />
          {/* Cool grade in the shadows, then CRT scanlines, both inside the silhouette */}
          <div
            aria-hidden
            className="bg-accent absolute inset-0 opacity-45 mix-blend-soft-light"
            style={silhouette}
          />
          <div
            aria-hidden
            className="absolute inset-0 opacity-25 mix-blend-multiply [background-image:repeating-linear-gradient(to_bottom,transparent_0_2px,#000_2px_3px)]"
            style={silhouette}
          />
          <FaceTracker reduced={reduced} />
        </motion.div>
      </motion.div>
    </div>
  );
}

/**
 * Deepens the bright, washed-out photo (gamma + contrast) and splits the red
 * and blue channels a little apart for a subtle RGB-shift on the edges.
 */
function GradeFilter({ id }: { id: string }) {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      <filter id={id} colorInterpolationFilters="sRGB">
        <feComponentTransfer result="graded">
          <feFuncR
            type="gamma"
            amplitude="1.04"
            exponent="1.45"
            offset="-0.03"
          />
          <feFuncG
            type="gamma"
            amplitude="1.02"
            exponent="1.5"
            offset="-0.03"
          />
          <feFuncB
            type="gamma"
            amplitude="1.06"
            exponent="1.35"
            offset="-0.01"
          />
        </feComponentTransfer>
        <feColorMatrix
          in="graded"
          type="matrix"
          values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
          result="red"
        />
        <feOffset in="red" dx="-1.5" result="redShift" />
        <feColorMatrix
          in="graded"
          type="matrix"
          values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
          result="green"
        />
        <feColorMatrix
          in="graded"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
          result="blue"
        />
        <feOffset in="blue" dx="1.5" result="blueShift" />
        <feBlend in="redShift" in2="green" mode="screen" result="rg" />
        <feBlend in="rg" in2="blueShift" mode="screen" />
      </filter>
    </svg>
  );
}

/** Corner brackets locked onto the face, with a small detection readout. */
function FaceTracker({ reduced }: { reduced: boolean }) {
  const corner = "border-accent absolute size-3.5";
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute top-[23%] left-[17%] h-[41%] w-[50%]"
      initial={reduced ? false : { opacity: 0, scale: 1.25 }}
      animate={{ opacity: [0, 1, 0.4, 1], scale: 1 }}
      transition={{ delay: 1.6, duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className={`${corner} top-0 left-0 border-t border-l`} />
      <span className={`${corner} top-0 right-0 border-t border-r`} />
      <span className={`${corner} bottom-0 left-0 border-b border-l`} />
      <span className={`${corner} right-0 bottom-0 border-r border-b`} />
    </motion.div>
  );
}
