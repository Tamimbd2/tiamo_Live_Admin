import { useState } from "react";
import { Hash, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { agencyWithCode, isThreeDigitCode, setAgencyCode } from "../../lib/agencyCode";

/** Changes an agency's code. Works on its own, apart from the form's Save. */
export default function AgencyCodeField({ docId, onChanged }: { docId: string; onChanged: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<string | null>(null);

  const check = async () => {
    if (!isThreeDigitCode(code) || code === docId || busy) return;
    setBusy(true);
    try {
      const other = await agencyWithCode(code);
      setQuestion(
        other
          ? `${code} belongs to ${other.name}. That agency will get a new random code. Continue?`
          : `Change the code from ${docId} to ${code}?`
      );
    } catch (err) {
      console.error(err);
      toast.error("Could not check this code");
    } finally {
      setBusy(false);
    }
  };

  const change = async () => {
    if (busy) return;
    setBusy(true);
    const tid = toast.loading("Changing the code, keep this page open...");
    try {
      const moved = await setAgencyCode(docId, code);
      toast.success(
        moved ? `Code is now ${code}. ${moved.otherName} got ${moved.otherCode}.` : `Code is now ${code}`,
        { id: tid, duration: 10000 }
      );
      onChanged();
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Code change failed", { id: tid });
      setBusy(false);
      setQuestion(null);
    }
  };

  return (
    <div>
      <label htmlFor="agency-code" className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
        Agency code
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Hash size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            id="agency-code"
            type="text"
            inputMode="numeric"
            maxLength={3}
            value={code}
            disabled={busy}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ""));
              setQuestion(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // Enter would save the whole form
              check();
            }}
            placeholder={`Now ${docId}. Type a new 3-digit code`}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-sm font-semibold dark:text-white outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />
        </div>
        <button
          type="button"
          onClick={question ? change : check}
          disabled={busy || !isThreeDigitCode(code) || code === docId}
          className={`px-4 rounded-xl text-sm font-bold text-white disabled:opacity-40 flex items-center gap-2 ${
            question ? "bg-amber-500 hover:bg-amber-600" : "bg-blue-600 hover:bg-blue-700"
          }`}
        >
          {busy && <Loader2 size={14} className="animate-spin" />}
          {question ? "Yes, change" : "Change code"}
        </button>
      </div>
      {question && <p className="mt-2 text-xs font-semibold text-amber-600 dark:text-amber-400">{question}</p>}
    </div>
  );
}
