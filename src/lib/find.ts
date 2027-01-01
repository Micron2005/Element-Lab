import type { Locale } from "./i18n";
import { EMPTY, WORDS } from "./i18n/data/findWords";

/** What the front page finds: the tools, and everything ready-made in them that can be opened with one press. */
export const TOOLS = ["build", "circuits", "motors", "machines", "robots", "bench", "lab", "project"] as const;
export type Tool = (typeof TOOLS)[number];
/** What an empty start is asked for by. */
export const NEW = "new";
/** Where "make a new one" leads. The bench and the lab are one table that is always laid: they have no start of their own. */
export const freshHref = (tool: Tool | Reading) => (["build", "circuits", "motors", "machines", "robots", "project"].includes(tool) ? `/${tool}?start=${NEW}` : `/${tool}`);
export const READING = ["play", "elements", "chemicals", "glossary"] as const;
export type Reading = (typeof READING)[number];
export interface Found { href: string; tool: Tool | Reading; title: string }
interface Entry extends Found { text: string; name: string; weight: number }

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9.]+/g, " ").trim();

/** Everything that can be found, in one language. Loaded when someone starts typing: the lists of examples come with their tools. */
export async function findable(t: (key: string) => string, locale: Locale): Promise<Entry[]> {
  const [build, circuit, air, modules, motion, library, machine, robot, project, bench] = await Promise.all([
    import("./build/starters"), import("./circuit/starters"), import("./circuit/airDemos"), import("./circuit/modules/demos"), import("./motion/examples"),
    import("./motion/library"), import("./machine/examples"), import("./robot/examples"), import("./project/keys"), import("./bench/presets"),
  ]);
  const words = WORDS[locale];
  const entry = (tool: Tool | Reading, title: string, id = "", more = "", weight = 0): Entry => ({
    tool, title, weight, href: id ? `/${tool}?start=${encodeURIComponent(id)}` : freshHref(tool), name: plain(title), text: plain(`${title} ${more} ${words[id ? `${tool}:${id}` : tool] ?? ""}`),
  });
  return [
    ...[...TOOLS, ...READING].map((tool) => entry(tool, t(`home.tool.${tool}`), "", t(`home.tool.${tool}.copy`), 1)),
    ...build.STARTERS.map((id) => entry("build", t(`build.starter.${id}`), id, t(`build.starter.${id}.copy`))),
    ...[...circuit.STARTERS, ...air.AIR_DEMOS].map((id) => entry("circuits", t(`circuit.starter.${id}`), id, t(`circuit.starter.${id}.copy`))),
    ...modules.DEMOS.map((id) => entry("circuits", t(`circuit.part.${id}`), `demo:${id}`, "", -1)),
    ...motion.EXAMPLES.map(({ id }) => entry("motors", t(`motion.example.${id}`), id, t(`motion.example.${id}.copy`))),
    ...library.LIBRARY.map((item) => entry("motors", item.name, `item:${item.id}`, t(`motion.family.${item.family}`), -2)),
    ...machine.EXAMPLES.map(({ id }) => entry("machines", t(`machine.example.${id}`), id, t(`machine.example.${id}.copy`))),
    ...robot.EXAMPLES.map((id) => entry("robots", t(`robot.example.${id}`), id, t(`robot.example.${id}.copy`))),
    ...project.EXAMPLE_IDS.map((id) => entry("project", t(`project.example.${id}`), id, t(`project.example.${id}.copy`))),
    ...bench.benchPresets.map((item) => entry("bench", bench.localizeBenchPreset(item, locale).name, item.id)),
  ];
}

/** The best few for what was typed. A word counts where it starts a word of an entry; in the name it counts for more. */
export function find(entries: readonly Entry[], typed: string, locale: Locale, most = 6): Found[] {
  const all = plain(typed).split(" ").filter(Boolean);
  const telling = all.filter((word) => !EMPTY[locale].has(word));
  const asked = telling.length ? telling : all;
  if (!asked.length) return [];
  const stem = (word: string) => (word.length > 4 ? word.replace(/(es|s)$/, "") : word);
  const score = (item: Entry) => {
    let sum = 0;
    for (const word of asked.map(stem)) {
      const [name, text] = [` ${item.name}`.includes(` ${word}`), ` ${item.text}`.includes(` ${word}`)];
      sum += name ? 5 : text ? 3 : 0;
    }
    return sum && sum + item.weight + (item.name === plain(typed) ? 4 : 0);
  };
  return entries.map((item) => ({ item, points: score(item) })).filter(({ points }) => points > 0).sort((a, b) => b.points - a.points).slice(0, most).map(({ item: { href, tool, title } }) => ({ href, tool, title }));
}
