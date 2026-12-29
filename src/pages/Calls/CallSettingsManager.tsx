import { useEffect, useState } from "react";
import { db } from "../../lib/firebase";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from "firebase/firestore";
import { Loader2, Phone, Save, Video } from "lucide-react";
import toast from "react-hot-toast";

/**
 * Inbox call prices: coins per minute and the company commission, for voice
 * and video calls. The caller pays at the start of every minute; the
 * commission goes to the company and the rest to the person called.
 * Stored in appSettings/call_settings and read by the startCall function.
 */
type CallRow = {
  id: string;
  type?: string;
  status?: string;
  callerName?: string;
  calleeName?: string;
  minutesCharged?: number;
  totalCharged?: number;
  calleeEarned?: number;
  companyEarned?: number;
  durationSec?: number;
  createdAt?: Timestamp;
  endReason?: string;
};

const inputCls =
  "w-full p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-transparent dark:text-white outline-none focus:ring-2 ring-teal-500/20 font-bold transition-all";
const labelCls = "text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1";

function Split({ price, pct }: { price: number; pct: number }) {
  const company = Math.round((price * pct) / 100);
  const receiver = price - company;
  return (
    <p className="text-xs text-gray-500 mt-2 ml-1">
      Every minute: caller pays <b>{price.toLocaleString()}</b> · person called gets{" "}
      <b className="text-teal-600">{receiver.toLocaleString()}</b> · company gets{" "}
      <b className="text-purple-600">{company.toLocaleString()}</b>
    </p>
  );
}

