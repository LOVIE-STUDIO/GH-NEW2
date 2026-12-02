// Landing hero wordmark, drawn inline so each letter can be animated.
// Sequence (see heroLogo.module.css): B pop & wobble -> G wave -> F shine sweep.
// F is the only animation that keeps running afterwards.
// `shineOnly` skips B/G and runs just F (used by the sign-in modal logo).
import { useId } from "react";
import styles from "./heroLogo.module.css";
import { LETTERS, OUTLINE } from "../logo-animations/logoData";

const ONE_LINE_TRANSFORMS = [
  "translate(21.66,119) scale(0.14000,-0.14000)",
  "translate(108.18,119) scale(0.14000,-0.14000)",
  "translate(168.66,119) scale(0.14000,-0.14000)",
  "translate(262.21,119) scale(0.05453,-0.05453)",
  "translate(282.55,119) scale(0.05453,-0.05453)",
  "translate(309.27,119) scale(0.05453,-0.05453)",
  "translate(342.24,119) scale(0.14000,-0.14000)",
  "translate(421.62,119) scale(0.14000,-0.14000)",
  "translate(514.02,119) scale(0.14000,-0.14000)",
  "translate(590.04,119) scale(0.14000,-0.14000)",
];

export default function HeroLogo({
  className,
  shineOnly,
  label = "Dig the Past",
}: {
  className?: string;
  shineOnly?: boolean;
  label?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const clipId = `hl-clip-${uid}`;
  const gradId = `hl-grad-${uid}`;

  return (
    <svg
      className={`${styles.logo} ${shineOnly ? styles.shineOnly : ""} ${className ?? ""}`}
      viewBox="0 0 688 140"
      width={688}
      height={140}
      role="img"
      aria-label={label}
    >
      <defs>
        <clipPath id={clipId}>
          {LETTERS.map((l, i) => (
            <path key={i} transform={ONE_LINE_TRANSFORMS[i]} d={l.d} />
          ))}
        </clipPath>
        <linearGradient id={gradId} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g>
        {LETTERS.map((l, i) => (
          <g key={i} className={styles.letter} style={{ ["--i" as string]: i }}>
            <path
              transform={ONE_LINE_TRANSFORMS[i]}
              d={l.d}
              fill={OUTLINE}
              stroke={OUTLINE}
              strokeWidth={l.sw / 2}
              strokeLinejoin="round"
            />
          </g>
        ))}
      </g>

      <g>
        {LETTERS.map((l, i) => (
          <g key={i} className={styles.letter} style={{ ["--i" as string]: i }}>
            <path transform={ONE_LINE_TRANSFORMS[i]} d={l.d} fill={l.fill} />
          </g>
        ))}
      </g>

      <g clipPath={`url(#${clipId})`} aria-hidden="true">
        <rect className={styles.shineBar} x="-200" y="-30" width="140" height="500" fill={`url(#${gradId})`} />
      </g>
    </svg>
  );
}
