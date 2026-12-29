import React, { useState, useEffect, useMemo, useRef } from "react";
import { matchesSearch } from "../../utils/userSearch";
import { type HostKind, type Rates, parseKind, ratesFrom, requestTaka } from "../../utils/withdrawRates";
import { db } from "../../lib/firebase";
import { 
  collection, onSnapshot, query, orderBy, doc, runTransaction, increment,
  getDoc, getDocs, setDoc, serverTimestamp, deleteDoc, where, type FieldValue
} from "firebase/firestore";
import { Trash2, Check, Copy, Mic, Settings, Save, Loader2, Video } from "lucide-react";
import toast from "react-hot-toast";

interface Withdrawal {
  id: string;
  userId: string;
  amount: number;
  paymentMethod?: string;
  accountNumber?: string;
  accountDetails?: string;
  status: "pending" | "approved" | "rejected";
  createdAt?: { toDate?: () => Date } | null;
  /** Video or audio host. */
  kind: HostKind | null;
  /** Taka and rate fixed when it was approved. */
  paidBdt?: number;
  paidRate?: number;
  refunded?: boolean;
  refundedAmount?: number;
  userContext?: {
    displayName?: string;
    displayId?: string;
    photoUrl?: string;
  };
}

interface HostInfo {
  displayName?: string;
  displayId?: string;
  photoUrl?: string;
  kind: HostKind | null;
}

/** The host's name and the type they chose when applying to an agency. */
async function loadHost(userId: string): Promise<HostInfo> {
  const snap = await getDoc(doc(db, "users", userId));
  const u = snap.data() || {};
  let kind = parseKind(u.hostType);
  if (!kind) {
    // Approved before the type was saved on the account: newest request.
    const reqs = await getDocs(query(collection(db, "HostRequests"), where("applicantId", "==", userId)));
    let newest = -1;
    reqs.docs.forEach((d) => {
      const r = d.data();
      const k = parseKind(r.liveType);
      const at = r.createdAt?.toMillis?.() ?? 0;
      if (r.status === "approved" && k && at > newest) {
        newest = at;
        kind = k;
      }
    });
  }
  return {
    displayName: u.displayName || u.name,
    displayId: u.displayId || u.uid,
    photoUrl: u.photoUrl || u.avatar,
    kind,
  };
}

