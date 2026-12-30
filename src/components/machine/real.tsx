import { gearGap } from "@/lib/machine/links";
import { BELT, CHAIN } from "@/lib/machine/stock";
import type { Flow, Link, Machine } from "@/lib/machine/types";
import { Block, Disc, Lead } from "../circuit/shades";

/** Drawings of machine parts as they look in a workshop. They all have the same frame. */
export const [W, H] = [150, 96];
const MID = H / 2;
const METAL = "url(#cs-metal)";
const IRON = "url(#cs-iron)";
const SHEET = "url(#cs-sheet)";
const STEEL = "#98a3a8";
const DARK = "#6b767b";
const BRASS = "#cfa04a";
const ALU = "#c4ccd0";

/** A round bar or tube lying flat. */
const Bar = ({ x, y, w, h, fill = METAL, r = 1.5, lifts = 0 }: { x: number; y: number; w: number; h: number; fill?: string; r?: number; lifts?: number }) => <Block x={x + w / 2} y={y} w={w} h={h} r={r} fill={fill} over={fill === METAL ? "none" : "tube"} lifts={lifts} />;
/** A hose, a rope or a rod that bends: dark edge, its colour, and light along the top. */
const Line = ({ d, w, fill }: { d: string; w: number; fill: string }) => (
  <g fill="none" strokeLinecap="butt" strokeLinejoin="round">
    <path d={d} stroke="#0a1012" strokeWidth={w} /><path d={d} stroke={fill} strokeWidth={w * 0.84} /><path d={d} stroke="#fff" strokeWidth={w * 0.2} opacity={0.42} transform={`translate(${-w * 0.08} ${-w * 0.2})`} />
  </g>
);
const Rope = ({ d, w = 2.6 }: { d: string; w?: number }) => <g fill="none"><path d={d} stroke="#6f5836" strokeWidth={w} /><path d={d} stroke="#d9bd8a" strokeWidth={w * 0.72} strokeDasharray="2 0.7" /></g>;
const Floor = ({ x = 6, y, w = 138 }: { x?: number; y: number; w?: number }) => <><rect x={x} y={y} width={w} height={5} fill="#69767a" /><rect x={x} y={y} width={w} height={1.2} fill="#a8b4b7" /></>;
const Bolt = ({ x, y, r = 2.4 }: { x: number; y: number; r?: number }) => <><Disc x={x} y={y} r={r} fill={STEEL} lifts={0.6} over="ball" /><path d={`M${x - r * 0.5} ${y + r * 0.5}L${x + r * 0.5} ${y - r * 0.5}`} stroke="#2e383c" strokeWidth={r * 0.36} /></>;
/** Something heavy with an eye to hang it from. */
const Weight = ({ x, y }: { x: number; y: number }) => (
  <>
    <circle cx={x} cy={y + 1} r={4.4} fill="none" stroke="#3c474b" strokeWidth={3} /><circle cx={x} cy={y + 1} r={4.4} fill="none" stroke="#c3ccd0" strokeWidth={1.4} />
    <path d={`M${x - 15} ${y + 5}h30l8 33h-46z`} fill="#4b565a" stroke="#0c1315" strokeWidth={0.9} /><path d={`M${x - 15} ${y + 5}h30l8 33h-46z`} fill="url(#cs-tube-up)" opacity={0.75} />
    <path d={`M${x - 15} ${y + 5}h30l.6 2.4h-31.2z`} fill="#fff" opacity={0.3} />
    <text x={x} y={y + 27} textAnchor="middle" fontSize={9} fontWeight={700} fill="#e6ecee" className="circuit-print">kg</text>
  </>
);
function Spin({ turn, x, y, back, children }: { turn: number; x: number; y: number; back?: boolean; children: React.ReactNode }) {
  return <g className={turn ? "m-spin" : undefined} style={turn ? { transformOrigin: `${x}px ${y}px`, animationDuration: `${turn.toFixed(3)}s`, animationDirection: back ? "reverse" : "normal" } : undefined}>{children}</g>;
}
/** The outline of a wheel with teeth. The first tooth points along `from`, in turns. */
function teeth(x: number, y: number, r: number, z: number, from = 0): string {
  const n = Math.max(6, Math.min(60, z));
  const deep = Math.min(6, (2.2 * r * Math.PI) / n / 1.55);
  const at = (radius: number, share: number) => `${(x + radius * Math.cos(2 * Math.PI * share)).toFixed(2)} ${(y + radius * Math.sin(2 * Math.PI * share)).toFixed(2)}`;
  // Flanks bulge as those of real teeth do, so that they roll on each other.
  return `M${Array.from({ length: n }, (_, k) => [[-0.31, -1], [-0.25, -0.2], [-0.19, 0.45], [-0.11, 1], [0.11, 1], [0.19, 0.45], [0.25, -0.2], [0.31, -1]].map(([side, out]) => at(r + out * deep * 0.5, from + (k + side) / n)).join("L")).join("L")}Z`;
}
/** A wheel, a gear or a pulley seen from the front. The light on it stays where it is while it turns. */
function Wheel({ x, y, r, z, turn, back, from, fill = STEEL }: { x: number; y: number; r: number; z?: number; turn: number; back?: boolean; from?: number; fill?: string }) {
  const [hub, web] = [Math.max(2.6, r * 0.26), r * 0.8];
  const holes = r > 15 ? 5 : 0;
  return (
    <>
      <circle cx={x + 1.4} cy={y + 2.2} r={r} fill="#000" opacity={0.4} />
      <Spin turn={turn} x={x} y={y} back={back}>
        {z ? <path d={teeth(x, y, r, z, from)} fill={fill} stroke="#0c1315" strokeWidth={0.7} /> : <circle cx={x} cy={y} r={r} fill={fill} stroke="#0c1315" strokeWidth={0.7} />}
        {r > 8 && <><circle cx={x} cy={y} r={web} fill="#000" opacity={0.16} /><circle cx={x} cy={y} r={web} fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={0.6} /></>}
        {Array.from({ length: holes }, (_, k) => { const a = ((k + 0.5) / holes) * 2 * Math.PI; return <circle key={k} cx={x + r * 0.54 * Math.cos(a)} cy={y + r * 0.54 * Math.sin(a)} r={r * 0.14} fill="#0d1618" stroke="#00000080" strokeWidth={0.8} />; })}
        <circle cx={x} cy={y} r={hub} fill={fill} stroke="#00000070" strokeWidth={0.7} />
        <path d={`M${x - hub * 0.17} ${y - hub * 0.72}h${hub * 0.34}v${hub * 0.4}h${-hub * 0.34}z`} fill="#0d1618" />
        <circle cx={x} cy={y} r={hub * 0.52} fill="#e4eaec" stroke="#00000090" strokeWidth={0.6} />
        <circle cx={x} cy={y - r * 0.68} r={Math.max(1.1, r * 0.07)} fill="#ffc861" stroke="#00000070" strokeWidth={0.4} />
      </Spin>
      <circle cx={x} cy={y} r={r} fill="url(#cs-gloss)" /><circle cx={x} cy={y} r={hub} fill="url(#cs-ball)" opacity={0.7} />
    </>
  );
}
/** A spring: the wire at the back is seen between the wire in front. */
function Coil({ x1, x2, y, n = 8, high = 14 }: { x1: number; x2: number; y: number; n?: number; high?: number }) {
  const step = (x2 - x1) / n;
  const run = (back: boolean) => Array.from({ length: n }, (_, k) => { const x = x1 + (k + (back ? 0.5 : 0)) * step; return `M${x.toFixed(1)} ${y + (back ? high : -high)}L${(x + step / 2).toFixed(1)} ${y + (back ? -high : high)}`; }).join("");
  return <><path d={run(true)} stroke="#4a555a" strokeWidth={2.4} strokeLinecap="round" /><g strokeLinecap="round"><Lead d={run(false)} thick={3.6} /></g></>;
}
/** The ridges of a thread, seen from the side. */
const Thread = ({ x, w, y, h, step = 5 }: { x: number; w: number; y: number; h: number; step?: number }) => {
  const at = Array.from({ length: Math.floor((w - 2) / step) }, (_, k) => x + 1 + k * step);
  return <><path d={at.map((n) => `M${n} ${y + h / 2}l${step * 0.7} ${-h}`).join("")} stroke="#2a3438" strokeWidth={step * 0.28} /><path d={at.map((n) => `M${n + step * 0.32} ${y + h / 2}l${step * 0.7} ${-h}`).join("")} stroke="#fff" strokeWidth={step * 0.14} opacity={0.6} /></>;
};
/** A bearing in its foot, seen along the shaft from the side. */
const Foot = ({ x }: { x: number }) => <><path d={`M${x - 11} 78v-6l4-3v-34q0-5 5-5h4q5 0 5 5v34l4 3v6z`} fill={IRON} stroke="#0c1315" strokeWidth={0.8} /><path d={`M${x - 7} 34q0-4 5-4h4q5 0 5 4v36h-14z`} fill="url(#cs-tube-up)" opacity={0.6} /><Bolt x={x} y={36} r={2} /><rect x={x - 9} y={76} width={18} height={2.4} fill="#0c1315" opacity={0.6} /></>;

