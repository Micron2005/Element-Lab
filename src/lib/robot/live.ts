import type { Programs } from "../circuit/live";
import { ideas, type Idea } from "./better";
import type { Frame, Ran, Robot } from "./types";

export type Ask = { run: number; robot: Robot; programs: Programs; trial: boolean };
export type Reply = { run: number; frames: Frame[] } | { run: number; ran: Ran; progress: number } | { run: number; fault: string };

/** An idea that was tried: it does the job, or it only gets closer. */
export interface Tried extends Idea { works: boolean; gain: number }
export interface Runner {
  run: (robot: Robot, programs: Programs) => void;
  stop: () => void;
}
interface On {
  frames: (frames: Frame[]) => void;
  ran: (robot: Robot, ran: Ran) => void;
  /** Ideas that helped so far, and how many are still to be tried. */
  tried: (robot: Robot, tried: Tried[], left: number) => void;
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
    let left = todo.length;
    const tell = () => on.tried(robot, [...found].sort((a, b) => Number(b.works) - Number(a.works) || b.gain - a.gain), left);
    tell();
    const next = (worker: Worker) => {
      const idea = todo.shift();
      if (!idea) return end(worker);
      busy.set(worker, idea);
      worker.postMessage({ run: mine, robot: idea.robot, programs, trial: true } satisfies Ask);
    };
    const busy = new Map<Worker, Idea>();
    const done = (worker: Worker) => { left -= 1; tell(); next(worker); };
    const many = Math.min(3, todo.length, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    for (let k = 0; k < many; k += 1) next(make(mine, (reply, worker) => {
      if ("frames" in reply) return;
      if ("ran" in reply) {
        const works = reply.ran.report.verdict === "pass";
        if (works || reply.progress > base + 0.05) found.push({ ...busy.get(worker)!, works, gain: reply.progress });
      }
      done(worker);
    }, (_, worker) => { end(worker); left -= 1; tell(); }));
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
    stop,
  };
}
