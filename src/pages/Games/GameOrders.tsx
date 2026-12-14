import { useEffect, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { CheckCircle2, Loader2, ListOrdered, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthProvider";

interface CoinOrder {
  id: string;
  orderId: string;
  gameId: string;
  uid: string;
  coin: number;
  type: number;
  rewardType: number;
  balanceBefore: number;
  balanceAfter: number;
  roomId: string;
  createdAt?: Timestamp;
}

interface SupplyOrder {
  id: string;
  orderId: string;
  gameId: string;
  roundId: string;
  uid: string;
  displayId?: string;
  coin: number;
  rewardType: number;
  status: "pending" | "credited" | "rejected" | "already_paid";
  alreadyPaid?: boolean; // set by the server when the game had already paid it
  paidCoin?: number | null;
  createdAt?: Timestamp;
  reviewedBy?: string;
}

const REWARD: Record<number, string> = {
  2: "Normal",
  3: "Piggy bank",
  4: "Daily rank",
  5: "Weekly rank",
  6: "Novice task",
};

/** Same doc id the server uses for an order (game_orders / game_supply_orders). */
const orderDocId = (orderId: string): string | null => {
  const clean = String(orderId ?? "")
    .replace(/\//g, "_")
    .trim();
  return clean.length > 0 && clean.length <= 500 ? clean : null;
};

/** Did the game already pay this order through update_coin? */
type PaidInfo = { paid: true; coin: number } | { paid: false } | { paid: null };

const STATUS_LABEL: Record<SupplyOrder["status"], string> = {
  pending: "pending",
  credited: "credited",
  rejected: "rejected",
  already_paid: "already paid",
};

const fmt = (t?: Timestamp) => (t?.toDate ? t.toDate().toLocaleString() : "—");

export default function GameOrders() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"supply" | "coin">("supply");
  const [supply, setSupply] = useState<SupplyOrder[]>([]);
  const [coin, setCoin] = useState<CoinOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  // orderId -> paid by the game? (looked up for older rows without the server flag)
  const [paidMap, setPaidMap] = useState<Record<string, PaidInfo>>({});

  useEffect(() => {
    const u1 = onSnapshot(
      query(
        collection(db, "game_supply_orders"),
        orderBy("createdAt", "desc"),
        limit(200),
      ),
      (s) => {
        setSupply(
          s.docs.map((d) => ({ id: d.id, ...d.data() }) as SupplyOrder),
        );
        setLoading(false);
      },
      () => setLoading(false),
    );
    const u2 = onSnapshot(
      query(
        collection(db, "game_orders"),
        orderBy("createdAt", "desc"),
        limit(200),
      ),
      (s) =>
        setCoin(s.docs.map((d) => ({ id: d.id, ...d.data() }) as CoinOrder)),
      () => {},
    );
    return () => {
      u1();
      u2();
    };
  }, []);

  // Look up rows the server has not marked yet (orders logged before the flag existed).
  useEffect(() => {
    const todo = supply.filter(
      (o) => o.alreadyPaid === undefined && paidMap[o.orderId] === undefined,
    );
    if (todo.length === 0) return;
    let cancelled = false;
    (async () => {
      const found: Record<string, PaidInfo> = {};
      await Promise.all(
        todo.map(async (o) => {
          const id = orderDocId(o.orderId);
          if (!id) {
            found[o.orderId] = { paid: null };
            return;
          }
          try {
            const snap = await getDoc(doc(db, "game_orders", id));
            found[o.orderId] =
              snap.exists() && Number(snap.data().type) === 2
                ? { paid: true, coin: Number(snap.data().coin) || 0 }
                : { paid: false };
          } catch {
            found[o.orderId] = { paid: null };
          }
        }),
      );
      if (!cancelled) setPaidMap((m) => ({ ...m, ...found }));
    })();
    return () => {
      cancelled = true;
    };
  }, [supply, paidMap]);

  const paidInfo = (o: SupplyOrder): PaidInfo => {
    if (o.alreadyPaid === true)
      return { paid: true, coin: Number(o.paidCoin) || 0 };
    if (o.alreadyPaid === false) return { paid: false };
    return paidMap[o.orderId] ?? { paid: null };
  };

  /**
   * Credits a pending supply order once. Refuses when the game already paid
   * the same order (it is in game_orders), so coins are never paid twice.
   */
  const credit = async (o: SupplyOrder) => {
    setBusy(o.id);
    try {
      const orderId = orderDocId(o.orderId);
      if (!orderId)
        throw new Error("Order ID too long, check this order by hand");
      const paidByGame = await runTransaction(db, async (tx) => {
        const ref = doc(db, "game_supply_orders", o.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || snap.data().status !== "pending")
          throw new Error("Already reviewed");
        const paidSnap = await tx.get(doc(db, "game_orders", orderId));
        if (paidSnap.exists() && Number(paidSnap.data().type) === 2) {
          tx.update(ref, {
            status: "already_paid",
            alreadyPaid: true,
            paidCoin: Number(paidSnap.data().coin) || 0,
            reviewedBy: user?.email || user?.uid || "admin",
            reviewedAt: serverTimestamp(),
          });
          return true;
        }
        const userRef = doc(db, "users", o.uid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error("User not found");
        // Game rewards go to the Game Coin wallet, like every other win.
        tx.update(userRef, { gameCoins: increment(Number(o.coin) || 0) });
        tx.update(ref, {
          status: "credited",
          creditApplied: true,
          reviewedBy: user?.email || user?.uid || "admin",
          reviewedAt: serverTimestamp(),
        });
        return false;
      });
      if (paidByGame) {
        toast.error("Already paid by the game. No coins added.");
      } else {
        toast.success(`${o.coin} Game Coins added`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const reject = async (o: SupplyOrder) => {
    setBusy(o.id);
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "game_supply_orders", o.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || snap.data().status !== "pending")
          throw new Error("Already reviewed");
        tx.update(ref, {
          status: "rejected",
          reviewedBy: user?.email || user?.uid || "admin",
          reviewedAt: serverTimestamp(),
        });
      });
      toast.success("Rejected");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const pending = supply.filter(
    (s) => s.status === "pending" && paidInfo(s).paid !== true,
  ).length;
  const th =
    "px-4 py-3 text-left text-[10px] font-black uppercase tracking-wider text-gray-400";
  const td =
    "px-4 py-3 text-sm dark:text-gray-200 text-gray-800 whitespace-nowrap";

  return (
    <div className="md:p-8 min-h-screen">
      <div className="flex items-center gap-3 mb-8">
        <div className="p-3 rounded-2xl bg-gradient-to-br from-purple-600 to-pink-600">
          <ListOrdered className="text-white" size={26} />
        </div>
        <div>
          <h1 className="text-2xl font-bold dark:text-white text-black">
            Game Orders
          </h1>
          <p className="text-sm text-gray-500">
            Supply orders are only logged. Credit only orders the game has{" "}
            <b>not</b> paid.
          </p>
        </div>
      </div>

      <div className="flex gap-1 p-1 rounded-xl border dark:border-gray-800 w-fit mb-6">
        <button
          onClick={() => setTab("supply")}
          className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === "supply" ? "bg-black text-white dark:bg-white dark:text-black" : "text-gray-500"}`}
        >
          Supply orders{" "}
          {pending > 0 && (
            <span className="ml-1 px-1.5 rounded-full bg-orange-500 text-white text-[10px]">
              {pending}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab("coin")}
          className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === "coin" ? "bg-black text-white dark:bg-white dark:text-black" : "text-gray-500"}`}
        >
          Coin records
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-emerald-500" size={40} />
        </div>
      ) : (
        <div className="rounded-2xl border dark:border-gray-800 overflow-x-auto bg-white dark:bg-white/[0.02]">
          {tab === "supply" ? (
            <table className="w-full">
              <thead className="border-b dark:border-gray-800">
                <tr>
                  <th className={th}>Time</th>
                  <th className={th}>Order</th>
                  <th className={th}>User</th>
                  <th className={th}>Game</th>
                  <th className={th}>Coins</th>
                  <th className={th}>Reward</th>
                  <th className={th}>Paid by game?</th>
                  <th className={th}>Status</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-gray-800">
                {supply.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="text-center py-12 text-gray-500 text-sm"
                    >
                      No supply orders yet
                    </td>
                  </tr>
                )}
                {supply.map((o) => {
                  const p = paidInfo(o);
                  return (
                    <tr key={o.id}>
                      <td className={td}>{fmt(o.createdAt)}</td>
                      <td className={`${td} font-mono text-xs`}>{o.orderId}</td>
                      <td className={td}>
                        {o.displayId ? `ID ${o.displayId}` : o.uid}
                      </td>
                      <td className={td}>{o.gameId}</td>
                      <td className={`${td} font-bold text-emerald-500`}>
                        +{o.coin}
                      </td>
                      <td className={td}>
                        {REWARD[o.rewardType] || o.rewardType}
                      </td>
                      <td className={td}>
                        {p.paid === true ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-sky-500/10 text-sky-500">
                            Yes · +{p.coin}
                          </span>
                        ) : p.paid === false ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-orange-500/10 text-orange-500">
                            Not paid
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">
                            checking…
                          </span>
                        )}
                      </td>
                      <td className={td}>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            o.status === "pending"
                              ? "bg-orange-500/10 text-orange-500"
                              : o.status === "credited"
                                ? "bg-emerald-500/10 text-emerald-500"
                                : o.status === "already_paid"
                                  ? "bg-sky-500/10 text-sky-500"
                                  : "bg-gray-500/10 text-gray-400"
                          }`}
                        >
                          {STATUS_LABEL[o.status] ?? o.status}
                        </span>
                      </td>
                      <td className={td}>
                        {o.status === "pending" && (
                          <div className="flex gap-2">
                            <button
                              disabled={busy === o.id || p.paid !== false}
                              title={
                                p.paid === true
                                  ? "The game already paid this order"
                                  : undefined
                              }
                              onClick={() => credit(o)}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                            >
                              <CheckCircle2 size={13} /> Credit
                            </button>
                            <button
                              disabled={busy === o.id}
                              onClick={() => reject(o)}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg border dark:border-gray-700 text-xs font-bold dark:text-white text-black disabled:opacity-50"
                            >
                              <XCircle size={13} /> Reject
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full">
              <thead className="border-b dark:border-gray-800">
                <tr>
                  <th className={th}>Time</th>
                  <th className={th}>Order</th>
                  <th className={th}>User uid</th>
                  <th className={th}>Game</th>
                  <th className={th}>Change</th>
                  <th className={th}>Game Coin</th>
                  <th className={th}>Room</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-gray-800">
                {coin.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="text-center py-12 text-gray-500 text-sm"
                    >
                      No coin records yet
                    </td>
                  </tr>
                )}
                {coin.map((o) => (
                  <tr key={o.id}>
                    <td className={td}>{fmt(o.createdAt)}</td>
                    <td className={`${td} font-mono text-xs`}>{o.orderId}</td>
                    <td className={`${td} font-mono text-xs`}>{o.uid}</td>
                    <td className={td}>{o.gameId}</td>
                    <td
                      className={`${td} font-bold ${o.type === 1 ? "text-red-500" : "text-emerald-500"}`}
                    >
                      {o.type === 1 ? "-" : "+"}
                      {o.coin}
                    </td>
                    <td className={td}>
                      {o.balanceBefore} → {o.balanceAfter}
                    </td>
                    <td className={td}>{o.roomId || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