export function Driver({ kind, turn }: { kind: Machine["source"]["kind"]; turn: number }) {
  switch (kind) {
    case "motor": case "sheet": return (
      <>
        <Bar x={86} y={MID} w={28} h={8} />
        <path d="M26 74h50l4 8H22z" fill="#2d373b" stroke="#0c1315" strokeWidth={0.8} />
        <Block x={51} y={MID} w={58} h={52} r={4} fill="#2f6b77" over="tube" />
        <path d={Array.from({ length: 8 }, (_, k) => `M26 ${28 + k * 5.7}h50`).join("")} stroke="#0b2329" strokeWidth={1.5} opacity={0.65} />
        <Bar x={12} y={MID} w={11} h={48} fill={DARK} r={4} /><Bar x={78} y={MID} w={9} h={44} fill={DARK} r={3} />
        <Block x={52} y={21} w={26} h={12} r={2} fill="#3a464b" lifts={1} /><Block x={52} y={MID + 2} w={26} h={13} r={1} fill={SHEET} over="none" lifts={0} /><path d="M42 47h20M42 50h14M42 53h17" stroke="#4d585c" strokeWidth={1} />
        <Wheel x={122} y={MID} r={14} turn={turn} fill={ALU} />
      </>
    );
    case "crank": return <><Spin turn={turn} x={75} y={MID}><path d={`M68 ${MID}L71 12h8l3 36z`} fill={STEEL} stroke="#0c1315" strokeWidth={0.8} /><path d={`M71 ${MID}L73 14h2l0 34z`} fill="#fff" opacity={0.35} /><Disc x={75} y={14} r={9} fill="#9a5a2c" /><Disc x={75} y={14} r={2.4} fill={STEEL} lifts={0} /></Spin><Disc x={75} y={MID} r={13} fill={DARK} /><Disc x={75} y={MID} r={6} fill={STEEL} lifts={0.5} /></>;
    case "push": return <g className="m-slide"><Bar x={44} y={MID} w={66} h={9} lifts={1.5} /><Block x={34} y={MID} w={26} h={32} r={7} fill="#a86532" over="tube" /><path d="M26 38h16M26 45h16M26 52h16M26 59h16" stroke="#4b2a10" strokeWidth={1.4} opacity={0.55} /><path d={`M108 ${MID - 13}L134 ${MID}L108 ${MID + 13}Z`} fill="#f2a63b" stroke="#5d3a06" strokeWidth={1} /></g>;
    case "spring": return <><Block x={13} y={MID} w={8} h={66} r={1} fill={IRON} over="none" /><Coil x1={18} x2={102} y={MID} n={9} /><Block x={110} y={MID} w={12} h={42} r={2} fill={STEEL} over="tube" /></>;
    case "cylinder": return <><g className="m-slide"><Bar x={70} y={MID} w={62} h={9} /><Block x={134} y={MID} w={12} h={16} r={2} fill={DARK} over="tube" /></g><Block x={52} y={MID} w={66} h={36} r={2} fill={ALU} over="tube" /><Block x={18} y={MID} w={12} h={44} r={2} fill="#3a464b" over="tube" /><Block x={90} y={MID} w={12} h={44} r={2} fill="#3a464b" over="tube" /><Block x={18} y={24} w={8} h={7} r={1} fill={BRASS} over="tube-up" lifts={0} /><Block x={90} y={24} w={8} h={7} r={1} fill={BRASS} over="tube-up" lifts={0} />{[31, 65].map((y) => <Lead key={y} d={`M24 ${y}H84`} thick={2} />)}</>;
    case "weight": return <g className="m-sink"><Rope d="M75 -12V34" /><Weight x={75} y={36} /></g>;
  }
}

