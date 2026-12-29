"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { AirAct, AirNow, PhoneNow } from "@/lib/air/now";
import { FLAG } from "@/lib/air/ble";
import { bytesOf, textOf as wordsOf } from "@/lib/air/air";
import { framed, wantsMore } from "@/lib/air/frame";
import { hasRadio, TEXTS, textOf } from "@/lib/air/room";
import { patch } from "@/lib/circuit/clean";
import { runsCode } from "@/lib/circuit/graph";
import type { Circuit, CircuitPart } from "@/lib/circuit/types";
import { Choice } from "../build/fields";
import { useT } from "../LocaleProvider";
import type { Edit } from "./PartPanel";
import { useNow, type Readings } from "./useLive";

/** What a router and a phone are told in writing. */
export function TextFields({ part, edit }: { part: CircuitPart; edit: Edit }) {
  const { t } = useT();
  const id = useId();
  const put = (key: string, text: string) => edit((now) => patch(now, part.id, (item) => ({ ...item, texts: { ...item.texts, [key]: text } })), `${part.id}:${key}`);
  return (
    <div className="build-fields">
      {TEXTS[part.kind].map(({ key, most, lines }) => {
        const more = { id: `${id}-${key}`, className: "input", value: textOf(part, key), maxLength: most, autoComplete: "off", autoCapitalize: "none", spellCheck: false, onChange: (event: { target: { value: string } }) => put(key, event.target.value) } as const;
        const hint = key === "answers" ? "circuit.text.answers.hint" : key === "password" ? "circuit.text.notReal" : key === "ssid" && part.kind === "phone" ? "circuit.text.phoneNet.hint" : null;
        return (
          <div key={key} className="build-field air-text">
            <label htmlFor={more.id}>{t(`circuit.text.${key}`)}</label>
            {lines ? <textarea {...more} rows={4} aria-describedby={`${more.id}-hint`} /> : <input {...more} type="text" aria-describedby={hint ? `${more.id}-hint` : undefined} />}
            {hint && <span className="build-hint" id={`${more.id}-hint`}>{t(hint)}</span>}
          </div>
        );
      })}
    </div>
  );
}

interface Props { circuit: Circuit; names: Map<string, string>; readings: Readings; edit: Edit; onAir: (act: AirAct) => void; onChoose: (id: string) => void }
/** The phone in your hand, and what goes on in the network, for every circuit that has something without wires. */
export default function AirPanel(props: Props) {
  const { t } = useT();
  const { circuit, names, readings } = props;
  const { air } = useNow(readings);
  const [shown, setShown] = useState("");
  const phones = circuit.parts.filter((part) => part.kind === "phone");
  const wireless = phones.length > 0 || circuit.parts.some((part) => part.kind === "router");
  if (!wireless) return null;
  const phone = phones.find((part) => part.id === shown) ?? phones[0];
  const ready = circuit.parts.some((part) => hasRadio(part) && runsCode(part));
  return (
    <section className="panel air-panel" id="circuit-air" aria-label={t("circuit.wifi.title")}>
      <h2>{t("circuit.wifi.title")}</h2>
      {!air || !ready ? <p className="build-hint">{t("circuit.wifi.idle")}</p> : (
        <div className="air-columns">
          {phone && (
            <div className="air-phone">
              {phones.length > 1 && <Choice label={t("circuit.part.phone")} value={phone.id} options={phones.map((part) => ({ value: part.id, label: names.get(part.id) ?? "" }))} onChange={setShown} />}
              {air.phones[phone.id] && <OnePhone key={phone.id} {...props} part={phone} air={air} now={air.phones[phone.id]} />}
            </div>
          )}
          <Network {...props} air={air} />
        </div>
      )}
    </section>
  );
}