function fmtDuration(sec?: number) {
  if (!sec) return "-";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function CallSettingsManager() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [audioPrice, setAudioPrice] = useState(2000);
  const [audioPct, setAudioPct] = useState(50);
  const [videoPrice, setVideoPrice] = useState(4000);
  const [videoPct, setVideoPct] = useState(50);
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [callsError, setCallsError] = useState("");

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "appSettings", "call_settings"), (snap) => {
      const d = snap.data();
      if (d) {
        setEnabled(d.enabled !== false);
        setAudioPrice(Number(d.audioPricePerMin ?? 2000));
        setAudioPct(Number(d.audioCommissionPercent ?? 50));
        setVideoPrice(Number(d.videoPricePerMin ?? 4000));
        setVideoPct(Number(d.videoCommissionPercent ?? 50));
      }
      setLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(collection(db, "calls"), orderBy("createdAt", "desc"), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setCalls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallRow, "id">) })));
        setCallsError("");
      },
      (e) => setCallsError(e.message),
    );
    return () => unsub();
  }, []);

  const save = async () => {
    const bad = (n: number) => !Number.isFinite(n) || n < 0;
    if (bad(audioPrice) || bad(videoPrice)) return toast.error("Price can not be negative");
    if (bad(audioPct) || bad(videoPct) || audioPct > 100 || videoPct > 100) {
      return toast.error("Commission must be 0 to 100 %");
    }
    setSaving(true);
    const tid = toast.loading("Saving call settings...");
    try {
      await setDoc(
        doc(db, "appSettings", "call_settings"),
        {
          enabled,
          audioPricePerMin: Math.floor(audioPrice),
          audioCommissionPercent: audioPct,
          videoPricePerMin: Math.floor(videoPrice),
          videoCommissionPercent: videoPct,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      toast.success("Call settings saved", { id: tid });
    } catch (e) {
      console.error(e);
      toast.error("Failed to save", { id: tid });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="animate-spin text-gray-400" size={40} />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto py-10 space-y-8">
      <div className="flex items-center gap-3">
        <div className="p-3 bg-teal-500/10 rounded-2xl">
          <Phone className="text-teal-500" size={28} />
        </div>
        <div>
          <h1 className="text-2xl font-bold dark:text-white">Inbox Call Settings</h1>
          <p className="text-sm text-gray-500">
            Coins per minute for voice and video calls. The caller pays at the start of every minute,
            the company keeps the commission and the rest goes to the person called. Hosts and locked
            IDs can not make calls.
          </p>
        </div>
      </div>

      <div className="space-y-8 bg-white dark:bg-gray-900 p-8 rounded-[2.5rem] border dark:border-gray-800 shadow-sm">
        <label className="flex items-center gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            className="w-5 h-5 accent-teal-600"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span className="font-bold dark:text-white">Calls are on</span>
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-4 p-6 rounded-3xl border dark:border-gray-800">
            <div className="flex items-center gap-2 font-bold dark:text-white">
              <Phone size={18} className="text-teal-500" /> Voice call
            </div>
            <div>
              <label className={labelCls}>Coins per minute</label>
              <input
                type="number"
                min="0"
                className={`${inputCls} mt-2`}
                value={audioPrice}
                onChange={(e) => setAudioPrice(Number(e.target.value))}
              />
            </div>
            <div>
              <label className={labelCls}>Company commission (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                className={`${inputCls} mt-2`}
                value={audioPct}
                onChange={(e) => setAudioPct(Number(e.target.value))}
              />
              <Split price={audioPrice} pct={audioPct} />
            </div>
          </div>

          <div className="space-y-4 p-6 rounded-3xl border dark:border-gray-800">
            <div className="flex items-center gap-2 font-bold dark:text-white">
              <Video size={18} className="text-purple-500" /> Video call
            </div>
            <div>
              <label className={labelCls}>Coins per minute</label>
              <input
                type="number"
                min="0"
                className={`${inputCls} mt-2`}
                value={videoPrice}
                onChange={(e) => setVideoPrice(Number(e.target.value))}
              />
            </div>
            <div>
              <label className={labelCls}>Company commission (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                className={`${inputCls} mt-2`}
                value={videoPct}
                onChange={(e) => setVideoPct(Number(e.target.value))}
              />
              <Split price={videoPrice} pct={videoPct} />
            </div>
          </div>
        </div>

        <button
          disabled={saving}
          onClick={save}
          className="w-full py-5 dark:bg-teal-900 bg-gray-200 hover:bg-gray-100 dark:hover:bg-teal-800 dark:text-white rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all active:scale-[0.98] disabled:opacity-50"
        >
          {saving ? <Loader2 className="animate-spin" size={24} /> : (<><Save size={22} /><span>Save Settings</span></>)}
        </button>
      </div>

      <div className="bg-white dark:bg-gray-900 p-6 rounded-[2rem] border dark:border-gray-800 shadow-sm">
        <h2 className="font-bold text-lg dark:text-white mb-4">Recent calls</h2>
        {callsError ? (
          <p className="text-sm text-red-500">Could not load calls: {callsError}</p>
        ) : calls.length === 0 ? (
          <p className="text-sm text-gray-500">No calls yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b dark:border-gray-800">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Caller</th>
                  <th className="py-2 pr-3">Called</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Length</th>
                  <th className="py-2 pr-3 text-right">Minutes</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 pr-3 text-right">Receiver</th>
                  <th className="py-2 text-right">Company</th>
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => (
                  <tr key={c.id} className="border-b last:border-0 dark:border-gray-800 dark:text-gray-200">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {c.createdAt ? c.createdAt.toDate().toLocaleString() : "-"}
                    </td>
                    <td className="py-2 pr-3">{c.type === "video" ? "Video" : "Voice"}</td>
                    <td className="py-2 pr-3">{c.callerName || "-"}</td>
                    <td className="py-2 pr-3">{c.calleeName || "-"}</td>
                    <td className="py-2 pr-3">
                      {c.status}
                      {c.endReason === "no_coins" ? " (no coins)" : ""}
                    </td>
                    <td className="py-2 pr-3">{fmtDuration(c.durationSec)}</td>
                    <td className="py-2 pr-3 text-right">{c.minutesCharged ?? 0}</td>
                    <td className="py-2 pr-3 text-right">{(c.totalCharged ?? 0).toLocaleString()}</td>
                    <td className="py-2 pr-3 text-right text-teal-600">{(c.calleeEarned ?? 0).toLocaleString()}</td>
                    <td className="py-2 text-right text-purple-600">{(c.companyEarned ?? 0).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
