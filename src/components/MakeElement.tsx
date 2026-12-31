"use client";

import { useMemo, useState } from "react";
import { TESTED, TYPICAL_MISS, WORST_MISS } from "@/lib/heavyData";
import { answerFor, BEAMS, CAUGHT, EXISTS, FULL_SHELL, isGasTarget, isLiquidTarget, isSplitPiece, isUntested, missOf, originOf, pairFor, routesTo, type Answer, type Route } from "@/lib/makeElement";
import { elementName, localizeElementName } from "@/lib/nuclear";
import { fmtCrossSection, fmtOneIn } from "@/lib/nuclearFusion";
import { useT } from "./LocaleProvider";
import { Panel } from "./shared";
import { Term } from "./Term";

const BADGE: Record<Answer, string> = { buy: "badge-good", done: "badge-good", reach: "badge-warn", years: "badge-warn", beyond: "badge-bad", gone: "badge-bad", none: "badge-bad" };
const TRY = [79, 94, 113, 118, 119, 120, 126];
const RARE = new Set(["ca48", "ti50", "cr54", "fe58", "ni64", "zn70", "ne22", "mg26", "o18"]);
const DAY = 86400;

export default function MakeElement({ onShow }: { onShow: (route: Route) => void }) {
  const { locale, t } = useT();
  const [z, setZ] = useState(120);
  const [typed, setTyped] = useState("120");
  const [power, setPower] = useState(0);
  const strength = 10 ** power;
  const routes = useMemo(() => routesTo(z, strength), [z, strength]);
  const words = locale === "es" ? "es" : "en-US";
  const num = (value: number) => (value >= 1e6 || value < 1e-3 ? value.toExponential(1).split("e").map((piece) => Number(piece).toLocaleString(words)).join("×10^") : value.toLocaleString(words, { maximumSignificantDigits: 2 }));
  const time = (seconds: number): string => {
    if (seconds < 1e-6) return t("make.time.tiny");
    const [unit, size] = seconds < 1e-3 ? ["us", 1e-6] : seconds < 1 ? ["ms", 1e-3] : seconds < 120 ? ["s", 1] : seconds < 7200 ? ["min", 60] : seconds < 2 * DAY ? ["h", 3600] : seconds < 730 * DAY ? ["d", DAY] : ["y", 365.25 * DAY];
    return t(`make.time.${unit}`, { n: num(seconds / (size as number)) });
  };
  const label = (item: { z: number; n: number }) => `${elementName(item.z).symbol}-${item.z + item.n}`;
  const element = elementName(z);
  const name = localizeElementName(z, locale);
  const pick = (next: number) => { setZ(next); setTyped(String(next)); };

  const route = routes[0] as Route | undefined;
  const answer = answerFor(z, route);
  const origin = originOf(z);
  const first = route ? DAY / route.perDay : Infinity;
  const miss = route ? missOf(route) : 1;
  const pair = route && { beam: label(route.projectile), target: label(route.target) };
  // What decays while more is being made never piles up beyond a few half-lives' worth.
  const life = route ? route.lasts / DAY / Math.LN2 : Infinity;
  const grams = route ? (route.perDay * (life === Infinity ? 365 : life * -Math.expm1(-365 / life)) * (route.made.z + route.made.n)) / 6.022e23 : 0;
  const amount = grams >= 1 ? `${num(grams)} g` : grams >= 1e-3 ? `${num(grams * 1e3)} mg` : `${num(grams * 1e6)} µg`;
  // A pair may add up to the element and still leave nothing of it: that is said, and not that no pair adds up.
  const lost = !route && z > 20 ? pairFor(z) : undefined;
  const head = !route ? (lost ? t("make.head.splits", { z, beam: label(lost.projectile), target: label(lost.target) }) : t(z <= 20 ? `make.head.light.${z <= 2 ? "first" : z === 3 ? "li" : z <= 5 ? "rays" : "stars"}` : "make.head.none", { z, name }))
    : answer === "gone" ? t("make.head.gone")
      : answer === "buy" ? t("make.head.buy", { name, amount })
        : answer === "done" ? t(origin === "reactor" && isSplitPiece(z) ? "make.head.split" : origin === "reactor" || origin === "trace" ? `make.head.${origin}` : route.measured ? "make.head.done" : "make.head.other", { name, ...pair! })
          : t(answer === "reach" ? "make.head.reach" : "make.head.years", { ...pair!, time: time(first) });
  const speed = (energy: number, a: number) => Math.sqrt(1 - 1 / (1 + energy / a / 931.5) ** 2);
  const rate = (item: Route) => { const each = item.perDay / DAY; return each > 1 ? t("make.perSecond", { n: num(each) }) : t("make.perDay", { n: num(item.perDay) }); };

  return (
    <Panel title="make.title" subtitle="make.subtitle" className="make-element">
      <div className="fusion-controls">
        <div>
          <label className="field-label" htmlFor="make-z">{t("make.which")}</label>
          <input className="input fusion-control" id="make-z" type="number" min={1} max={130} step={1} value={typed} aria-describedby="make-z-name"
            onChange={(event) => { setTyped(event.target.value); const next = Math.round(Number(event.target.value)); if (next >= 1 && next <= 130) setZ(next); }} onBlur={() => setTyped(String(z))} />
          <p className="small muted" id="make-z-name">{t("make.now", { name, symbol: element.symbol, z })}</p>
        </div>
        <div>
          <label className="field-label" htmlFor="make-beam">{t("make.beam")}</label>
          <input className="fusion-range" id="make-beam" type="range" min={-1} max={1} step={0.1} value={power} aria-valuetext={`${num(strength)}×`} onChange={(event) => setPower(Number(event.target.value))} />
          <p className="small muted">{num(strength)}×{route ? `. ${t("make.beam.hint", { amount: num(BEAMS[route.machine].usual * strength), most: BEAMS[route.machine].most })}` : ""}</p>
        </div>
      </div>
      <div className="fusion-recipe-list" role="group" aria-label={t("make.try")}>
        {TRY.map((item) => <button key={item} type="button" className={`button ${item === z ? "button-primary" : "button-secondary"}`} aria-pressed={item === z} onClick={() => pick(item)}>{`${localizeElementName(item, locale)} (${item})`}</button>)}
      </div>
      <section className={`fusion-result fusion-result-${BADGE[answer].slice(6)}`}>
        <div aria-live="polite">
          <span className={`badge ${BADGE[answer]}`}>{t(`make.answer.${answer}`)}</span>
          <p className="fusion-headline">{head}</p>
        </div>
        {route && (
          <>
            <dl className="make-numbers">
              <div><dt>{t("make.num.made")}</dt><dd>{label(route.made)}</dd></div>
              <div><dt>{t("make.num.beam")}</dt><dd>{t("make.energy", { total: route.beamLabMeV >= 100 ? Math.round(route.beamLabMeV).toLocaleString(words) : num(route.beamLabMeV), share: `${Math.round(speed(route.beamLabMeV, route.projectile.z + route.projectile.n) * 100)} %` })}</dd></div>
              <div><dt>{t("make.num.chance")}</dt><dd>{fmtOneIn(route.report.chancePerCollision, locale)}</dd></div>
              <div><dt><Term id="cross-section">{t("make.num.cross")}</Term></dt><dd>{fmtCrossSection(route.barn, locale)}</dd></div>
              <div><dt>{t("make.num.rate")}</dt><dd>{rate(route)}</dd></div>
              {first > 1 && <div><dt>{t("make.num.first")}</dt><dd>{time(first)}</dd></div>}
              <div><dt><Term id="half-life">{t(route.lastsMeasured ? "make.num.lasts" : "make.num.lasts.guess")}</Term></dt><dd>{route.lasts === Infinity ? t("make.stable") : time(route.lasts)}</dd></div>
            </dl>
            <p className="small">{route.measured ? t("make.sure.real") : isUntested(route) ? t("make.sure.far", { low: TESTED.from, high: TESTED.to, n: miss, from: time(first / miss), to: time(first * miss) }) : first > 1 ? t("make.sure.guess", { n: TYPICAL_MISS, worst: WORST_MISS, from: time(first / miss), to: time(first * miss) }) : ""}</p>
            {route.keptUnder !== undefined && <p className="small">{t("make.sure.kept", { cap: num(route.keptUnder) })}</p>}
            {route.limit !== undefined && <p className="small">{t("make.sure.limit", { limit: fmtCrossSection(route.limit, locale) })}</p>}
            {z >= 110 && route.lasts >= EXISTS && route.made.n < FULL_SHELL && <p className="small">{t("make.island", { n: route.made.n, full: FULL_SHELL, short: FULL_SHELL - route.made.n })}</p>}
            <h3 className="section-label">{t("make.need")}</h3>
            <ul className="fusion-notes">
              <li>{t(`make.need.${route.machine}`)}</li>
              <li>{t(`make.need.target.${isGasTarget(route.target) ? "gas" : isLiquidTarget(route.target) ? "liquid" : route.target.supply}`, { target: label(route.target) })}</li>
              {RARE.has(route.projectile.id) && <li>{t("make.need.rare", { beam: label(route.projectile) })}</li>}
              {route.machine === "heavy" && <><li>{t("make.need.wheel")}</li><li>{t("make.need.magnet")}</li><li>{t("make.need.detector")}</li></>}
              {z > 100 && route.lasts < CAUGHT && <li>{t("make.need.tooFast")}</li>}
              <li>{t("make.need.shield")}</li>
            </ul>
            <button type="button" className="button button-secondary fusion-control" onClick={() => onShow(route)}>{t("make.show")}</button>
          </>
        )}
      </section>
      {routes.length > 1 && (
        <details className="make-others">
          <summary>{t("make.others")}</summary>
          <div className="make-table">
            <table>
              <thead><tr><th scope="col">{t("make.others.pair")}</th><th scope="col">{t("make.num.made")}</th><th scope="col">{t("make.others.first")}</th><th scope="col">{t("make.others.kind")}</th></tr></thead>
              <tbody>{routes.slice(1, 8).map((item) => {
                const names = { beam: label(item.projectile), target: label(item.target) };
                return (
                  <tr key={`${names.beam}${names.target}`}>
                    <th scope="row"><button type="button" className="button button-secondary" aria-label={t("make.show.one", names)} onClick={() => onShow(item)}>{names.beam} + {names.target}</button></th>
                    <td>{label(item.made)}</td><td>{time(DAY / item.perDay)}</td><td>{t(item.measured ? "make.others.real" : item.limit !== undefined ? "make.others.limit" : "make.others.guess")}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </details>
      )}
      <p className="small muted">{t("make.note")}</p>
    </Panel>
  );
}
