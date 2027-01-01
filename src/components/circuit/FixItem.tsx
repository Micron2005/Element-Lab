import type { Fix } from "@/lib/circuit/fix";
import type { Msg } from "@/lib/circuit/types";
import type { useT } from "../LocaleProvider";

type Shown = Pick<Fix, "text" | "steps" | "why" | "leaves">;

/** All that a fix changes, said in one go: what the button that does it is called for a screen reader. */
export const fixSaid = (fix: Shown, say: (msg: Msg) => string) => (fix.steps ?? [fix.text]).map((step) => say(step)).join(" ");

/**
 * One fix in the list of fixes, with the button that does it.
 * A fix that is one thing to do is one line. A fix of several is a short numbered list, one thing to a line, and where they are changes
 * that go together, the reason under it. So no line gets longer for there being more of them and each wraps by itself on a narrow screen.
 */
export function FixItem({ fix, say, t, onFix }: { fix: Shown; say: (msg: Msg) => string; t: ReturnType<typeof useT>["t"]; onFix: () => void }) {
  return (
    <li>
      <div>
        {fix.steps ? (
          <>
            <ol className="circuit-fix-steps">{fix.steps.map((step, k) => <li key={k}><strong>{say(step)}</strong></li>)}</ol>
            {fix.why ? <p className="build-hint">{say(fix.why)}</p> : null}
          </>
        ) : <strong>{say(fix.text)}</strong>}
        {fix.leaves?.length ? <p className="build-hint">{t(fix.leaves.length > 1 ? "circuit.fix.leavesMore" : "circuit.fix.leaves", { count: fix.leaves.length })} {say(fix.leaves[0])}</p> : null}
      </div>
      <button type="button" className="button button-primary" aria-label={`${t("circuit.fix.do")}: ${fixSaid(fix, say)}`} onClick={onFix}>{t("circuit.fix.do")}</button>
    </li>
  );
}