/** What the machine is for. */
export function Work({ kind, turn }: { kind: Machine["work"]["kind"]; turn: number }) {
  if (kind === "turn") return <Wheel x={75} y={MID} r={34} turn={turn} fill="#2f7d72" />;
  if (kind === "lift") return <g className="m-lift"><Rope d="M75 -12V38" /><Weight x={75} y={40} /></g>;
  return <><g className="m-slide"><Bar x={4} y={52} w={44} h={7} /><Block x={74} y={52} w={50} h={38} r={2} fill="#b98a4e" over="gloss" /><path d="M50 40h48M50 64h48M58 33v38M90 33v38" stroke="#6b4a1e" strokeWidth={1.4} opacity={0.7} /></g><Floor y={72} /></>;
}

/** Two wheels with a band round both. */
function Band({ link, into, out }: { link: Extract<Link, { kind: "belt" | "chain" }>; into: number; out: number }) {
  const chain = link.kind === "chain";
  const pitch = link.kind === "belt" ? BELT[link.type].pitch : CHAIN[link.type].pitch;
  const [a, b] = [(link.z1 * pitch) / 2 / Math.PI, (link.z2 * pitch) / 2 / Math.PI];
  const apart = Math.max(link.centre, (a + b) * 1.12);
  const scale = Math.min((W - 14) / (a + b + apart), (H - 14) / 2 / Math.max(a, b));
  const [ra, rb, gap] = [a * scale, b * scale, apart * scale];
  const xa = (W - (ra + rb + gap)) / 2 + ra;
  const xb = xa + gap;
  // The straight runs touch both circles.
  const lean = Math.asin(Math.max(-1, Math.min(1, (ra - rb) / gap)));
  const [sx, sy] = [Math.sin(lean), Math.cos(lean)];
  const p = (x: number, r: number, side: 1 | -1) => `${(x + r * sx).toFixed(1)} ${(MID + side * r * sy).toFixed(1)}`;
  const d = `M${p(xa, ra, -1)}L${p(xb, rb, -1)}A${rb} ${rb} 0 ${rb > ra ? 1 : 0} 1 ${p(xb, rb, 1)}L${p(xa, ra, 1)}A${ra} ${ra} 0 ${ra >= rb ? 1 : 0} 1 ${p(xa, ra, -1)}Z`;
  // The band runs as fast as the rim of the wheels.
  const runs = into ? { animationDuration: `${((48 * into) / (2 * Math.PI * ra)).toFixed(3)}s` } : { animation: "none" };
  return (
    <>
      <Wheel x={xa} y={MID} r={ra} z={link.z1} turn={into} fill={chain ? DARK : ALU} />
      <Wheel x={xb} y={MID} r={rb} z={link.z2} turn={out} fill={chain ? DARK : ALU} />
      <g fill="none" strokeLinejoin="round">
        {chain ? <><path d={d} stroke="#20292c" strokeWidth={5.2} /><path className="m-stream m-run" style={runs} d={d} stroke="#b9c3c7" strokeWidth={4} strokeDasharray="4.6 1.4" /><path className="m-stream m-run" style={runs} d={d} stroke="#4a555a" strokeWidth={1.5} strokeDasharray="1.5 4.5" strokeDashoffset={-1.5} /></>
          : <><path d={d} stroke="#07090a" strokeWidth={4.6} /><path d={d} stroke="#2b3336" strokeWidth={3.2} /><path className="m-stream m-run" style={runs} d={d} stroke="#6d797d" strokeWidth={1.2} strokeDasharray="2 4" /></>}
      </g>
    </>
  );
}

