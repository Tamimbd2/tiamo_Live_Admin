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
import { Loader2, Phone, Save, Settings, Video } from "lucide-react";
import toast from "react-hot-toast";

/**
 * Inbox call prices: coins (and synced BDT via appSettings/Withdraw_config
 * `bdtPerLakh`) per minute and the company commission, for voice and video
 * calls. The caller pays at the start of every minute; the commission goes
 * to the company and the rest to the person called.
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
  "w-full p-3.5 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-transparent dark:text-white outline-none focus:ring-2 ring-teal-500/20 font-bold transition-all";
const labelCls = "text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1";

function coinsToBdt(coins: number, bdtPerLakh: number): number {
  if (!Number.isFinite(coins) || !Number.isFinite(bdtPerLakh) || bdtPerLakh <= 0) return 0;
  return (coins / 100000) * bdtPerLakh;
}

function fmtBdt(amount: number): string {
  return `৳${amount.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function bdtToCoins(bdt: number, bdtPerLakh: number): number {
  if (!Number.isFinite(bdt) || bdt < 0 || !Number.isFinite(bdtPerLakh) || bdtPerLakh <= 0) {
    return 0;
  }
  return Math.round((bdt * 100000) / bdtPerLakh);
}

function Split({
  price,
  pct,
  bdtPerLakh,
}: {
  price: number;
  pct: number;
  bdtPerLakh: number;
}) {
  const company = Math.round((price * pct) / 100);
  const receiver = price - company;
  const priceTk = fmtBdt(coinsToBdt(price, bdtPerLakh));
  const receiverTk = fmtBdt(coinsToBdt(receiver, bdtPerLakh));
  const companyTk = fmtBdt(coinsToBdt(company, bdtPerLakh));

  return (
    <div className="mt-3 p-3.5 rounded-2xl bg-gray-50 dark:bg-white/[0.03] border dark:border-gray-800 space-y-1.5 text-xs">
      <div className="flex items-center justify-between text-gray-600 dark:text-gray-300">
        <span>Caller pays / min:</span>
        <span className="font-bold">
          {price.toLocaleString()} coins {bdtPerLakh > 0 && <span className="text-amber-600 dark:text-amber-400">({priceTk})</span>}
        </span>
      </div>
      <div className="flex items-center justify-between text-gray-600 dark:text-gray-300">
        <span>Receiver (person called) gets:</span>
        <span className="font-bold text-teal-600 dark:text-teal-400">
          {receiver.toLocaleString()} coins {bdtPerLakh > 0 && `(${receiverTk})`}
        </span>
      </div>
      <div className="flex items-center justify-between text-gray-600 dark:text-gray-300">
        <span>Company gets:</span>
        <span className="font-bold text-purple-600 dark:text-purple-400">
          {company.toLocaleString()} coins {bdtPerLakh > 0 && `(${companyTk})`}
        </span>
      </div>
    </div>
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
  const [showRateConfig, setShowRateConfig] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [bdtPerLakh, setBdtPerLakh] = useState<number>(0);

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
    const unsub = onSnapshot(doc(db, "appSettings", "Withdraw_config"), (snap) => {
      const d = snap.data();
      if (d) {
        const rate = Number(d.bdtPerLakh ?? 0);
        setBdtPerLakh(Number.isFinite(rate) && rate > 0 ? rate : 0);
      }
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

  const handleSaveWithdrawRate = async () => {
    if (!Number.isFinite(bdtPerLakh) || bdtPerLakh <= 0) {
      return toast.error("Enter a valid BDT rate per 1 Lakh coins");
    }
    setSavingRate(true);
    try {
      await setDoc(
        doc(db, "appSettings", "Withdraw_config"),
        {
          bdtPerLakh: String(bdtPerLakh),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      toast.success("1 Lakh Coins BDT rate updated");
    } catch (e) {
      console.error(e);
      toast.error("Failed to save BDT rate");
    } finally {
      setSavingRate(false);
    }
  };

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

  const audioCompany = Math.round((audioPrice * audioPct) / 100);
  const audioReceiver = audioPrice - audioCompany;
  const videoCompany = Math.round((videoPrice * videoPct) / 100);
  const videoReceiver = videoPrice - videoCompany;

  const audioTkInput = bdtPerLakh > 0 ? Number(coinsToBdt(audioPrice, bdtPerLakh).toFixed(2)) : 0;
  const videoTkInput = bdtPerLakh > 0 ? Number(coinsToBdt(videoPrice, bdtPerLakh).toFixed(2)) : 0;

  return (
    <div className="max-w-5xl mx-auto py-8 px-2 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-teal-500/10 rounded-2xl">
            <Phone className="text-teal-500" size={28} />
          </div>
          <div>
            <h1 className="text-2xl font-bold dark:text-white">Inbox Call Settings</h1>
            <p className="text-sm text-gray-500">
              Set Voice &amp; Video call prices in Taka (৳) or Coins using Withdraw rate (
              {bdtPerLakh > 0 ? `1 Lakh = ${fmtBdt(bdtPerLakh)}` : "Withdraw rate not set"}).
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowRateConfig(!showRateConfig)}
          className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white p-2 rounded-xl border dark:border-gray-800 flex items-center gap-2 text-xs font-bold"
          title="BDT Rate Configuration"
        >
          <Settings size={16} />
          <span>{bdtPerLakh > 0 ? `1L = ${fmtBdt(bdtPerLakh)}` : "Set ৳ Rate"}</span>
        </button>
      </div>

      {showRateConfig && (
        <div className="p-5 bg-white dark:bg-gray-900 rounded-2xl border dark:border-gray-800 shadow-sm">
          <h2 className="text-sm font-bold dark:text-white mb-3">
            BDT Exchange Rate (Synced with Withdraw)
          </h2>
          <div className="flex flex-col sm:flex-row gap-4 items-end">
            <div className="w-full sm:flex-1">
              <label className={labelCls}>Amount in BDT (per 1 Lakh Coins)</label>
              <div className="relative mt-1.5">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400">
                  ৳
                </span>
                <input
                  type="number"
                  min="0"
                  value={bdtPerLakh}
                  onChange={(e) => setBdtPerLakh(Number(e.target.value))}
                  className={`${inputCls} pl-8`}
                />
              </div>
            </div>
            <button
              onClick={handleSaveWithdrawRate}
              disabled={savingRate}
              className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold flex items-center gap-2 disabled:opacity-50"
            >
              {savingRate ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
              <span>Save Rate</span>
            </button>
          </div>
        </div>
      )}

      {/* Withdraw-style Top Summary Cards showing Voice & Video in Taka (৳) + split */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#e28100] rounded-2xl p-5 relative overflow-hidden text-white shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs font-bold uppercase tracking-wider opacity-90">
              Voice Call / Minute
            </p>
            <Phone size={20} className="opacity-80" />
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-3xl font-black">
              {bdtPerLakh > 0 ? fmtBdt(coinsToBdt(audioPrice, bdtPerLakh)) : `${audioPrice.toLocaleString()} coins`}
            </h2>
            {bdtPerLakh > 0 && (
              <span className="text-sm font-bold opacity-90">
                ({audioPrice.toLocaleString()} coins)
              </span>
            )}
          </div>
          <p className="text-xs mt-2 font-semibold opacity-95">
            Receiver gets: {bdtPerLakh > 0 ? fmtBdt(coinsToBdt(audioReceiver, bdtPerLakh)) : `${audioReceiver.toLocaleString()} coins`} · Company gets:{" "}
            {bdtPerLakh > 0 ? fmtBdt(coinsToBdt(audioCompany, bdtPerLakh)) : `${audioCompany.toLocaleString()} coins`}
          </p>
        </div>

        <div className="bg-[#10b981] rounded-2xl p-5 relative overflow-hidden text-white shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs font-bold uppercase tracking-wider opacity-90">
              Video Call / Minute
            </p>
            <Video size={20} className="opacity-80" />
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-3xl font-black">
              {bdtPerLakh > 0 ? fmtBdt(coinsToBdt(videoPrice, bdtPerLakh)) : `${videoPrice.toLocaleString()} coins`}
            </h2>
            {bdtPerLakh > 0 && (
              <span className="text-sm font-bold opacity-90">
                ({videoPrice.toLocaleString()} coins)
              </span>
            )}
          </div>
          <p className="text-xs mt-2 font-semibold opacity-95">
            Receiver gets: {bdtPerLakh > 0 ? fmtBdt(coinsToBdt(videoReceiver, bdtPerLakh)) : `${videoReceiver.toLocaleString()} coins`} · Company gets:{" "}
            {bdtPerLakh > 0 ? fmtBdt(coinsToBdt(videoCompany, bdtPerLakh)) : `${videoCompany.toLocaleString()} coins`}
          </p>
        </div>
      </div>

      <div className="space-y-6 bg-white dark:bg-gray-900 p-7 rounded-[2rem] border dark:border-gray-800 shadow-sm">
        <label className="flex items-center gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            className="w-5 h-5 accent-teal-600"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span className="font-bold dark:text-white">Calls are on</span>
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4 p-5 rounded-3xl border dark:border-gray-800">
            <div className="flex items-center gap-2 font-bold dark:text-white">
              <Phone size={18} className="text-teal-500" /> Voice call
            </div>
            {bdtPerLakh > 0 && (
              <div>
                <label className={labelCls}>Taka (৳) per minute</label>
                <div className="relative mt-1.5">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400">
                    ৳
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className={`${inputCls} pl-8`}
                    value={audioTkInput}
                    onChange={(e) => setAudioPrice(bdtToCoins(Number(e.target.value), bdtPerLakh))}
                  />
                </div>
              </div>
            )}
            <div>
              <label className={labelCls}>Coins per minute</label>
              <input
                type="number"
                min="0"
                className={`${inputCls} mt-1.5`}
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
                className={`${inputCls} mt-1.5`}
                value={audioPct}
                onChange={(e) => setAudioPct(Number(e.target.value))}
              />
              <Split price={audioPrice} pct={audioPct} bdtPerLakh={bdtPerLakh} />
            </div>
          </div>

          <div className="space-y-4 p-5 rounded-3xl border dark:border-gray-800">
            <div className="flex items-center gap-2 font-bold dark:text-white">
              <Video size={18} className="text-purple-500" /> Video call
            </div>
            {bdtPerLakh > 0 && (
              <div>
                <label className={labelCls}>Taka (৳) per minute</label>
                <div className="relative mt-1.5">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400">
                    ৳
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className={`${inputCls} pl-8`}
                    value={videoTkInput}
                    onChange={(e) => setVideoPrice(bdtToCoins(Number(e.target.value), bdtPerLakh))}
                  />
                </div>
              </div>
            )}
            <div>
              <label className={labelCls}>Coins per minute</label>
              <input
                type="number"
                min="0"
                className={`${inputCls} mt-1.5`}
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
                className={`${inputCls} mt-1.5`}
                value={videoPct}
                onChange={(e) => setVideoPct(Number(e.target.value))}
              />
              <Split price={videoPrice} pct={videoPct} bdtPerLakh={bdtPerLakh} />
            </div>
          </div>
        </div>

        <button
          disabled={saving}
          onClick={save}
          className="w-full py-4 dark:bg-teal-900 bg-gray-200 hover:bg-gray-100 dark:hover:bg-teal-800 dark:text-white rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all active:scale-[0.98] disabled:opacity-50"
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
                {calls.map((c) => {
                  const total = c.totalCharged ?? 0;
                  const recv = c.calleeEarned ?? 0;
                  const comp = c.companyEarned ?? 0;
                  return (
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
                      <td className="py-2 pr-3 text-right">
                        {total.toLocaleString()}
                        {bdtPerLakh > 0 && (
                          <span className="block text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                            → {fmtBdt(coinsToBdt(total, bdtPerLakh))}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right text-teal-600">
                        {recv.toLocaleString()}
                        {bdtPerLakh > 0 && (
                          <span className="block text-[11px] font-semibold">
                            → {fmtBdt(coinsToBdt(recv, bdtPerLakh))}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right text-purple-600">
                        {comp.toLocaleString()}
                        {bdtPerLakh > 0 && (
                          <span className="block text-[11px] font-semibold">
                            → {fmtBdt(coinsToBdt(comp, bdtPerLakh))}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
