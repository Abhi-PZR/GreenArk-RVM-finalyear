import { useId } from "react";
export type Kind = "plastic" | "metal" | "other" | "rank" | "coin";
export function Item({ kind, size = 70 }: { kind: Kind; size?: number }) {
  const id = useId().replace(/:/g, "");
  const colors = {
    plastic: ["#1686da", "#8bddff", "#c8f4ff", "#39baff", "#1679db"],
    metal: ["#bf3b18", "#ff7b41", "#ffab67", "#ff6431", "#ca3817"],
    other: ["#7760ca", "#aa8df7", "#dacbff", "#af94ff", "#7450df"],
    rank: ["#d97909", "#ffb019", "#ffeb86", "#ffbe22", "#ec8204"],
    coin: ["#d97909", "#ffb019", "#ffeb86", "#ffbe22", "#ec8204"],
  }[kind];
  const fill = "url(#" + id + ")",
    rim = "url(#r" + id + ")";
  return (
    <svg
      className={"item " + kind}
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 80 80"
    >
      <defs>
        {[
          [...colors],
          ["#7393a4", "#d7e6ec", "#fcffff", "#dae4e9", "#768a99"],
        ].map((c, i) => (
          <linearGradient key={i} id={(i ? "r" : "") + id}>
            {c.map((x, j) => (
              <stop key={j} offset={j / 4} stopColor={x} />
            ))}
          </linearGradient>
        ))}
      </defs>
      {kind === "plastic" ? (
        <g transform="rotate(19 40 40)">
          <path
            fill={fill}
            stroke="#309ced"
            strokeWidth=".8"
            d="M32 13h16v6q0 3 6 7t1 12q3 4 0 9t0 9q4 5 1 8 2 10-9 9l-7-2-7 2q-11 0-9-9-3-4 1-8 3-4 0-9t0-9q-5-8 1-12t6-7Z"
          />
          <rect fill="#0964c3" x="30" y="5" rx="3" width="20" height="10" />
          <path
            d="M31 8h17m-18 9h20"
            stroke="#029eff"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path fill="#0f83eb" d="M24 37q16 3 32 0v16q-16 3-32 0Z" />
          <path fill="#e2fbff" d="M40 40q10 11 0 12-10-1 0-12" />
          <path
            d="M36 22l-6 8m0 4v2m0 22v7"
            stroke="white"
            strokeOpacity=".7"
            strokeLinecap="round"
            strokeWidth="3"
          />
          <path
            d="M24 62q16 3 32 0M24 56q16 3 32 0"
            fill="none"
            stroke="#117ad8"
            opacity=".55"
            strokeWidth="2"
          />
        </g>
      ) : kind === "metal" ? (
        <g transform="rotate(-15 40 40)">
          <path fill={rim} d="M22 14H58L62 22V60L57 69Q40 75 23 69L18 60V22Z" />
          <rect fill={fill} x="18" y="17" width="44" height="48" rx="6" />
          <path
            fill="#fff"
            opacity=".89"
            d="M18 46C35 45 45 30 62 32V39C48 37 30 60 18 56Z"
          />
          <path
            d="M24 23v14m0 20v3"
            stroke="#ffe8c0"
            opacity=".65"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <ellipse cx="40" cy="14" fill={rim} rx="19" ry="5" />
          <ellipse cx="40" cy="14" fill="#788d92" rx="16" ry="3" />
          <ellipse cx="36" cy="14" fill="#e7eef5" rx="7" ry="2" />
        </g>
      ) : kind === "other" ? (
        <g transform="rotate(10 40 40)">
          <path
            fill={fill}
            d="M33 24l-6-12q-1-5 7-2l7 3 10-5q6-2 4 5L47 25q35 33 14 42-7 5-22 3-17 2-25-5Q1 54 33 24"
          />
          <path
            d="M32 25h16m-2 0 12 5"
            stroke="#5435a3"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M32 34Q18 48 22 55"
            fill="none"
            stroke="#edeaff"
            opacity=".65"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M48 35q14 24-1 32 23-2 1-32" fill="#7443d7" />
        </g>
      ) : kind === "rank" ? (
        <g>
          <path
            d="M24 21H9q0 24 22 24m25-24h14q0 24-21 24"
            fill="none"
            stroke="#efa117"
            strokeWidth="6"
            strokeLinejoin="round"
          />
          <path d="M35 45v13l-9 6h28l-9-6V45Z" fill={fill} />
          <path d="M19 14h42q-1 36-21 36T19 14" fill={fill} />
          <rect x="16" y="10" width="48" height="7" rx="3" fill={fill} />
          <path
            d="M40 21l3.6 7 7.4 1-5.5 5 1.5 8-7-4-7 4 1.5-8-5.5-5 7.4-1Z"
            fill="#e18306"
          />
          <rect x="22" y="62" rx="3" width="36" height="10" fill="#915323" />
          <rect x="30" y="64" rx="1" width="20" height="5" fill="#ffe48c" />
        </g>
      ) : (
        <g transform="rotate(18 40 40)">
          <ellipse cx="41" cy="42" rx="33" ry="36" fill="#d98900" />
          <ellipse cx="38" cy="38" rx="33" ry="36" fill={fill} />
          <ellipse
            cx="38"
            cy="38"
            rx="26"
            ry="29"
            stroke="#cf7900"
            strokeWidth="2"
            fill="#ffb821"
          />
          <path d="M23 49Q14 25 53 19q3 34-25 33L46 29Z" fill="#fff1a0" />
        </g>
      )}
    </svg>
  );
}
export function Landscape() {
  return (
    <svg className="scene" viewBox="0 0 760 285" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="hill" x2=".1" y2="1">
          <stop stopColor="#68be78" />
          <stop offset="1" stopColor="#107857" />
        </linearGradient>
        <linearGradient id="side">
          <stop stopColor="#80b3a2" />
          <stop offset="1" stopColor="#cef2da" />
        </linearGradient>
        <linearGradient id="body" x2="1" y2=".5">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#dbf3ea" />
        </linearGradient>
        <linearGradient id="leaf" x2=".55" y2=".9">
          <stop stopColor="#bdef60" />
          <stop offset="1" stopColor="#29a65e" />
        </linearGradient>
        <linearGradient id="green" x2="1" y2="1">
          <stop stopColor="#25b977" />
          <stop offset="1" stopColor="#006e53" />
        </linearGradient>
        <linearGradient id="shadow">
          <stop stopColor="#002e29" />
          <stop offset="1" stopColor="#005445" />
        </linearGradient>
        <path
          id="star"
          d="M0-12Q1-1 10 0Q1 1 0 12Q-1 1-10 0Q-1-1 0-12"
          fill="#e0ff9e"
        />
        <g id="plant">
          <path d="M0 0Q-30-38-8-76Q19-51 0 0" fill="url(#leaf)" />
          <path d="M0 0L-5-55" stroke="#219657" strokeWidth="1.4" />
        </g>
      </defs>
      <circle cx="510" cy="151" r="193" fill="#a2ffbd" opacity=".057" />
      <circle cx="510" cy="151" r="149" fill="#a2ffbd" opacity=".07" />
      <path
        d="M0 285Q155 260 276 195T520 179Q632 163 760 84V285"
        fill="#5bd69b"
        opacity=".19"
      />
      <path
        d="M0 285Q185 266 243 236T454 198T760 144V285"
        fill="url(#hill)"
        opacity=".7"
      />
      <path d="M185 285Q455 210 580 224Q666 172 760 191V285" fill="#0e7257" />
      <path d="M314 285Q477 247 580 258Q662 216 760 220V285" fill="#065b46" />
      <path
        d="M130 202C215 74 391 129 513 60S683 54 678 108Q671 182 537 193"
        stroke="#befcd3"
        opacity=".52"
        strokeDasharray="5 7"
        strokeWidth="1.3"
      />
      <use href="#star" x="233" y="94" />
      <use href="#star" x="603" y="43" />
      <use href="#star" x="706" y="153" />
      <use href="#star" transform="translate(381 150) scale(.68)" />
      <use href="#star" transform="translate(342 43) scale(.55)" />
      <g opacity=".6" fill="#a8f9a9">
        <circle cx="313" cy="131" r="3" />
        <circle cx="397" cy="54" r="3" />
        <circle cx="706" cy="66" r="3" />
        <circle cx="619" cy="173" r="2.5" />
        <circle cx="205" cy="164" r="2.4" />
      </g>
      <g transform="translate(594 241)">
        <use href="#plant" transform="rotate(32) scale(1.5)" />
        <use href="#plant" transform="rotate(68) scale(1.3)" />
        <use href="#plant" transform="rotate(85) scale(.85)" />
        <use href="#plant" transform="rotate(5) scale(1.1)" />
      </g>
      <g transform="translate(407 233)">
        <use href="#plant" transform="rotate(-38) scale(1.4)" />
        <use href="#plant" transform="rotate(-66) scale(1.1)" />
        <use href="#plant" transform="rotate(-12)" />
      </g>
      <ellipse cx="501" cy="254" rx="189" ry="15" fill="#003f30" opacity=".6" />
      <g transform="translate(405 23)">
        <path d="M3 207L135 218 184 198V220L136 239 3 226Z" fill="#003b31" />
        <path
          d="M131 11L180 1Q191 0 191 11V208Q191 215 184 217L135 234Z"
          fill="url(#side)"
        />
        <path d="M4 17L54 0 181 1 133 16Z" fill="#fff" />
        <path
          d="M0 27Q0 14 12 14H127Q141 14 141 28V224Q141 237 129 235L10 225Q0 224 0 214Z"
          fill="url(#body)"
        />
        <path
          d="M0 122L141 129V225Q141 236 130 235L10 225Q0 224 0 214Z"
          fill="url(#green)"
        />
        <path
          d="M141 129L191 114V210Q191 216 184 218L136 234Q141 231 141 225Z"
          fill="#00644a"
        />
        <g transform="matrix(1 .045 0 1 0 0)">
          <rect x="12" y="32" width="117" height="76" rx="12" fill="#acd2c3" />
          <rect
            x="13"
            y="34"
            width="115"
            height="74"
            rx="11"
            fill="url(#shadow)"
          />
          <circle cx="51" cy="70" r="30" fill="#31856e" />
          <circle
            cx="51"
            cy="70"
            r="26"
            fill="#092e2c"
            stroke="#7cdea2"
            strokeWidth="2.5"
          />
          <circle cx="54" cy="74" r="22" fill="#061f20" />
          <rect x="89" y="51" width="29" height="24" rx="4" fill="#b3edca" />
          <path
            d="M95 63h8m-3-4 4 4-4 4m7-8h5v8h-5"
            stroke="#16835e"
            strokeWidth="2"
          />
          <rect x="91" y="82" width="24" height="4" rx="2" fill="#0c201f" />
          <circle cx="112" cy="93" r="2" fill="#aaff6e" />
          <g
            transform="translate(70 165) scale(.87)"
            stroke="#edfff2"
            strokeWidth="8"
            strokeLinejoin="round"
          >
            {[0, 120, 240].map((d) => (
              <g key={d} transform={"rotate(" + d + ")"}>
                <path d="M-20-10L-8-31Q-3-40 3-30L13-13" />
                <path d="M1-15L15-10 19-25" strokeWidth="5" fill="#edfff2" />
              </g>
            ))}
          </g>
          <rect x="41" y="207" width="58" height="6" rx="3" fill="#004d40" />
        </g>
        <path
          d="M155 168l22-7m-22 13 22-7m-22 13 22-7m-22 13 22-7"
          stroke="#003e31"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path d="M165 73q-12-20 13-40 5 28-11 42l7-28Z" fill="#01885e" />
      </g>
      <g transform="translate(356 239)">
        <use href="#plant" transform="rotate(-68) scale(.9)" />
        <use href="#plant" transform="rotate(-25) scale(.72)" />
        <use href="#plant" transform="rotate(49) scale(.8)" />
      </g>
      <g transform="translate(741 290)">
        <use href="#plant" transform="rotate(-63) scale(1.6)" />
        <use href="#plant" transform="rotate(-33) scale(1.2)" />
        <use href="#plant" transform="rotate(14) scale(1.6)" />
      </g>
      <g transform="translate(296 94) rotate(18)" className="float">
        <ItemSvg kind="plastic" size={100} />
      </g>
      <g transform="translate(656 104) rotate(33)" className="float slow">
        <ItemSvg kind="metal" size={78} />
      </g>
      <g transform="translate(235 174) rotate(-35)" className="float slow">
        <ItemSvg kind="coin" size={47} />
      </g>
      <g transform="translate(613 231) rotate(9)">
        <ItemSvg kind="coin" size={59} />
      </g>
    </svg>
  );
}
function ItemSvg({ kind, size }: { kind: Kind; size: number }) {
  return (
    <g transform={"translate(" + -size / 2 + " " + -size / 2 + ")"}>
      <Item kind={kind} size={size} />
    </g>
  );
}