export function Part({ link, into, out }: { link: Link; into: number; out: number }) {
  switch (link.kind) {
    case "gears": {
      const gap = gearGap({ ...link, module: 1 });
      const scale = Math.min((W - 12) / (2 * gap + 2), (H - 12) / Math.max(link.z1, link.z2));
      const [a, b] = [(link.z1 * scale) / 2, (link.z2 * scale) / 2];
      const xa = (W - 2 * (a + b)) / 2 + a;
      // The big one shows a gap where the small one shows a tooth.
      return <><Wheel x={xa} y={MID} r={a} z={link.z1} turn={into} fill="#b3bdc1" /><Wheel x={xa + a + b} y={MID} r={b} z={link.z2} turn={out} back from={0.5 + 0.5 / Math.max(6, Math.min(60, link.z2))} /></>;
    }
    case "worm": return <><Wheel x={75} y={36} r={27} z={link.z2} turn={out} fill={BRASS} /><Bar x={10} y={77} w={130} h={8} /><Bar x={42} y={77} w={66} h={19} fill={STEEL} r={3} lifts={1.5} /><Thread x={43} w={64} y={77} h={19} step={8} /></>;
    case "belt": case "chain": return <Band link={link} into={into} out={out} />;
    case "shaft": return <><Bar x={6} y={MID} w={138} h={12} lifts={2} /><path d="M12 45h16v3H12zM122 45h16v3h-16z" fill="#4d585c" />{[34, link.out > 0 ? 92 : 116].map((x) => <Foot key={x} x={x} />)}<Floor y={78} /></>;
    case "limiter": return <><Bar x={6} y={MID} w={138} h={10} /><Block x={62} y={MID} w={15} h={58} r={2} fill={STEEL} over="tube" /><Block x={73} y={MID} w={6} h={56} r={1} fill="#8d5a33" over="tube" lifts={0} /><Block x={84} y={MID} w={15} h={58} r={2} fill={STEEL} over="tube" /><Coil x1={93} x2={122} y={MID} n={5} high={13} /><Block x={127} y={MID} w={10} h={24} r={1} fill={DARK} over="tube" /></>;
    case "rack": return <><g className="m-slide"><path d={`M8 88V70${Array.from({ length: 13 }, (_, k) => `L${10 + k * 10} 70l2.4 -7h3.2l2.4 7`).join("")}L142 70V88Z`} fill={SHEET} stroke="#0c1315" strokeWidth={0.8} /><path d="M8 84h134v4H8z" fill="#000" opacity={0.3} /></g><Wheel x={75} y={37} r={26} z={link.z1} turn={into} from={0.25} fill="#b3bdc1" /></>;
    case "screw": return <><Bar x={6} y={MID} w={138} h={17} lifts={2} /><Thread x={6} w={138} y={MID} h={17} step={6} /><g className="m-slide"><Block x={70} y={MID} w={26} h={34} r={2} fill={BRASS} over="tube" /><Block x={86} y={MID} w={8} h={50} r={2} fill={BRASS} over="tube" /><Bolt x={86} y={30} r={1.8} /><Bolt x={86} y={66} r={1.8} /></g></>;
    case "drum": return <><g className="m-lift"><Rope d="M85 36V74" /><g transform="translate(47 53) scale(.5)"><Weight x={76} y={42} /></g></g><Wheel x={64} y={36} r={28} turn={into} fill={STEEL} /><circle cx={64} cy={36} r={21} fill="none" stroke="#6f5836" strokeWidth={5} /><circle cx={64} cy={36} r={21} fill="none" stroke="#d9bd8a" strokeWidth={3.6} strokeDasharray="2.4 0.9" /></>;
    case "wheel": return <><Floor y={80} /><circle cx={76.4} cy={47} r={34} fill="#000" opacity={0.35} /><circle cx={75} cy={45} r={34} fill="#1d2224" stroke="#060809" strokeWidth={1} /><circle cx={75} cy={45} r={33} fill="none" stroke="#3c4548" strokeWidth={2} strokeDasharray="4 2.4" className={into ? "m-spin" : undefined} style={into ? { transformOrigin: "75px 45px", animationDuration: `${into.toFixed(3)}s` } : undefined} /><circle cx={75} cy={45} r={29} fill="none" stroke="#000" strokeOpacity={0.5} strokeWidth={1} /><Wheel x={75} y={45} r={24} turn={into} fill={ALU} /></>;
    case "crank": return <><Floor x={90} y={63} w={54} /><Wheel x={40} y={MID} r={27} turn={into} /><g className="m-slide"><Block x={121} y={MID} w={32} h={26} r={3} fill={ALU} over="tube" /><path d="M111 36v24M115 36v24" stroke="#3c474b" strokeWidth={1.4} /><Bar x={46} y={MID} w={74} h={8} fill={STEEL} lifts={1.5} /><Disc x={48} y={MID} r={7} fill={STEEL} lifts={0} /><Bolt x={48} y={MID} r={2.6} /><Bolt x={122} y={MID} r={3.4} /></g></>;
    case "arm": return <><Floor x={18} y={85} w={48} /><path d="M30 85l5-17h14l5 17z" fill={IRON} stroke="#0c1315" strokeWidth={0.8} /><g className="m-swing" style={{ transformOrigin: "42px 68px" }}><path d="M39.5 62.6L120 28l4 9L44.5 73.4z" fill={SHEET} stroke="#0c1315" strokeWidth={0.8} /><Disc x={122} y={33} r={10} fill="#4b565a" /></g><Disc x={42} y={68} r={11} fill={DARK} /><Bolt x={42} y={68} r={4} /></>;
    case "lever": {
      const x = 12 + (126 * link.near) / (link.near + link.far);
      return <><Floor x={Math.max(2, x - 20)} y={84} w={40} /><path d={`M${x} 52l13 32h-26z`} fill={IRON} stroke="#0c1315" strokeWidth={0.8} /><g className="m-swing" style={{ transformOrigin: `${x}px 50px` }}><Block x={75} y={50} w={134} h={9} r={2} fill="#b98a4e" over="tube" /><path d="M14 48.5h122M10 51.5h126" stroke="#6b4a1e" strokeWidth={0.7} opacity={0.5} /><path d="M12 18v20M8 34l4 8 4-8zM138 22v20M134 26l4-8 4 8z" stroke="#f2a63b" strokeWidth={2.4} fill="#f2a63b" /></g><Bolt x={x} y={50} r={4} /></>;
    }
    case "tackle": {
      const n = Math.min(6, link.lines);
      return (
        <>
          <Floor x={26} y={2} w={98} />
          <Rope d={Array.from({ length: n }, (_, k) => `M${(75 + (n === 1 ? 0 : (k / (n - 1) - 0.5) * 27)).toFixed(1)} 24V64`).join("") + "M89 24L112 88"} w={2.2} />
          <path d="M70 6h10v16h-10z" fill={IRON} /><Disc x={75} y={24} r={14} fill={STEEL} /><circle cx={75} cy={24} r={10.5} fill="none" stroke="#00000070" strokeWidth={2} /><Bolt x={75} y={24} r={3.4} />
          <g className="m-lift"><path d="M75 66v24" stroke="#3c474b" strokeWidth={4} /><path d="M75 82q0 8 5 8t5-5" fill="none" stroke="#c3ccd0" strokeWidth={3} strokeLinecap="round" /><Disc x={75} y={64} r={14} fill={STEEL} /><circle cx={75} cy={64} r={10.5} fill="none" stroke="#00000070" strokeWidth={2} /><Bolt x={75} y={64} r={3.4} /></g>
        </>
      );
    }
  }
}