function OnePhone({ names, readings, edit, onAir, part, air, now }: Props & { part: CircuitPart; air: AirNow; now: PhoneNow }) {
  const { t } = useT();
  const id = useId();
  const [tab, setTab] = useState<"page" | "blue">("page");
  const [typed, setTyped] = useState<string | null>(null);
  const address = typed ?? now.page?.url ?? textOf(part, "address");
  const open = (url: string) => { if (!url.trim()) return; setTyped(null); onAir({ to: "open", phone: part.id, url }); };
  const pages = air.pages.filter((page) => page.phone === part.id);
  const bad = !["none", "joining", "joined"].includes(now.wifi);
  const others = now.nets.filter((ssid) => ssid !== now.ssid);
  return (
    <>
      {tab === "page" && <p role="status" className={`circuit-state${bad ? " is-bad" : ""}`}>{t(`circuit.phone.wifi.${now.wifi === "band" ? "noNet" : now.wifi}`, { name: now.ssid, ip: now.ip })}</p>}
      {tab === "page" && others.length > 0 && now.wifi !== "joined" && <div className="build-row" role="group" aria-label={t("circuit.phone.nets")}>{others.map((ssid) => <button key={ssid} type="button" className="button button-secondary" onClick={() => edit((c) => patch(c, part.id, (item) => ({ ...item, texts: { ...item.texts, ssid } })))}>{ssid}</button>)}</div>}
      <div className="build-row" role="group" aria-label={names.get(part.id)}>
        {(["page", "blue"] as const).map((item) => <button key={item} type="button" className="button button-secondary" aria-pressed={tab === item} onClick={() => setTab(item)}>{t(`circuit.phone.${item}`)}</button>)}
      </div>
      {tab === "blue" ? <Blue part={part} now={now} onAir={onAir} /> : (
        <>
          <form className="code-row" onSubmit={(event) => { event.preventDefault(); open(address); }}>
            <div className="build-field code-send">
              <label htmlFor={`${id}-to`}>{t("circuit.phone.address")}</label>
              <input id={`${id}-to`} className="input" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={300} value={address} onChange={(event) => setTyped(event.target.value)} />
            </div>
            <button type="submit" className="button button-primary" disabled={!address.trim()}>{t(now.page && address === now.page.url ? "circuit.phone.again" : "circuit.phone.open")}</button>
          </form>
          {pages.length > 0 && <div className="build-row">{pages.map((page) => <button key={page.url} type="button" className="button button-secondary" onClick={() => open(page.url)}>{t("circuit.phone.openBoard", { board: names.get(page.board) ?? "" })}</button>)}</div>}
          <PageShown phone={part.id} page={now.page} readings={readings} onAir={onAir} />
        </>
      )}
    </>
  );
}

