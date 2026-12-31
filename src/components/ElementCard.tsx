"use client";

import { atomicNumber, chargeLabel, elementFacts, elementLesson } from "@/lib/inside/elements";
import { neighborsOf, type Structure } from "@/lib/inside/structures";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "./LocaleProvider";
import "./inside.css";

const STATE_KEYS: Record<"solid" | "liquid" | "gas", MessageKey> = {
  solid: "inside.state.solid",
  liquid: "inside.state.liquid",
  gas: "inside.state.gas",
};
const BOND_KEYS: Record<1 | 2 | 3, MessageKey> = {
  1: "inside.bond.single",
  2: "inside.bond.double",
  3: "inside.bond.triple",
};

/** What an element is. With a structure and an atom, also what that atom is joined to. */
export default function ElementCard({
  symbol,
  structure,
  atomIndex,
  heading: Heading = "h5",
}: {
  symbol: string;
  structure?: Structure;
  atomIndex?: number;
  heading?: "h3" | "h5";
}) {
  const { locale, t } = useT();
  const z = atomicNumber(symbol);
  if (!z) return null;
  const facts = elementFacts(z, locale);
  const lesson = elementLesson(z, locale);
  const number = (value: number) => value.toLocaleString(locale === "es" ? "es" : "en-US", { maximumSignificantDigits: 5 });
  const nameOf = (el: string) => elementFacts(atomicNumber(el) as number, locale).name.toLowerCase();
  const atom = structure && atomIndex !== undefined ? structure.atoms[atomIndex] : undefined;
  const neighbors = structure && atomIndex !== undefined ? neighborsOf(structure, atomIndex) : [];

  const rows: [string, string][] = [
    [t("inside.fact.number"), String(z)],
    [t("inside.fact.weight"), number(facts.weight)],
  ];
  if (facts.state) rows.push([t("inside.fact.state"), t(STATE_KEYS[facts.state])]);
  if (facts.density !== undefined) rows.push([t("inside.fact.density"), `${number(facts.density)} g/cm³`]);
  if (facts.meltC !== undefined) rows.push([t("inside.fact.melts"), `${number(facts.meltC)} °C`]);
  if (facts.boilC !== undefined) rows.push([t("inside.fact.boils"), `${number(facts.boilC)} °C`]);
  if (facts.sublimesC !== undefined) rows.push([t("inside.fact.sublimes"), `${number(facts.sublimesC)} °C`]);
  const deeperRows: [string, string][] = [[t("inside.fact.config"), facts.config]];
  if (facts.electronegativity !== null) deeperRows.push([t("inside.fact.pull"), number(facts.electronegativity)]);
  if (facts.charges.length) deeperRows.push([t("inside.fact.charges"), facts.charges.map(chargeLabel).join(", ")]);
  deeperRows.push([t("inside.fact.radius"), `${number(facts.covalentRadius)} Å`]);

  return (
    <div className="element-card">
      <Heading>{facts.name} <span>{facts.symbol} · {facts.familyLabel}</span></Heading>
      {atom && (neighbors.length > 0 || atom.charge !== 0 || atom.open) && (
        <ul className="element-card-here">
          {neighbors.map(({ el, order, contact, count }) => (
            <li key={`${el}-${order}-${contact}`}>
              {t(contact ? "inside.bond.touches" : BOND_KEYS[order], { element: nameOf(el), count: count > 1 ? ` ×${count}` : "" })}
            </li>
          ))}
          {atom.charge !== 0 && <li>{t("inside.atom.charge", { charge: chargeLabel(atom.charge) })}</li>}
          {atom.open && <li>{t("inside.atom.open")}</li>}
        </ul>
      )}
      <p>{lesson.is} {lesson.bonds}</p>
      <p>{t("inside.element.where")} {lesson.use}</p>
      {facts.radioactive && <p>{t(symbol === "Bi" ? "inside.element.barelyRadioactive" : "inside.element.radioactive")}</p>}
      <Facts rows={rows} />
      <details className="inside-deeper">
        <summary>{t("inside.goDeeper")}</summary>
        <p>{lesson.deeper}</p>
        <Facts rows={deeperRows} />
      </details>
    </div>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