// ---- Things that hold or lead a fluid ------------------------------------------------------------------------------------

const WATER = "#3f93c9";
const PIPE = "#7e8b90";
const Pipe = ({ d, w = 12 }: { d: string; w?: number }) => <Line d={d} w={w} fill={PIPE} />;
export function Source({ kind, wet }: { kind: Flow["source"]; wet: boolean }) {
  if (kind === "tank") return <><Pipe d={`M100 ${MID + 22}H150`} /><Block x={72} y={50} w={62} h={74} r={18} fill="#a9b4b8" over="tube-up" /><Block x={72} y={11} w={18} h={9} r={2} fill={DARK} over="tube-up" /><rect x={84} y={28} width={9} height={46} rx={4.5} fill="#0d1618" stroke="#53605f" /><path d="M85.5 46h6v23.5q0 3-3 3t-3-3z" fill={WATER} /><path d="M86.5 30v40" stroke="#fff" strokeWidth={1} opacity={0.6} /><Disc x={58} y={34} r={8.5} fill="#eef2f3" over="dull" lifts={1} /><path d="M58 34l4-4.5" stroke="#b0202f" strokeWidth={1.4} /><path d="M41 44h62M41 62h62" stroke="#00000040" strokeWidth={0.8} /></>;
  if (kind === "pump") return <><Pipe d="M70 28H150" w={14} /><path d="M46 84h48l5 8H41z" fill={IRON} /><Disc x={70} y={50} r={34} fill="#2f6b77" over="ball" /><circle cx={70} cy={50} r={25} fill="#0c2228" stroke="#0a1a1f" />{wet && <circle cx={70} cy={50} r={24} fill={WATER} opacity={0.5} />}<Spin turn={wet ? 1.6 : 0} x={70} y={50}><g fill="none" stroke="#c9d1d4" strokeWidth={3} strokeLinecap="round">{Array.from({ length: 6 }, (_, k) => <path key={k} d="M70 44Q76 36 70 28" transform={`rotate(${k * 60} 70 50)`} />)}</g></Spin><Disc x={70} y={50} r={7} fill={BRASS} lifts={0} />{[0, 1, 2, 3, 4, 5].map((k) => <Bolt key={k} x={70 + 29.5 * Math.cos((k * Math.PI) / 3)} y={50 + 29.5 * Math.sin((k * Math.PI) / 3)} r={1.9} />)}</>;
  if (kind === "syringe") return <><Bar x={14} y={MID} w={60} h={6} fill="#dfe6e8" /><Block x={13} y={MID} w={6} h={30} r={2} fill="#dfe6e8" over="tube" /><rect x={50} y={31} width={82} height={34} rx={3} fill="#cfe4ee" opacity={0.22} /><path d="M76 33h54v30H76z" fill={WATER} opacity={0.85} /><Block x={72} y={MID} w={9} h={30} r={1.5} fill="#23292b" over="tube" lifts={0} /><Block x={49} y={MID} w={5} h={48} r={2} fill="#dfe6e8" over="tube" /><rect x={50} y={31} width={82} height={34} rx={3} fill="url(#cs-tube)" stroke="#a7bdc6" strokeWidth={1} opacity={0.75} /><path d={[82, 90, 98, 106, 114, 122].map((x, k) => `M${x} 33v${k % 2 ? 6 : 10}`).join("")} stroke="#0c2a3a" strokeWidth={1} /><Bar x={132} y={MID} w={18} h={8} fill="#dfe6e8" /></>;
  return <><Pipe d="M75 38V100" /><rect x={34} y={6} width={82} height={36} rx={2} fill="#22343a" /><path d="M35 17h80v24H35z" fill={WATER} /><path d="M35 17h80v2H35z" fill="#bfe6fa" /><path d="M33 4v36q0 3 3 3h78q3 0 3-3V4" fill="none" stroke="#0a1012" strokeWidth={4} /><path d="M33 4v36q0 3 3 3h78q3 0 3-3V4" fill="none" stroke="#aeb8bc" strokeWidth={2.6} /></>;
}
const BENDS = `M0 ${MID}C40 ${MID} 30 16 60 16S84 80 110 80S116 ${MID} 150 ${MID}`;
/** Clear hose, so that what runs in it can be seen. */
const Flowing = ({ d }: { d: string }) => <path className="m-stream" d={d} />;
export const Hose = () => <><g transform="translate(1.5 3)"><path d={BENDS} fill="none" stroke="#000" strokeWidth={12} opacity={0.35} /></g><Line d={BENDS} w={12} fill="#477f9d" /><Flowing d={BENDS} /></>;
export const Valve = () => <><Pipe d={`M0 ${MID}H150`} /><Block x={52} y={MID} w={12} h={26} r={2} fill={BRASS} over="tube" lifts={1} /><Block x={98} y={MID} w={12} h={26} r={2} fill={BRASS} over="tube" lifts={1} /><Disc x={75} y={MID} r={18} fill={BRASS} /><Block x={75} y={26} w={8} h={20} r={1} fill={STEEL} over="tube-up" lifts={0} /><Block x={75} y={14} w={48} h={8} r={4} fill="#c4342b" over="tube" /></>;
export function End({ kind }: { kind: Flow["end"] }) {
  if (kind === "nozzle") return <><path className="m-jet m-mist" d={`M72 ${MID}Q116 ${MID} 150 76`} /><path className="m-jet" d={`M72 ${MID}Q116 ${MID} 148 74`} /><Pipe d={`M0 ${MID}H34`} /><path d={`M34 31L68 ${MID - 6}h6v12h-6L34 65Z`} fill={BRASS} stroke="#0c1315" strokeWidth={0.8} /><path d={`M34 31L68 ${MID - 6}h6v12h-6L34 65Z`} fill="url(#cs-tube)" /><Block x={32} y={MID} w={9} h={40} r={1.5} fill={BRASS} over="tube" /></>;
  if (kind === "cylinder") return <><Pipe d={`M0 ${MID}H20`} /><rect x={22} y={31} width={74} height={34} fill="#101b1f" /><rect x={22} y={31} width={36} height={34} fill={WATER} /><g className="m-slide"><Bar x={64} y={MID} w={70} h={9} /><Block x={60} y={MID} w={10} h={33} r={1} fill={STEEL} over="tube" lifts={0} /><Block x={138} y={MID} w={12} h={18} r={2} fill={DARK} over="tube" /></g><rect x={22} y={31} width={74} height={34} fill="url(#cs-tube)" stroke="#a7bdc6" strokeWidth={1} opacity={0.6} /><Block x={20} y={MID} w={9} h={44} r={2} fill="#3a464b" over="tube" lifts={1} /><Block x={97} y={MID} w={9} h={44} r={2} fill="#3a464b" over="tube" lifts={1} /></>;
  return <><path className="m-jet m-mist" d={`M80 ${MID}Q104 ${MID} 114 96`} /><path className="m-jet" d={`M80 ${MID}Q104 ${MID} 114 92`} /><Pipe d={`M0 ${MID}H80`} /><ellipse cx={80} cy={MID} rx={2.4} ry={5.5} fill="#0d2a38" stroke="#c9d1d4" strokeWidth={0.8} /></>;
}