function PageShown({ phone, page, readings, onAir }: { phone: string; page: PhoneNow["page"]; readings: Readings; onAir: (act: AirAct) => void }) {
  const { t } = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const done = page?.state === "done" && page.code !== 204 ? page : null;
  // What was there last stays in sight until the next page is whole.
  const [last, setLast] = useState(done);
  if (done && done.n !== last?.n) setLast(done);
  const html = last && (/html/i.test(last.type) || /^\s*</.test(last.text)) ? last : null;
  const made = useMemo(() => (html ? framed(html.text, html.url) : ""), [html]);
  useEffect(() => {
    const heard = (event: MessageEvent) => {
      // Only this very frame may ask, and only for these two things.
      if (!frame.current || event.source !== frame.current.contentWindow || !event.data?.lab) return;
      const { go, ask, url, method, body } = event.data as Record<string, unknown>;
      const word = (v: unknown, most: number) => String(v ?? "").slice(0, most);
      if (typeof go === "string") onAir({ to: "open", phone, url: word(go, 2000), method: word(method || "GET", 10), body: word(body, 20000) });
      else if (typeof ask === "number") onAir({ to: "fetch", phone, id: ask, url: word(url, 2000), method: word(method || "GET", 10), body: word(body, 20000) });
    };
    window.addEventListener("message", heard);
    const stop = readings.fetched((answer) => { if (answer.phone === phone) frame.current?.contentWindow?.postMessage({ id: answer.id, answer: answer.answer }, "*"); });
    return () => { window.removeEventListener("message", heard); stop(); };
  }, [phone, readings, onAir]);
  return (
    <>
      <p role="status" className={page?.state === "failed" ? "circuit-state is-bad" : "build-hint"}>
        {!page ? t("circuit.phone.nothing") : page.state === "loading" ? t("circuit.phone.loading") : page.state === "failed" ? t(`circuit.phone.problem.${page.problem ?? "noAnswer"}`) : t("circuit.phone.answered", { code: page.code, type: page.type || "?" })}
      </p>
      {html ? <iframe ref={frame} key={html.n} className="air-frame" title={t("circuit.phone.frame")} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" srcDoc={made} /> : last && <pre className="code-said" tabIndex={0} aria-label={t("circuit.phone.frame")}>{last.text.slice(0, 20000)}</pre>}
      {html && wantsMore(html.text) && <p className="build-hint">{t("circuit.phone.outside")}</p>}
    </>
  );
}

/** Bytes as letters when they are letters, and as numbers otherwise. */
const shown = (bytes: number[]) => { const text = wordsOf(bytes); const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join(" "); return bytes.length && /^[\x20-\x7e\n\r\u00a0-\uffff]+$/.test(text) && !text.includes("\ufffd") ? `"${text.trim()}"  ${hex}` : hex || "–"; };
/** Names that everybody knows some of these numbers by. */
const KNOWN: Record<string, string> = { "2a6e": "°C ×100", "2a6f": "% ×100", "2a19": "%", "180f": "Battery", "181a": "Environment", "6e400002-b5a3-f393-e0a9-e50e24dcca9e": "UART RX", "6e400003-b5a3-f393-e0a9-e50e24dcca9e": "UART TX" };
const called = (uuid: string) => (KNOWN[uuid] ? `${KNOWN[uuid]} (${uuid.slice(0, 8)})` : uuid.length > 8 ? `${uuid.slice(0, 8)}…` : uuid);

function Blue({ part, now, onAir }: { part: CircuitPart; now: PhoneNow; onAir: (act: AirAct) => void }) {
  const { t } = useT();
  const id = useId();
  const [text, setText] = useState("");
  const { blue } = now;
  const on = blue.state === "joining" || blue.state === "joined";
  return (
    <>
      {blue.state !== "off" && blue.state !== "looking" && <p role="status" className={`circuit-state${blue.state === "lost" ? " is-bad" : ""}`}>{t(`circuit.phone.state.${blue.state}`, { name: blue.name || t("circuit.phone.noName") })}</p>}
      {on ? <button type="button" className="button button-secondary" onClick={() => onAir({ to: "leave", phone: part.id })}>{t("circuit.phone.leave")}</button> : (
        <>
          <h3>{t("circuit.phone.near")}</h3>
          {blue.near.length ? <div className="build-row">{blue.near.map((item) => <button key={item.address} type="button" className="button button-secondary" onClick={() => onAir({ to: "connect", phone: part.id, address: item.address })}>{t("circuit.phone.connect", { name: item.name || t("circuit.phone.noName") })}</button>)}</div> : <p className="build-hint">{t("circuit.phone.near.none")}</p>}
        </>
      )}
      {blue.state === "joined" && blue.items.some((item) => item.flags & (FLAG.write | FLAG.writeQuiet)) && (
        <div className="build-field">
          <label htmlFor={`${id}-text`}>{t("circuit.phone.write")}</label>
          <input id={`${id}-text`} className="input" type="text" autoComplete="off" autoCapitalize="none" maxLength={200} value={text} onChange={(event) => setText(event.target.value)} />
        </div>
      )}
      {blue.state === "joined" && (
        <ul className="air-items">
          {blue.items.map((item) => (
            <li key={item.handle}>
              <strong>{called(item.uuid)}</strong>
              {item.value && <span>{t("circuit.phone.value")}: <span className="air-bytes">{shown(item.value)}</span></span>}
              {item.heard && <span className="build-hint">{t("circuit.phone.listens")}</span>}
              <span className="build-row">
                {(item.flags & FLAG.read) !== 0 && <button type="button" className="button button-secondary" aria-label={`${t("circuit.phone.read")}: ${called(item.uuid)}`} onClick={() => onAir({ to: "read", phone: part.id, handle: item.handle })}>{t("circuit.phone.read")}</button>}
                {(item.flags & (FLAG.write | FLAG.writeQuiet)) !== 0 && <button type="button" className="button button-secondary" aria-label={`${t("circuit.wifi.send")}: ${called(item.uuid)}`} disabled={!text} onClick={() => onAir({ to: "write", phone: part.id, handle: item.handle, bytes: bytesOf(text) })}>{t("circuit.wifi.send")}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {blue.log.length > 0 && <><h3>{t("circuit.phone.log")}</h3><ul className="air-log">{[...blue.log].reverse().map((item, k) => <li key={`${item.at} ${k}`}><span>{item.at.toFixed(1)} s</span> <span className="air-bytes">{shown(item.bytes)}</span></li>)}</ul></>}
    </>
  );
}

function Network({ circuit, names, edit, onAir, air }: Props & { air: AirNow }) {
  const { t } = useT();
  const id = useId();
  const [topic, setTopic] = useState("");
  const [text, setText] = useState("");
  const router = circuit.parts.find((part) => part.kind === "router");
  const to = topic || (air.topics[0] ?? "").replace(/#$/, "test").replace(/\+/g, "test");
  const write = (url: string) => router && edit((now) => patch(now, router.id, (item) => { const old = textOf(item, "answers"); const line = `${url.split("?")[0]} = {"value": 1}`; return { ...item, texts: { ...item.texts, answers: `${old.trim()}${old.trim() ? "\n" : ""}${line}` } }; }));
  const have = router ? textOf(router, "answers") : "";
  const asked = [...air.asked].reverse().slice(0, 8);
  return (
    <div className="air-net">
      {router && air.boards.length === 0 && <p className="build-hint">{t("circuit.wifi.nobody")}</p>}
      <ul className="air-log">{air.boards.map((board) => <li key={`${board.id}${board.ip}`}>{t(board.makes ? "circuit.wifi.boardMakes" : "circuit.wifi.boardIn", { board: names.get(board.id) ?? "", name: board.ssid, ip: board.ip })}</li>)}</ul>
      {asked.length > 0 && (
        <>
          <h3>{t("circuit.wifi.asked")}</h3>
          <ul className="air-log">{asked.map((item, k) => <li key={`${item.at} ${k}`}><span>{item.method} {item.url}</span>{item.body && <span className="air-bytes"> {item.body.slice(0, 200)}</span>}{item.unknown && !have.includes(item.url.split("?")[0]) && <span className="air-unknown"> {t("circuit.wifi.unknown")} {router && asked.findIndex((one) => one.url === item.url) === k && <button type="button" className="button button-secondary" aria-label={`${t("circuit.wifi.write")}: ${item.url}`} onClick={() => write(item.url)}>{t("circuit.wifi.write")}</button>}</span>}</li>)}</ul>
        </>
      )}
      {router && have && <TextFields part={router} edit={edit} />}
      {(air.topics.length > 0 || air.letters.length > 0) && (
        <>
          <h3>{t("circuit.wifi.letters")}</h3>
          <form className="code-row" onSubmit={(event) => { event.preventDefault(); if (!to) return; onAir({ to: "letter", topic: to, bytes: bytesOf(text) }); setText(""); }}>
            <div className="build-field"><label htmlFor={`${id}-topic`}>{t("circuit.wifi.topic")}</label><input id={`${id}-topic`} className="input" type="text" autoComplete="off" autoCapitalize="none" maxLength={100} value={to} onChange={(event) => setTopic(event.target.value)} /></div>
            <div className="build-field code-send"><label htmlFor={`${id}-letter`}>{t("circuit.wifi.message")}</label><input id={`${id}-letter`} className="input" type="text" autoComplete="off" autoCapitalize="none" maxLength={200} value={text} onChange={(event) => setText(event.target.value)} /></div>
            <button type="submit" className="button button-secondary">{t("circuit.wifi.send")}</button>
          </form>
          <ul className="air-log">{[...air.letters].reverse().map((letter, k) => <li key={`${letter.at} ${k}`}><strong>{letter.topic}</strong>: {letter.text} <span className="build-hint">({letter.from === "you" ? t("circuit.wifi.you") : letter.from})</span></li>)}</ul>
        </>
      )}
    </div>
  );
}
