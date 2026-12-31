import type { Programs } from "../circuit/live";
import { ideas, type Idea } from "./better";
import { oftenOf, realOne, TIMES, type Often } from "./differs";
import type { Frame, Ran, Report, Robot } from "./types";

export type Ask = { run: number; robot: Robot; programs: Programs; trial: boolean; /** Other numbers give other sensors and other small errors. */ seed?: number };
export type Reply = { run: number; frames: Frame[] } | { run: number; ran: Ran; progress: number } | { run: number; fault: string };

/** An idea that was tried: it does the job, or it only gets closer. */
export interface Tried extends Idea { works: boolean; gain: number; /** Its place among the ideas: the first is what the report thinks of first. */ order?: number }
/**
 * The order in which tried ideas are shown: those that do the job first, in the order in which they were thought of, so that what answers the cause comes
 * before what only happens to work too. Then those that only get closer, the closest first. Which one was done trying first has no say.
 */
export const worthFirst = (a: Tried, b: Tried) => Number(b.works) - Number(a.works) || (a.works ? 0 : b.gain - a.gain) || (a.order ?? 0) - (b.order ?? 0);
export interface Runner {
  run: (robot: Robot, programs: Programs) => void;
  /** Tries it several times, each time as one that was really built. */
  often: (robot: Robot, programs: Programs) => void;
  stop: () => void;
}
interface On {
  frames: (frames: Frame[]) => void;
  ran: (robot: Robot, ran: Ran) => void;
  /** Ideas that helped so far, and how many are still to be tried. */
  tried: (robot: Robot, tried: Tried[], left: number) => void;
  often: (often: Often) => void;
  fault: (why: string) => void;
}

/** Runs a robot out of sight of the page. When it fails, what may help is tried, a few at the same time. */
export function startRunner(on: On): Runner {
  let run = 0;
  let workers: Worker[] = [];
  const stop = () => { run += 1; for (const worker of workers) worker.terminate(); workers = []; };
  const make = (mine: number, answer: (reply: Reply, worker: Worker) => void, failed: (why: string, worker: Worker) => void) => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => { if (run === mine && data.run === mine) answer(data, worker); };
    worker.onerror = (event) => { event.preventDefault(); if (run === mine) failed(event.message || "worker", worker); };
    workers.push(worker);
    return worker;
  };
  const end = (worker: Worker) => { worker.terminate(); workers = workers.filter((item) => item !== worker); };

  const tryAll = (mine: number, robot: Robot, programs: Programs, ran: Ran, base: number) => {
    const todo = ideas(robot, ran.report);
    const found: Tried[] = [];
    const tell = (left: number) => on.tried(robot, [...found].sort(worthFirst), left);
    tell(todo.length);
    pool(mine, todo.map((idea) => ({ robot: idea.robot })), programs, (k, reply, left) => {
      if (reply) {
        const works = reply.ran.report.verdict === "pass";
        if (works || reply.progress > base + 0.05) found.push({ ...todo[k], works, gain: reply.progress, order: k });
      }
      tell(left);
    });
  };
  /** Runs them all, a few at the same time. One that breaks down is left out. */
  const pool = (mine: number, todo: { robot: Robot; seed?: number }[], programs: Programs, answer: (k: number, reply: { ran: Ran; progress: number } | null, left: number) => void) => {
    let place = 0;
    let left = todo.length;
    const busy = new Map<Worker, number>();
    const next = (worker: Worker) => {
      if (place >= todo.length) return end(worker);
      busy.set(worker, place);
      worker.postMessage({ run: mine, ...todo[place++], programs, trial: true } satisfies Ask);
    };
    const one = () => next(make(mine, (reply, worker) => {
      if ("frames" in reply) return;
      answer(busy.get(worker)!, "ran" in reply ? reply : null, left -= 1);
      next(worker);
    }, (_, worker) => { end(worker); answer(busy.get(worker)!, null, left -= 1); if (place < todo.length) one(); }));
    const many = Math.min(3, todo.length, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    for (let k = 0; k < many; k += 1) one();
  };
  return {
    run: (robot, programs) => {
      stop();
      const mine = run;
      make(mine, (reply, worker) => {
        if ("frames" in reply) return on.frames(reply.frames);
        end(worker);
        if ("fault" in reply) return on.fault(reply.fault);
        on.ran(robot, reply.ran);
        const { verdict, where } = reply.ran.report;
        if (verdict === "fail" && where !== "fault") tryAll(mine, robot, programs, reply.ran, reply.progress);
      }, (why, worker) => { end(worker); on.fault(why); }).postMessage({ run: mine, robot, programs, trial: false } satisfies Ask);
    },
    often: (robot, programs) => {
      stop();
      const reports: Report[] = [];
      on.often(oftenOf(reports, TIMES));
      pool(run, Array.from({ length: TIMES }, (_, k) => ({ robot: realOne(robot, k + 1), seed: k + 2 })), programs, (_, reply, left) => {
        if (reply) reports.push(reply.ran.report);
        on.often(oftenOf(reports, left));
      });
    },
    stop,
  };
}