const taka = (n: number) => `৳${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export default function WithdrawManager() {
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Search inputs
  const [searchQuery, setSearchQuery] = useState("");
  const [appliedSearchQuery, setAppliedSearchQuery] = useState("");
  
  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState("");

  // Settings
  const [rates, setRates] = useState<Rates>({ audio: 0, video: 0 });
  const [rateInput, setRateInput] = useState<Record<HostKind, string>>({ audio: "", video: "" });
  const [kindFilter, setKindFilter] = useState<"all" | HostKind>("all");
  // One read per host, however often the list changes.
  const hosts = useRef(new Map<string, Promise<HostInfo>>());
  const [isWithdrawEnabled, setIsWithdrawEnabled] = useState<boolean>(true);
  const [isSavingRate, setIsSavingRate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "WithdrawRequests"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(
      q,
      async (snap) => {
        const data = await Promise.all(
          snap.docs.map(async (d) => {
            const docData = d.data();
            let host: HostInfo | undefined;
            if (docData.userId) {
              try {
                let pending = hosts.current.get(docData.userId);
                if (!pending) {
                  pending = loadHost(docData.userId);
                  hosts.current.set(docData.userId, pending);
                }
                host = await pending;
              } catch (e) {
                hosts.current.delete(docData.userId);
                console.error("Error fetching user for withdrawal", e);
              }
            }
            const userContext = docData.userContext?.displayName ? docData.userContext : host || {};
            return {
              ...docData,
              id: d.id,
              amount: docData.diamonds || docData.amount || 0,
              // The type from the agency application; older app versions let the
              // host pick one here, so that one only counts without the other.
              kind: host?.kind ?? parseKind(docData.liveType),
              userContext,
            } as Withdrawal;
          })
        );
        setWithdrawals(data);
        setLoading(false);
      },
      (error) => {
        console.error(error);
        toast.error("Failed to sync withdrawals");
        setLoading(false);
      }
    );

    const settingsUnsubscribe = onSnapshot(doc(db, "appSettings", "Withdraw_config"), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        const r = ratesFrom(data);
        setRates(r);
        setRateInput({ audio: r.audio ? String(r.audio) : "", video: r.video ? String(r.video) : "" });
        setIsWithdrawEnabled(data.isWithdrawEnabled ?? true);
      }
    });

    return () => {
      unsubscribe();
      settingsUnsubscribe();
    };
  }, []);

  /** An approved request keeps its taka when the rate changes later. */
  const statusUpdate = (id: string, status: string) => {
    const w = withdrawals.find((x) => x.id === id);
    const update: Record<string, FieldValue | string | number | boolean | null> = { status, updatedAt: serverTimestamp() };
    if (status === "approved" && w?.kind && rates[w.kind] > 0) {
      update.paidBdt = requestTaka({ ...w, status: "pending" }, rates);
      update.paidRate = rates[w.kind];
      update.paidKind = w.kind;
    }
    return update;
  };

  /** Transitions a pending request; rejecting refunds the deducted coins once. */
  const processStatus = async (id: string, status: "approved" | "rejected"): Promise<boolean> => {
    const reqRef = doc(db, "WithdrawRequests", id);
    return runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) return false;
      const data = reqSnap.data();
      if ((data.status || "pending") !== "pending") return false;

      const update = statusUpdate(id, status);
      if (status === "rejected" && data.refunded !== true) {
        const refundAmount = Math.max(0, Number(data.diamonds ?? data.amount ?? 0));
        const uid = String(data.userId || "");
        if (uid && refundAmount > 0) {
          const userRef = doc(db, "users", uid);
          const userSnap = await tx.get(userRef);
          if (userSnap.exists()) {
            tx.update(userRef, { balance: increment(refundAmount) });
            update.refunded = true;
            update.refundedAmount = refundAmount;
            update.refundedAt = serverTimestamp();
          }
        }
      }

      tx.update(reqRef, update);
      return true;
    });
  };

  const copyNumber = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`Copied ${value}`);
    } catch {
      toast.error("Could not copy");
    }
  };

  const handleUpdateStatus = async (id: string, status: "approved" | "rejected") => {
    const loadingToast = toast.loading(`Marking as ${status}...`);
    try {
      const updated = await processStatus(id, status);
      if (!updated) {
        toast.error("Request already processed", { id: loadingToast });
        return;
      }
      toast.success(
        status === "rejected"
          ? "Withdrawal rejected and coins refunded"
          : "Withdrawal approved successfully",
        { id: loadingToast }
      );
    } catch (error) {
      console.error(error);
      toast.error(`Failed to update status`, { id: loadingToast });
    }
  };

  const handleBulkAction = async () => {
    if (selectedIds.size === 0) {
      toast.error("Please select at least one item.");
      return;
    }
    if (!bulkAction || bulkAction === "----------") {
      toast.error("Please select an action.");
      return;
    }

    if (!window.confirm(`Are you sure you want to ${bulkAction} ${selectedIds.size} request(s)?`)) {
      return;
    }

    try {
      const ids = Array.from(selectedIds);
      if (bulkAction === "delete") {
        await Promise.all(ids.map((id) => deleteDoc(doc(db, "WithdrawRequests", id))));
        toast.success(`Successfully deleted ${ids.length} request(s)`);
      } else {
        const nextStatus = bulkAction as "approved" | "rejected";
        const results = await Promise.all(ids.map((id) => processStatus(id, nextStatus)));
        const count = results.filter(Boolean).length;
        toast.success(
          nextStatus === "rejected"
            ? `Rejected ${count} pending request(s) and refunded coins`
            : `Approved ${count} pending request(s)`
        );
      }
      setSelectedIds(new Set());
      setBulkAction("");
    } catch (error) {
      console.error("Error with bulk action:", error);
      toast.error("Bulk action failed");
    }
  };

  const handleClearApproved = async () => {
    const approved = withdrawals.filter(w => w.status === "approved");
    if (approved.length === 0) {
      toast.error("No approved records to clear.");
      return;
    }
    if (!window.confirm(`Are you sure you want to delete all ${approved.length} approved records permanently?`)) {
      return;
    }
    
    try {
      const promises = approved.map(w => deleteDoc(doc(db, "WithdrawRequests", w.id)));
      await Promise.all(promises);
      toast.success(`Cleared ${approved.length} approved records.`);
    } catch (err) {
      console.error(err);
      toast.error("Failed to clear records.");
    }
  };

  const handleSaveRate = async () => {
    const audio = Number(rateInput.audio);
    const video = Number(rateInput.video);
    if (!(audio > 0) || !(video > 0)) {
      toast.error("Please enter the taka for both audio and video");
      return;
    }
    setIsSavingRate(true);
    const tid = toast.loading("Saving configuration...");
    try {
      await setDoc(doc(db, "appSettings", "Withdraw_config"), {
        audioBdtPerLakh: audio,
        videoBdtPerLakh: video,
        isWithdrawEnabled,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      toast.success("Settings updated successfully", { id: tid });
      setShowSettings(false);
    } catch (error) {
      console.error(error);
      toast.error("Failed to update settings", { id: tid });
    } finally {
      setIsSavingRate(false);
    }
  };

  const filteredWithdrawals = useMemo(() => {
    return withdrawals.filter(w => {
      let matches = kindFilter === "all" || w.kind === kindFilter;
      if (matches && appliedSearchQuery) {
         matches = matchesSearch(appliedSearchQuery, {
            ids: [w.userContext?.displayId, w.id],
            text: [w.userContext?.displayName],
            numbers: [w.accountNumber],
         });
      }
      return matches;
    });
  }, [withdrawals, appliedSearchQuery, kindFilter]);

  const pendingAmount = useMemo(() => {
    return withdrawals.filter(w => w.status === "pending").reduce((acc, w) => acc + (Number(w.amount) || 0), 0);
  }, [withdrawals]);

  const approvedAmount = useMemo(() => {
    return withdrawals.filter(w => w.status === "approved").reduce((acc, w) => acc + (Number(w.amount) || 0), 0);
  }, [withdrawals]);

  const sumTaka = (status: string) =>
    withdrawals
      .filter((w) => w.status === status)
      .reduce((acc, w) => acc + (requestTaka(w, rates) ?? 0), 0);

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(new Set(filteredWithdrawals.map((w) => w.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelectOne = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  return (
    <div className="p-4 md:p-8 max-w-[1400px] mx-auto min-h-[calc(100vh-64px)] font-sans">
      
      {/* Rates: taka per lakh for audio and video hosts */}
      <div className="mb-6 p-5 bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold dark:text-white">Withdraw rate (1 lakh coins)</h2>
          <button onClick={() => setShowSettings(!showSettings)} title="More settings" className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-2">
            <Settings size={18} />
          </button>
        </div>
        <div className="flex flex-col md:flex-row gap-4 md:items-end">
          {(["audio", "video"] as HostKind[]).map((kind) => (
            <div key={kind} className="w-full md:flex-1">
              <label htmlFor={`rate-${kind}`} className="text-sm font-bold text-gray-600 dark:text-gray-300 mb-2 flex items-center gap-2">
                {kind === "audio" ? <Mic size={16} className="text-green-600" /> : <Video size={16} className="text-rose-600" />}
                {kind === "audio" ? "Audio Live: 1 lakh =" : "Video Live: 1 lakh ="}
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-gray-400">৳</span>
                <input
                  id={`rate-${kind}`}
                  type="number"
                  min="0"
                  placeholder="0"
                  value={rateInput[kind]}
                  onChange={(e) => setRateInput((r) => ({ ...r, [kind]: e.target.value }))}
                  className="w-full pl-8 pr-4 py-3 rounded-xl border dark:border-gray-700 bg-gray-50 dark:bg-gray-900 outline-none focus:ring-2 ring-blue-500 font-bold dark:text-white"
                />
              </div>
            </div>
          ))}
          <button
            onClick={handleSaveRate}
            disabled={isSavingRate}
            className="px-8 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50 h-[50px]"
          >
            {isSavingRate ? <Loader2 className="animate-spin" size={20} /> : <Save size={20} />}
            Save
          </button>
        </div>
        {showSettings && (
          <div className="mt-4 flex items-center gap-4">
            <span className="text-sm font-bold text-gray-700 dark:text-gray-300">Enable Withdrawals</span>
            <button
              onClick={() => setIsWithdrawEnabled(!isWithdrawEnabled)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                isWithdrawEnabled ? "bg-blue-500" : "bg-gray-300 dark:bg-gray-600"
              }`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${isWithdrawEnabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
        )}
      </div>

      {/* Top Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <div className="bg-[#e28100] rounded-xl p-6 relative overflow-hidden flex justify-between items-center text-white">
          <div>
            <p className="text-sm font-semibold mb-1 opacity-90">Pending Amount</p>
            <h2 className="text-4xl font-bold flex items-center gap-2">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-90">
                <path d="M6 3h12l4 6-10 13L2 9z"/>
                <path d="M12 22V9"/>
                <path d="M2 9h20"/>
                <path d="M6 3l6 6"/>
                <path d="M18 3l-6 6"/>
              </svg>
              {pendingAmount.toLocaleString()}
            </h2>
            <p className="text-lg font-bold mt-1">{taka(sumTaka("pending"))}</p>
          </div>
          <svg width="100" height="100" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="absolute -right-6 -bottom-6 opacity-20">
            <path d="M6 3h12l4 6-10 13L2 9z"/>
          </svg>
        </div>

        <div className="bg-[#10b981] rounded-xl p-6 relative overflow-hidden flex justify-between items-center text-white">
          <div>
            <p className="text-sm font-semibold mb-1 opacity-90">Approved Amount</p>
            <h2 className="text-4xl font-bold flex items-center gap-2">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-90">
                <path d="M6 3h12l4 6-10 13L2 9z"/>
                <path d="M12 22V9"/>
                <path d="M2 9h20"/>
                <path d="M6 3l6 6"/>
                <path d="M18 3l-6 6"/>
              </svg>
              {approvedAmount.toLocaleString()}
            </h2>
            <p className="text-lg font-bold mt-1">{taka(sumTaka("approved"))}</p>
          </div>
          <button 
            onClick={handleClearApproved}
            className="w-10 h-10 bg-red-500 hover:bg-red-600 rounded-full flex items-center justify-center absolute top-4 right-4 shadow-lg transition-colors z-10"
          >
            <Trash2 size={18} className="text-white" />
          </button>
        </div>
      </div>

      {/* Search Rows */}
      <div className="space-y-3 mb-6">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            placeholder="Search ID, Name, Account..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 px-4 py-2 border border-gray-200 dark:border-gray-700 rounded bg-white dark:bg-gray-800 focus:outline-none focus:border-blue-500 text-sm dark:text-white"
          />
          <button 
            onClick={() => setAppliedSearchQuery(searchQuery)}
            className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded font-semibold text-sm transition-colors"
          >
            Search
          </button>
          <div className="flex rounded overflow-hidden border border-gray-200 dark:border-gray-700">
            {(["all", "audio", "video"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKindFilter(k)}
                className={`px-4 py-2 text-sm font-semibold capitalize ${
                  kindFilter === k ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bulk Action */}
      <div className="flex flex-col sm:flex-row gap-3 mb-2 items-center">
        <select 
          value={bulkAction}
          onChange={(e) => setBulkAction(e.target.value)}
          className="w-full sm:w-64 border border-gray-200 dark:border-gray-700 rounded bg-white dark:bg-gray-800 px-3 py-2 text-sm focus:outline-none dark:text-white"
        >
          <option value="">----------</option>
          <option value="approved">Approve Selected</option>
          <option value="rejected">Reject Selected</option>
          <option value="delete">Delete Selected</option>
        </select>
        <button 
          onClick={handleBulkAction}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded font-semibold text-sm transition-colors"
        >
          Go
        </button>
      </div>
      
      <div className="text-gray-500 text-sm mb-4">
        {selectedIds.size} of {filteredWithdrawals.length} selected
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead>
            <tr className="bg-[#ffe4e6] dark:bg-rose-950/30 text-blue-600 dark:text-blue-400 text-sm font-semibold">
              <th className="p-4 w-12 text-center">
                <input
                  type="checkbox"
                  onChange={handleSelectAll}
                  checked={selectedIds.size === filteredWithdrawals.length && filteredWithdrawals.length > 0}
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
              </th>
              <th className="p-4">ID</th>
              <th className="p-4">User Name</th>
              <th className="p-4">Type</th>
              <th className="p-4">Number</th>
              <th className="p-4 text-right">Coins</th>
              <th className="p-4 text-right">Taka</th>
              <th className="p-4">Date</th>
              <th className="p-4 text-center">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-gray-500">
                  <Loader2 className="animate-spin inline mr-2" size={20} /> Loading...
                </td>
              </tr>
            ) : filteredWithdrawals.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-gray-500">
                  No withdrawals found.
                </td>
              </tr>
            ) : (
              filteredWithdrawals.map((withdrawal, index) => {
                const amountTaka = requestTaka(withdrawal, rates);
                const rate = withdrawal.status === "approved" && withdrawal.paidRate
                  ? withdrawal.paidRate
                  : withdrawal.kind ? rates[withdrawal.kind] : 0;
                const number = withdrawal.accountNumber || withdrawal.accountDetails || "";

                return (
                  <tr
                    key={withdrawal.id}
                    className={`border-b border-gray-100 dark:border-gray-800 text-sm ${
                      index % 2 === 0 ? "bg-white dark:bg-gray-900" : "bg-gray-50 dark:bg-gray-800/50"
                    }`}
                  >
                    <td className="p-4 text-center align-middle">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(withdrawal.id)}
                        onChange={() => handleSelectOne(withdrawal.id)}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                    </td>
                    <td className="p-4 font-bold text-gray-900 dark:text-gray-100 align-middle">
                      {withdrawal.userContext?.displayId || withdrawal.userId}
                    </td>
                    <td className="p-4 font-semibold text-gray-800 dark:text-gray-200 align-middle max-w-xs truncate">
                      {withdrawal.userContext?.displayName || "Unknown"}
                    </td>
                    <td className="p-4 align-middle">
                      <span className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-1 rounded ${
                        withdrawal.kind === "audio"
                          ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                          : withdrawal.kind === "video"
                            ? "bg-[#ffe4e6] text-rose-600 dark:bg-rose-900/30 dark:text-rose-400"
                            : "bg-gray-100 text-gray-500 dark:bg-gray-800"
                      }`}>
                        {withdrawal.kind === "audio" ? <Mic size={13} /> : withdrawal.kind === "video" ? <Video size={13} /> : null}
                        {withdrawal.kind === "audio" ? "Audio" : withdrawal.kind === "video" ? "Video" : "Not set"}
                      </span>
                    </td>
                    <td className="p-4 align-middle">
                      <span className="text-indigo-600 dark:text-indigo-400 text-xs font-bold uppercase">
                        {withdrawal.paymentMethod || "Unknown"}
                      </span>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="font-bold text-gray-900 dark:text-gray-100">{number || "-"}</span>
                        {number && (
                          <button
                            onClick={() => copyNumber(number)}
                            title="Copy number"
                            aria-label={`Copy ${number}`}
                            className="p-1.5 rounded bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400"
                          >
                            <Copy size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="p-4 text-right align-middle font-bold text-blue-600 dark:text-blue-400">
                      💎 {Number(withdrawal.amount).toLocaleString()}
                    </td>
                    <td className="p-4 text-right align-middle">
                      <div className="font-bold text-base text-green-600 dark:text-green-400">
                        {amountTaka === null || !rate ? "-" : taka(amountTaka)}
                      </div>
                      {rate > 0 && <div className="text-xs text-gray-500">1 lakh = {taka(rate)}</div>}
                    </td>
                    <td className="p-4 align-middle text-xs text-gray-500">
                      {withdrawal.createdAt?.toDate?.().toLocaleString() ?? "-"}
                    </td>
                    <td className="p-4 text-center align-middle">
                      {withdrawal.status === "approved" ? (
                        <div className="w-8 h-8 rounded-full bg-[#10b981] mx-auto flex items-center justify-center text-white">
                          <Check size={16} strokeWidth={3} />
                        </div>
                      ) : withdrawal.status === "rejected" ? (
                        <div className="inline-flex flex-col items-center gap-1">
                          <span className="px-3 py-1 bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 rounded-full text-xs font-bold inline-block">
                            Rejected
                          </span>
                          {withdrawal.refunded && (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Coins refunded
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          <button
                            onClick={() => handleUpdateStatus(withdrawal.id, "approved")}
                            className="bg-green-500 hover:bg-green-600 text-white px-3 py-1.5 rounded font-bold text-xs transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleUpdateStatus(withdrawal.id, "rejected")}
                            className="bg-red-500 hover:bg-red-600 text-white px-3 py-1.5 rounded font-bold text-xs transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
