import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query, Timestamp, where, type QueryConstraint } from "firebase/firestore";
import {
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Crown,
  Gamepad2,
  Loader2,
  Mic,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";
import { getFunctions, httpsCallable } from "firebase/functions";
import app, { db } from "../../lib/firebase";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Period = "today" | "7d" | "30d" | "all";
const PERIODS: { key: Period; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "all", label: "All time" },
];

/** First day of the period as YYYY-MM-DD in Bangladesh time (the day the server counts by). */
function fromDayKey(p: Period): string | undefined {
  if (p === "all") return undefined;
  const back = p === "7d" ? 6 : p === "30d" ? 29 : 0;
  const ms = Date.now() + 6 * 3600 * 1000 - back * 24 * 3600 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}
function periodStart(p: Period): Timestamp | null {
  const day = fromDayKey(p);
  return day ? Timestamp.fromDate(new Date(`${day}T00:00:00+06:00`)) : null;
}

/** While people are playing, game totals are read again at most this often (longer periods read more days). */
const REFRESH_MS: Record<Period, number> = { today: 4000, "7d": 6000, "30d": 15000, all: 20000 };

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const full = (n: number) => Math.round(n).toLocaleString();
const short = (n: number) => {
  const a = Math.abs(n);
  const s = n < 0 ? "-" : "";
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${s}${(a / 1e3).toFixed(1)}K`;
  return `${s}${Math.round(a).toLocaleString()}`;
};
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

type Group = "user" | "host" | "agency" | "reseller";
const GROUPS: { key: Group; label: string; icon: React.ReactNode; color: string; bar: string }[] = [
  { key: "user", label: "Normal users", icon: <Users size={18} />, color: "text-sky-500", bar: "bg-sky-500" },
  { key: "host", label: "Hosts", icon: <Mic size={18} />, color: "text-pink-500", bar: "bg-pink-500" },
  { key: "agency", label: "Agency owners", icon: <Building2 size={18} />, color: "text-violet-500", bar: "bg-violet-500" },
  { key: "reseller", label: "Resellers", icon: <ShoppingBag size={18} />, color: "text-amber-500", bar: "bg-amber-500" },
];

/** One group per user, so no coin is counted twice: reseller > agency > host > user. */
function groupOf(u: Record<string, unknown>): Group {
  if (u.role === "reseller" || u.isReseller === true || u.isreseller === true) return "reseller";
  if (u.isAgency === true || u.role === "agency") return "agency";
  if (u.isHost === true || u.ishost === true || u.role === "host") return "host";
  return "user";
}

interface Holder {
  id: string;
  name: string;
  displayId: string;
  photo: string;
  group: Group;
  /** Everything the account holds: main balance + Game Coin. */
  coins: number;
  gameCoins: number;
}
interface GameRow {
  gameId: string;
  name: string;
  icon: string;
  bets: number;
  betCount: number;
  wins: number;
  winCount: number;
}
interface Sale {
  from: string;
  to: string;
  amount: number;
}
interface ResellerRow {
  id: string;
  name: string;
  displayId: string;
  sold: number;
  sales: number;
  /** Coins moved to another reseller: not a sale, the coins are still for sale. */
  toResellers: number;
  balance: number;
}

// Daily game totals kept by the server (Cloud Functions getGameStats / rebuildGameStats).
type Totals = { bets: number; betCount: number; wins: number; winCount: number };
interface GameStats {
  total: Totals;
  games: Record<string, Totals>;
  days: number;
  liveSince: number;
  rebuiltAt: number;
  rebuiltOrders: number;
}
const fns = getFunctions(app, "us-central1");
const getGameStatsFn = httpsCallable<{ fromDay?: string }, GameStats>(fns, "getGameStats");
const rebuildGameStatsFn = httpsCallable<void, { ok: boolean; rebuiltOrders?: number; already?: boolean }>(
  fns,
  "rebuildGameStats",
  { timeout: 540_000 },
);

// ---------------------------------------------------------------------------
// Small UI pieces
// ---------------------------------------------------------------------------

function Card({
  label,
  value,
  sub,
  icon,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ReactNode;
  tone?: "default" | "good" | "bad" | "gold";
}) {
  const ring = {
    default: "from-slate-500/10 to-slate-500/0 text-slate-500",
    good: "from-emerald-500/15 to-emerald-500/0 text-emerald-500",
    bad: "from-rose-500/15 to-rose-500/0 text-rose-500",
    gold: "from-amber-500/15 to-amber-500/0 text-amber-500",
  }[tone];
  return (
    <div className="relative overflow-hidden p-5 rounded-2xl border dark:border-gray-800 bg-white dark:bg-white/[0.02]">
      <div className={`absolute inset-0 bg-gradient-to-br ${ring} pointer-events-none`} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-gray-500 text-[11px] font-bold uppercase tracking-wider mb-1">{label}</p>
          <h2 className="text-2xl md:text-3xl font-semibold dark:text-white text-black truncate" title={value}>
            {value}
          </h2>
          {sub && <p className="text-xs text-gray-500 mt-1">{sub}</p>}
        </div>
        <div className={`p-2.5 rounded-xl bg-white/60 dark:bg-white/5 ${ring.split(" ").pop()}`}>{icon}</div>
      </div>
    </div>
  );
}

function Section({ title, hint, icon, children }: { title: string; hint?: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-emerald-500">{icon}</span>
        <h2 className="text-lg font-bold dark:text-white text-black">{title}</h2>
      </div>
      {hint && <p className="text-xs text-gray-500 mb-4">{hint}</p>}
      {children}
    </section>
  );
}

const th = "px-4 py-3 text-left text-[10px] font-black uppercase tracking-wider text-gray-400";
const td = "px-4 py-3 text-sm dark:text-gray-200 text-gray-800 whitespace-nowrap";

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function CoinReport() {
  const [period, setPeriod] = useState<Period>("today");
  const [reloadKey, setReloadKey] = useState(0); // Refresh button

  // Games + reseller sales (follow the period)
  const [gameLoading, setGameLoading] = useState(true);
  const [gameError, setGameError] = useState("");
  const [totals, setTotals] = useState<Totals>({ bets: 0, betCount: 0, wins: 0, winCount: 0 });
  const [statsInfo, setStatsInfo] = useState<{ liveSince: number; rebuiltAt: number; rebuiltOrders: number } | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [gameStats, setGameStats] = useState<Record<string, Totals>>({});
  const [games, setGames] = useState<Record<string, { name: string; icon: string }>>({});
  const [lastBetAt, setLastBetAt] = useState<number | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [salesError, setSalesError] = useState("");

  // Coins held right now (not tied to the period)
  const [holdLoading, setHoldLoading] = useState(true);
  const [holders, setHolders] = useState<Holder[]>([]);
  const [holdError, setHoldError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [holdersPage, setHoldersPage] = useState(1);
  const [holdersSearch, setHoldersSearch] = useState("");

  // Every account's balance, live. Changes are grouped so the page redraws at most once a second.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest: Holder[] = [];
    const show = () => {
      timer = null;
      setHolders(latest);
      setUpdatedAt(new Date());
      setHoldLoading(false);
    };
    const stop = onSnapshot(
      collection(db, "users"),
      (snap) => {
        setHoldError("");
        latest = snap.docs.map((d) => {
          const u = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            name: String(u.displayName || u.name || u.userName || "User"),
            displayId: String(u.displayId ?? ""),
            photo: String(u.photoUrl || u.profilePic || ""),
            group: groupOf(u),
            coins: num(u.balance) + num(u.gameCoins),
            gameCoins: num(u.gameCoins),
          };
        });
        if (!timer) timer = setTimeout(show, 1000);
      },
      (e) => {
        console.error(e);
        setHoldLoading(false);
        setHoldError(`Live coins stopped updating. ${e.message}`);
      },
    );
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Game names and icons, live.
  useEffect(
    () =>
      onSnapshot(
        collection(db, "games"),
        (snap) => {
          const map: Record<string, { name: string; icon: string }> = {};
          snap.docs.forEach((d) => {
            const g = d.data() as Record<string, unknown>;
            if (!g.gameId) return;
            const id = String(g.gameId);
            map[id] = { name: String(g.name || g.title || `Game ${id}`), icon: String(g.iconUrl || "") };
          });
          setGames(map);
        },
        (e) => console.error(e),
      ),
    [],
  );

  const fetchTotals = useCallback(async (p: Period) => (await getGameStatsFn({ fromDay: fromDayKey(p) })).data, []);

  const showTotals = useCallback((stats: GameStats) => {
    setGameStats(stats.games || {});
    setTotals({
      bets: num(stats.total?.bets),
      betCount: num(stats.total?.betCount),
      wins: num(stats.total?.wins),
      winCount: num(stats.total?.winCount),
    });
    setStatsInfo({ liveSince: num(stats.liveSince), rebuiltAt: num(stats.rebuiltAt), rebuiltOrders: num(stats.rebuiltOrders) });
  }, []);

  // Game totals, live: the newest game order is watched, and each new one
  // reads the server's totals again (grouped, and paused in a hidden tab).
  useEffect(() => {
    let stopped = false;
    let busy = false;
    let dirty = false; // something new since the last read
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      timer = null;
      if (stopped || busy) return;
      if (document.hidden) {
        dirty = true;
        return;
      }
      busy = true;
      dirty = false;
      try {
        const stats = await fetchTotals(period);
        if (stopped) return; // another period was picked meanwhile
        showTotals(stats);
        setGameError("");
      } catch (e) {
        if (stopped) return;
        dirty = true;
        setGameError(`Could not load game totals. ${e instanceof Error ? e.message : String(e)}`);
        console.error(e);
      } finally {
        busy = false;
        if (!stopped) {
          setGameLoading(false);
          if (dirty) plan();
        }
      }
    };
    const plan = () => {
      dirty = true;
      if (!stopped && !busy && !timer) timer = setTimeout(load, REFRESH_MS[period]);
    };

    setGameLoading(true);
    load();
    const stop = onSnapshot(
      query(collection(db, "game_orders"), orderBy("createdAt", "desc"), limit(1)),
      (snap) => {
        const at = snap.docs[0]?.data().createdAt as Timestamp | undefined;
        if (at) setLastBetAt(at.toMillis());
        plan();
      },
      (e) => {
        console.error(e);
        setGameError(`Live game updates stopped. ${e.message}`);
      },
    );
    const onVisible = () => {
      if (!document.hidden && dirty && !timer) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      stop();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [period, reloadKey, fetchTotals, showTotals]);

  // Reseller transfers in the period, live.
  useEffect(() => {
    const c: QueryConstraint[] = [];
    const start = periodStart(period);
    if (start) c.push(where("timestamp", ">=", start));
    return onSnapshot(
      query(collection(db, "reseller_transactions"), ...c),
      (snap) => {
        setSalesError("");
        setSales(
          snap.docs.map((d) => {
            const t = d.data();
            return { from: String(t.senderId || ""), to: String(t.receiverId || ""), amount: num(t.amount) };
          }),
        );
      },
      (e) => {
        console.error(e);
        setSalesError(`Could not load reseller sales. ${e.message}`);
      },
    );
  }, [period, reloadKey]);

  // Redraw "last bet … ago" every few seconds.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  /** One time: count all old game orders into the daily totals. */
  const rebuild = async () => {
    setRebuilding(true);
    const id = toast.loading("Adding old game history… this can take 1–3 minutes");
    try {
      const r = await rebuildGameStatsFn();
      toast.success(
        r.data.already ? "Old history was already added" : `Added ${full(r.data.rebuiltOrders || 0)} old game orders`,
        { id },
      );
      setReloadKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed", { id });
    } finally {
      setRebuilding(false);
    }
  };

  // --- derived numbers ---
  const profit = totals.bets - totals.wins; // what users lost overall = platform's win
  const payout = pct(totals.wins, totals.bets);

  const byGroup = useMemo(() => {
    const out: Record<Group, { coins: number; people: number }> = {
      user: { coins: 0, people: 0 },
      host: { coins: 0, people: 0 },
      agency: { coins: 0, people: 0 },
      reseller: { coins: 0, people: 0 },
    };
    holders.forEach((h) => {
      out[h.group].coins += h.coins;
      out[h.group].people += 1;
    });
    return out;
  }, [holders]);
  const allCoins = GROUPS.reduce((s, g) => s + byGroup[g.key].coins, 0);
  const allGameCoins = useMemo(() => holders.reduce((s, h) => s + h.gameCoins, 0), [holders]);
  const gameRows: GameRow[] = useMemo(() => {
    const ids = new Set([...Object.keys(games), ...Object.keys(gameStats)]);
    return [...ids]
      .map((id) => {
        const g = gameStats[id];
        return {
          gameId: id,
          name: games[id]?.name ?? `Game ${id}`,
          icon: games[id]?.icon ?? "",
          bets: num(g?.bets),
          betCount: num(g?.betCount),
          wins: num(g?.wins),
          winCount: num(g?.winCount),
        };
      })
      .sort((a, b) => b.bets - a.bets || a.name.localeCompare(b.name));
  }, [games, gameStats]);
  const HOLDERS_PER_PAGE = 10;
  const sortedHolders = useMemo(
    () =>
      [...holders]
        .sort((a, b) => b.coins - a.coins)
        .map((h, idx) => ({ ...h, rank: idx + 1 })),
    [holders],
  );
  const filteredHolders = useMemo(() => {
    const q = holdersSearch.trim().toLowerCase();
    if (!q) return sortedHolders;
    return sortedHolders.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.displayId.toLowerCase().includes(q) ||
        h.id.toLowerCase().includes(q),
    );
  }, [sortedHolders, holdersSearch]);
  const totalHolderPages = Math.max(
    1,
    Math.ceil(filteredHolders.length / HOLDERS_PER_PAGE),
  );
  const currentHoldersPage = Math.min(holdersPage, totalHolderPages);
  const pagedHolders = useMemo(() => {
    const start = (currentHoldersPage - 1) * HOLDERS_PER_PAGE;
    return filteredHolders.slice(start, start + HOLDERS_PER_PAGE);
  }, [filteredHolders, currentHoldersPage]);
  const holderPageNumbers = useMemo<(number | "ellipsis")[]>(() => {
    if (totalHolderPages <= 7) {
      return Array.from({ length: totalHolderPages }, (_, i) => i + 1);
    }
    const items: (number | "ellipsis")[] = [1];
    const start = Math.max(2, currentHoldersPage - 1);
    const end = Math.min(totalHolderPages - 1, currentHoldersPage + 1);
    if (start > 2) items.push("ellipsis");
    for (let p = start; p <= end; p += 1) items.push(p);
    if (end < totalHolderPages - 1) items.push("ellipsis");
    items.push(totalHolderPages);
    return items;
  }, [totalHolderPages, currentHoldersPage]);

  const { resellerRows, sold, soldCount, toResellers } = useMemo(() => {
    const byId = new Map(holders.map((h) => [h.id, h]));
    const rows: Record<string, ResellerRow> = {};
    const rowOf = (id: string) => {
      const h = byId.get(id);
      return (rows[id] ??= {
        id,
        name: h?.name || id,
        displayId: h?.displayId || "",
        sold: 0,
        sales: 0,
        toResellers: 0,
        balance: h?.coins ?? 0,
      });
    };
    // Every reseller is listed, even with no sales in the period.
    holders.filter((h) => h.group === "reseller").forEach((h) => rowOf(h.id));
    let sold = 0;
    let soldCount = 0;
    let toResellers = 0;
    sales.forEach((t) => {
      const row = rowOf(t.from);
      if (byId.get(t.to)?.group === "reseller") {
        row.toResellers += t.amount;
        toResellers += t.amount;
      } else {
        row.sold += t.amount;
        row.sales += 1;
        sold += t.amount;
        soldCount += 1;
      }
    });
    return {
      resellerRows: Object.values(rows).sort((a, b) => b.sold - a.sold || b.balance - a.balance),
      sold,
      soldCount,
      toResellers,
    };
  }, [holders, sales]);

  const periodLabel = PERIODS.find((p) => p.key === period)?.label ?? "";
  const ago = lastBetAt ? Math.max(0, Math.round((now - lastBetAt) / 1000)) : null;
  const agoText =
    ago === null ? "" : ago < 10 ? "just now" : ago < 60 ? `${ago}s ago` : ago < 3600 ? `${Math.floor(ago / 60)}m ago` : `${Math.floor(ago / 3600)}h ago`;
  const isLive = !gameError && !holdError && !salesError;
  const groupLabel = (g: Group) => GROUPS.find((x) => x.key === g)?.label ?? g;

  return (
    <div className="md:p-8 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-2xl bg-gradient-to-br from-purple-600 to-pink-600">
            <BarChart3 className="text-white" size={26} />
          </div>
          <div>
            <h1 className="text-2xl font-bold dark:text-white text-black">Coin Report</h1>
            <p className="text-sm text-gray-500">Games, coins held by every group, and reseller sales.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold ${
              isLive ? "bg-emerald-500/10 text-emerald-600" : "bg-amber-500/10 text-amber-600"
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${isLive ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`} />
            {isLive ? "Live" : "Not live"}
            {agoText && <span className="font-medium opacity-80">· last bet {agoText}</span>}
          </span>
          <div className="flex gap-1 p-1 rounded-xl border dark:border-gray-800">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold ${
                  period === p.key ? "bg-black text-white dark:bg-white dark:text-black" : "text-gray-500"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="p-2.5 rounded-xl border dark:border-gray-800 text-gray-500 hover:text-emerald-500"
            title="Refresh"
          >
            <RefreshCw size={18} className={gameLoading || holdLoading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Games */}
      <Section
        title={`Games · ${periodLabel}`}
        icon={<Gamepad2 size={20} />}
        hint="Bets are coins users spent in games. Wins are coins the games paid back. Platform win = bets − wins (the users' total loss)."
      >
        {gameError && (
          <div className="mb-4 p-3 rounded-xl bg-amber-500/10 text-amber-600 text-sm font-medium">{gameError}</div>
        )}
        {statsInfo && !statsInfo.rebuiltAt && (
          <div className="mb-4 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-amber-600">Old game history is not counted yet</p>
              <p className="text-xs text-gray-500">
                Press once to add every past game order to the report. New bets and wins are counted automatically after that.
              </p>
            </div>
            <button
              onClick={rebuild}
              disabled={rebuilding}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 text-white text-sm font-bold disabled:opacity-50"
            >
              {rebuilding ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              {rebuilding ? "Adding…" : "Add old history"}
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
          <Card
            label="Users bet"
            value={short(totals.bets)}
            sub={`${full(totals.bets)} coins · ${full(totals.betCount)} bets`}
            icon={<Coins size={20} />}
          />
          <Card
            label="Users won"
            value={short(totals.wins)}
            sub={`${full(totals.wins)} coins · ${full(totals.winCount)} wins`}
            icon={<Trophy size={20} />}
            tone="gold"
          />
          <Card
            label={profit >= 0 ? "Platform win (users lost)" : "Platform loss (users won)"}
            value={short(Math.abs(profit))}
            sub={`${full(Math.abs(profit))} coins`}
            icon={profit >= 0 ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
            tone={profit >= 0 ? "good" : "bad"}
          />
          <Card
            label="Paid back"
            value={`${payout.toFixed(1)}%`}
            sub="Wins ÷ bets (lower = more platform win)"
            icon={<BarChart3 size={20} />}
          />
        </div>

        <div className="rounded-2xl border dark:border-gray-800 overflow-x-auto bg-white dark:bg-white/[0.02]">
          <table className="w-full">
            <thead className="border-b dark:border-gray-800">
              <tr>
                <th className={th}>Game</th>
                <th className={th}>Users bet</th>
                <th className={th}>Users won</th>
                <th className={th}>Platform win</th>
                <th className={th}>Paid back</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-gray-800">
              {gameLoading && gameRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center">
                    <Loader2 className="animate-spin text-emerald-500 inline" size={26} />
                  </td>
                </tr>
              ) : (
                gameRows.map((g) => {
                  const p = g.bets - g.wins;
                  return (
                    <tr key={g.gameId} className={gameLoading ? "opacity-50" : ""}>
                      <td className={td}>
                        <div className="flex items-center gap-3">
                          {g.icon ? (
                            <img src={g.icon} alt="" className="w-9 h-9 rounded-lg object-cover" />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                              <Gamepad2 size={16} className="text-emerald-500" />
                            </div>
                          )}
                          <div>
                            <p className="font-bold">{g.name}</p>
                            <p className="text-[11px] text-gray-400">ID {g.gameId}</p>
                          </div>
                        </div>
                      </td>
                      <td className={td}>
                        {full(g.bets)} <span className="text-[11px] text-gray-400">({full(g.betCount)})</span>
                      </td>
                      <td className={td}>
                        {full(g.wins)} <span className="text-[11px] text-gray-400">({full(g.winCount)})</span>
                      </td>
                      <td className={`${td} font-bold ${p >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                        {p >= 0 ? "+" : "-"}
                        {full(Math.abs(p))}
                      </td>
                      <td className={td}>{g.bets > 0 ? `${pct(g.wins, g.bets).toFixed(1)}%` : "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Coins held */}
      <Section
        title="Coins held right now"
        icon={<Coins size={20} />}
        hint={`Live main balance + Game Coin of every account${updatedAt ? ` · updated ${updatedAt.toLocaleTimeString()}` : ""}. Each account is counted once: reseller, then agency owner, then host, then normal user.`}
      >
        {holdLoading && holders.length === 0 ? (
          <div className="flex justify-center py-12">
            <Loader2 className="animate-spin text-emerald-500" size={32} />
          </div>
        ) : (
          <>
            <div className="relative overflow-hidden p-6 rounded-2xl mb-4 bg-gradient-to-br from-purple-600 to-pink-600 text-white">
              <div className="absolute -right-6 -top-6 opacity-15">
                <Coins size={150} />
              </div>
              <p className="text-xs font-bold uppercase tracking-wider opacity-80">All coins in the app</p>
              <h2 className="text-4xl font-bold mt-1">{full(allCoins)}</h2>
              <p className="text-sm opacity-80 mt-1">{full(holders.length)} accounts</p>
              <div className="flex flex-wrap gap-2 mt-4">
                <span className="px-3 py-1.5 rounded-lg bg-white/15 text-sm font-bold">Main balance {full(allCoins - allGameCoins)}</span>
                <span className="px-3 py-1.5 rounded-lg bg-white/15 text-sm font-bold">Game Coin {full(allGameCoins)}</span>
              </div>
              <div className="flex h-2.5 rounded-full overflow-hidden mt-5 bg-white/20">
                {GROUPS.map((g) => (
                  <div key={g.key} className={g.bar} style={{ width: `${pct(byGroup[g.key].coins, allCoins)}%` }} />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
              {GROUPS.map((g) => (
                <div key={g.key} className="p-5 rounded-2xl border dark:border-gray-800 bg-white dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between mb-2">
                    <span className={`flex items-center gap-2 text-sm font-bold ${g.color}`}>
                      {g.icon} {g.label}
                    </span>
                    <span className="text-xs font-bold text-gray-400">{pct(byGroup[g.key].coins, allCoins).toFixed(1)}%</span>
                  </div>
                  <h3 className="text-2xl font-semibold dark:text-white text-black" title={full(byGroup[g.key].coins)}>
                    {short(byGroup[g.key].coins)}
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">
                    {full(byGroup[g.key].coins)} coins · {full(byGroup[g.key].people)} accounts
                  </p>
                  <div className="h-1.5 rounded-full bg-gray-100 dark:bg-white/5 mt-3 overflow-hidden">
                    <div className={`h-full ${g.bar}`} style={{ width: `${pct(byGroup[g.key].coins, allCoins)}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border dark:border-gray-800 overflow-x-auto bg-white dark:bg-white/[0.02]">
              <div className="px-4 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Crown size={16} className="text-amber-500" />
                  <p className="text-sm font-bold dark:text-white text-black">
                    Coin holders ({full(filteredHolders.length)})
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={holdersSearch}
                    onChange={(e) => {
                      setHoldersSearch(e.target.value);
                      setHoldersPage(1);
                    }}
                    placeholder="Search name or ID..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border dark:border-gray-800 bg-transparent text-xs dark:text-white text-black outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              <table className="w-full">
                <thead className="border-b dark:border-gray-800">
                  <tr>
                    <th className={th}>#</th>
                    <th className={th}>Account</th>
                    <th className={th}>Type</th>
                    <th className={th}>Coins</th>
                    <th className={th}>In Game Coin</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-gray-800">
                  {pagedHolders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-sm text-gray-500">
                        No matching accounts
                      </td>
                    </tr>
                  ) : (
                    pagedHolders.map((h) => (
                      <tr key={h.id}>
                        <td className={`${td} font-bold text-gray-400`}>{h.rank}</td>
                        <td className={td}>
                          <div className="flex items-center gap-3">
                            {h.photo.startsWith("http") ? (
                              <img src={h.photo} alt="" className="w-8 h-8 rounded-full object-cover" />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-white/10" />
                            )}
                            <div>
                              <p className="font-bold">{h.name}</p>
                              <p className="text-[11px] text-gray-400">{h.displayId ? `ID ${h.displayId}` : h.id}</p>
                            </div>
                          </div>
                        </td>
                        <td className={td}>
                          <span className={`text-xs font-bold ${GROUPS.find((g) => g.key === h.group)?.color}`}>{groupLabel(h.group)}</span>
                        </td>
                        <td className={`${td} font-bold`}>{full(h.coins)}</td>
                        <td className={td}>{h.gameCoins > 0 ? full(h.gameCoins) : "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {filteredHolders.length > 0 && (
                <div className="border-t dark:border-gray-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-gray-500">
                    Showing{" "}
                    <span className="font-bold dark:text-gray-200 text-gray-800">
                      {full((currentHoldersPage - 1) * HOLDERS_PER_PAGE + 1)}–
                      {full(Math.min(currentHoldersPage * HOLDERS_PER_PAGE, filteredHolders.length))}
                    </span>{" "}
                    of <span className="font-bold dark:text-gray-200 text-gray-800">{full(filteredHolders.length)}</span> users
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHoldersPage(Math.max(1, currentHoldersPage - 1))}
                      disabled={currentHoldersPage <= 1}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border dark:border-gray-800 text-xs font-bold text-gray-600 dark:text-gray-300 hover:border-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ChevronLeft size={14} />
                      Previous
                    </button>
                    {holderPageNumbers.map((item, idx) =>
                      item === "ellipsis" ? (
                        <span key={`e-${idx}`} className="px-1.5 text-xs text-gray-400">
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setHoldersPage(item)}
                          className={`min-w-[30px] px-2 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            item === currentHoldersPage
                              ? "bg-emerald-500 text-white"
                              : "border dark:border-gray-800 text-gray-600 dark:text-gray-300 hover:border-emerald-500"
                          }`}
                        >
                          {item}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      onClick={() => setHoldersPage(Math.min(totalHolderPages, currentHoldersPage + 1))}
                      disabled={currentHoldersPage >= totalHolderPages}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border dark:border-gray-800 text-xs font-bold text-gray-600 dark:text-gray-300 hover:border-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Next
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </Section>

      {/* Reseller sales */}
      <Section
        title={`Reseller sales · ${periodLabel}`}
        icon={<ShoppingBag size={20} />}
        hint="Coins resellers sent to users and hosts. Coins one reseller sends to another are not counted as sold."
      >
        {salesError && (
          <div className="mb-4 p-3 rounded-xl bg-amber-500/10 text-amber-600 text-sm font-medium">{salesError}</div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
          <Card label="Coins sold" value={short(sold)} sub={`${full(sold)} coins`} icon={<ShoppingBag size={20} />} tone="gold" />
          <Card
            label="Sales"
            value={full(soldCount)}
            sub={toResellers > 0 ? `${full(toResellers)} coins also moved between resellers` : "Number of transfers"}
            icon={<BarChart3 size={20} />}
          />
          <Card
            label="Resellers' coins now"
            value={short(byGroup.reseller.coins)}
            sub={`${full(byGroup.reseller.coins)} coins · ${full(byGroup.reseller.people)} resellers`}
            icon={<Coins size={20} />}
          />
        </div>
        <div className="rounded-2xl border dark:border-gray-800 overflow-x-auto bg-white dark:bg-white/[0.02]">
          <table className="w-full">
            <thead className="border-b dark:border-gray-800">
              <tr>
                <th className={th}>Reseller</th>
                <th className={th}>Coins sold</th>
                <th className={th}>Sales</th>
                <th className={th}>To other resellers</th>
                <th className={th}>Coins now</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-gray-800">
              {resellerRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center py-10 text-gray-500 text-sm">
                    No resellers yet
                  </td>
                </tr>
              )}
              {resellerRows.map((r) => (
                <tr key={r.id} className={gameLoading ? "opacity-50" : ""}>
                  <td className={td}>
                    <p className="font-bold">{r.name}</p>
                    <p className="text-[11px] text-gray-400">{r.displayId ? `ID ${r.displayId}` : r.id}</p>
                  </td>
                  <td className={`${td} font-bold text-amber-500`}>{full(r.sold)}</td>
                  <td className={td}>{full(r.sales)}</td>
                  <td className={td}>{r.toResellers > 0 ? full(r.toResellers) : "—"}</td>
                  <td className={td}>{full(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
