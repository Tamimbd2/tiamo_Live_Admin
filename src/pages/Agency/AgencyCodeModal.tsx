import { useEffect, useRef, useState } from "react";
import { ArrowRight, Hash, Loader2, X } from "lucide-react";
import toast from "react-hot-toast";
import {
  applyCodeChange,
  countCodeWork,
  finishInterruptedChanges,
  planCodeChanges,
  type CodeChange,
} from "../../lib/agencyCode";

/** Gives every agency that still has a long code a 3-digit one. */
export default function AgencyCodeModal({ onClose }: { onClose: () => void }) {
  const [plan, setPlan] = useState<CodeChange[] | null>(null);
  const [work, setWork] = useState(0); // also counts changes that were cut off
  const [status, setStatus] = useState<Record<string, "done" | "failed">>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    Promise.all([planCodeChanges(), countCodeWork()])
      .then(([changes, count]) => {
        setWork(Math.max(count, changes.length));
        setPlan(changes);
      })
      .catch((err) => {
        console.error(err);
        setLoadError(true);
      });
  }, []);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const saveList = (list: CodeChange[]) => {
    const rows = ["name,old code,new code", ...list.map((c) => `"${c.name.replace(/"/g, '""')}",${c.oldCode},${c.newCode}`)];
    const url = URL.createObjectURL(new Blob(["\ufeff" + rows.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `agency-codes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const run = async () => {
    if (!plan || running) return;
    setRunning(true);
    if (plan.length) saveList(plan);
    let failed = 0;
    try {
      await finishInterruptedChanges();
    } catch (err) {
      console.error(err);
      failed++;
    }
    // One after the other, so a problem never leaves many agencies half done.
    for (const change of plan) {
      const key = change.docId || change.oldCode;
      try {
        await applyCodeChange(change);
        setStatus((s) => ({ ...s, [key]: "done" }));
      } catch (err) {
        console.error(`Agency ${change.oldCode}:`, err);
        failed++;
        setStatus((s) => ({ ...s, [key]: "failed" }));
      }
    }
    setRunning(false);
    setFinished(true);
    if (failed) toast.error(`${failed} could not be changed. Open this window again to retry.`);
    else toast.success("All agencies now have a 3-digit code");
  };

  const done = Object.values(status).filter((s) => s === "done").length;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-gray-950 border dark:border-gray-800 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden">
        <div className="p-6 border-b dark:border-gray-800 flex justify-between items-center">
          <h2 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
            <Hash size={20} className="text-blue-500" /> 3-digit agency codes
          </h2>
          <button onClick={onClose} disabled={running} aria-label="Close" className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-40">
            <X size={20} className="text-gray-400" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4">
          {loadError ? (
            <p className="text-sm text-red-500">Could not read the agencies. Close this window and try again.</p>
          ) : !plan ? (
            <p className="text-sm text-gray-500 flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" /> Picking free codes...
            </p>
          ) : (
            <>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                {work === 0
                  ? "Every agency already has a 3-digit code."
                  : plan.length === 0
                  ? "An earlier change was cut off. Press the button to finish it."
                  : `${plan.length} agencies get a new code. Hosts, coins and requests stay with their agency. The list of old and new codes is downloaded when you start.`}
              </p>
              {plan.length > 0 && (
                <div className="max-h-[45vh] overflow-y-auto rounded-2xl border dark:border-gray-800 divide-y dark:divide-gray-800">
                  {plan.map((c) => {
                    const s = status[c.docId || c.oldCode];
                    return (
                      <div key={c.docId || c.oldCode} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <span className="flex-1 truncate font-semibold dark:text-white">{c.name}</span>
                        <span className="font-mono text-gray-500">{c.oldCode}</span>
                        <ArrowRight size={14} className="text-gray-400" />
                        <span className="font-mono font-black text-blue-500">{c.newCode}</span>
                        <span className={`w-12 text-right text-xs font-bold ${s === "failed" ? "text-red-500" : "text-emerald-500"}`}>
                          {s === "done" ? "Done" : s === "failed" ? "Failed" : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
              {finished || work === 0 ? (
                <button onClick={onClose} className="bg-gray-900 dark:bg-gray-800 text-white rounded-2xl py-3 font-bold text-sm">
                  Close
                </button>
              ) : (
                <button onClick={run} disabled={running} className="bg-blue-600 hover:bg-blue-700 disabled:opacity-70 text-white rounded-2xl py-3 font-bold text-sm flex items-center justify-center gap-2">
                  {running && <Loader2 size={16} className="animate-spin" />}
                  {running ? `Changing ${done} of ${plan.length}, keep this page open` : plan.length ? `Change ${plan.length} codes` : "Finish"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
