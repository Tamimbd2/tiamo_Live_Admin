import { useCallback, useEffect, useMemo, useState } from "react";
import { db } from "../../lib/firebase";
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
  Timestamp,
} from "firebase/firestore";
import { Loader2, Video, Mic, History, X, Search, RefreshCw, Wand2 } from "lucide-react";
import toast from "react-hot-toast";

/** Lives shorter than this are not shown or counted (same rule as the app). */
const MIN_VALID_SECONDS = 20 * 60;

type HostKind = "video" | "audio" | null;

interface Session {
  roomId?: string;
  roomType?: string;
  startTime?: Timestamp;
  endTime?: Timestamp;
  durationMinutes?: number;
  durationSeconds?: number;
  durationFormatted?: string;
}

interface HostRow {
  id: string;
  name: string;
  displayId: string;
  photo?: string;
  agencyId: string;
  kind: HostKind;
  videoMins: number;
  audioMins: number;
  sessions: number;
  todayMins: number;
}

function parseKind(v: unknown): HostKind {
  const s = String(v ?? "").toLowerCase();
  if (s.includes("audio")) return "audio";
  if (s.includes("video")) return "video";
  return null;
}

function sessionSeconds(s: Session): number {
  if (typeof s.durationSeconds === "number") return s.durationSeconds;
  return (Number(s.durationMinutes) || 0) * 60;
}

function isValid(s: Session) {
  return sessionSeconds(s) >= MIN_VALID_SECONDS;
}

function fmtMins(m: number) {
  if (m <= 0) return "0 min";
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function thisMonth() {
  return todayKey().slice(0, 7);
}

function KindBadge({ kind }: { kind: HostKind }) {
  if (kind === "video")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-pink-100 px-2 py-0.5 text-xs font-semibold text-pink-700 dark:bg-pink-500/15 dark:text-pink-300">
        <Video size={13} /> Video
      </span>
    );
  if (kind === "audio")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-700 dark:bg-green-500/15 dark:text-green-300">
        <Mic size={13} /> Audio
      </span>
    );
  return <span className="text-xs text-gray-400">Not set</span>;
}

/** Day-by-day live history of one host, updating live. */
function HistoryModal({ host, onClose }: { host: HostRow; onClose: () => void }) {
  const [days, setDays] = useState<{ key: string; sessions: Session[] }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    return onSnapshot(
      collection(db, "users", host.id, "liveHistory"),
      (snap) => {
        const byDay = new Map<string, Session[]>();
        snap.docs.forEach((d) => {
          const data = d.data();
          const list = (Array.isArray(data.sessions) ? data.sessions : []) as Session[];
          list.filter(isValid).forEach((s) => {
            const key = s.startTime ? s.startTime.toDate().toISOString().slice(0, 10) : String(data.date ?? d.id);
            if (!byDay.has(key)) byDay.set(key, []);
            byDay.get(key)!.push(s);
          });
        });
        const out = [...byDay.entries()]
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([key, sessions]) => ({
            key,
            sessions: sessions.sort(
              (a, b) => (b.startTime?.toMillis() ?? 0) - (a.startTime?.toMillis() ?? 0)
            ),
          }));
        setDays(out);
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [host.id]);

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-gray-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-800">
          <div>
            <h3 className="text-lg font-bold text-gray-800 dark:text-white/90">{host.name}'s live history</h3>
            <p className="text-xs text-gray-500">ID {host.displayId} · only lives of 20 minutes or more</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">
            <X size={18} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="animate-spin text-gray-400" />
            </div>
          ) : days.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">No lives of 20 minutes or more yet.</p>
          ) : (
            days.map((day) => {
              const total = day.sessions.reduce((sum, s) => sum + Math.round(sessionSeconds(s) / 60), 0);
              return (
                <div key={day.key} className="mb-5">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">{day.key}</span>
                    <span className="text-xs font-semibold text-brand-600">{fmtMins(total)}</span>
                  </div>
                  <div className="space-y-2">
                    {day.sessions.map((s, i) => (
                      <div
                        key={`${s.roomId}-${i}`}
                        className="flex items-center justify-between rounded-xl border border-gray-100 px-3 py-2 dark:border-gray-800"
                      >
                        <div className="flex items-center gap-2">
                          <KindBadge kind={parseKind(s.roomType ?? "video")} />
                          <span className="text-xs text-gray-500">
                            {s.startTime?.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {" – "}
                            {s.endTime?.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-semibold text-gray-800 dark:text-white/90">
                          {s.durationFormatted || fmtMins(Math.round(sessionSeconds(s) / 60))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default function HostLiveTime() {
  const [month, setMonth] = useState(thisMonth());
  const [rows, setRows] = useState<HostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<HostRow | null>(null);
  const [filling, setFilling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Hosts are marked in a few ways; collect all of them.
      const snaps = await Promise.all([
        getDocs(query(collection(db, "users"), where("role", "==", "host"))),
        getDocs(query(collection(db, "users"), where("isHost", "==", true))),
        getDocs(query(collection(db, "users"), where("ishost", "==", true))),
      ]);
      const users = new Map<string, Record<string, unknown>>();
      snaps.forEach((s) => s.docs.forEach((d) => users.set(d.id, d.data())));

      const today = todayKey();
      const ids = [...users.keys()];
      const out: HostRow[] = [];
      // A few at a time so a big host list doesn't flood Firestore.
      for (let i = 0; i < ids.length; i += 15) {
        const chunk = ids.slice(i, i + 15);
        const results = await Promise.all(
          chunk.map(async (id) => {
            const u = users.get(id)!;
            let videoMins = 0;
            let audioMins = 0;
            let sessions = 0;
            let todayMins = 0;
            try {
              const hist = await getDocs(
                query(
                  collection(db, "users", id, "liveHistory"),
                  where("__name__", ">=", `${month}-01`),
                  where("__name__", "<=", `${month}-31`)
                )
              );
              hist.docs.forEach((d) => {
                const list = (Array.isArray(d.data().sessions) ? d.data().sessions : []) as Session[];
                list.filter(isValid).forEach((s) => {
                  const mins = Math.round(sessionSeconds(s) / 60);
                  sessions++;
                  if (parseKind(s.roomType ?? "video") === "audio") audioMins += mins;
                  else videoMins += mins;
                  if (d.id === today) todayMins += mins;
                });
              });
            } catch {
              /* no history */
            }
            return {
              id,
              name: String(u.displayName ?? u.name ?? "Unknown"),
              displayId: String(u.displayId ?? id.slice(0, 6)),
              photo: (u.photoUrl as string) || undefined,
              agencyId: String(u.agencyId ?? u.agencyCode ?? ""),
              kind: parseKind(u.hostType) ?? parseKind(u.liveType),
              videoMins,
              audioMins,
              sessions,
              todayMins,
            } as HostRow;
          })
        );
        out.push(...results);
      }
      out.sort((a, b) => b.videoMins + b.audioMins - (a.videoMins + a.audioMins));
      setRows(out);
    } catch (e) {
      console.error(e);
      toast.error("Could not load hosts");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter(
      (r) => r.name.toLowerCase().includes(s) || r.displayId.toLowerCase().includes(s) || r.agencyId.toLowerCase().includes(s)
    );
  }, [rows, search]);

  const missing = rows.filter((r) => !r.kind).length;

  /** Sets Video/Audio for hosts approved before the type was saved, from their approved agency request. */
  const fillMissingTypes = async () => {
    setFilling(true);
    let filled = 0;
    try {
      for (const r of rows.filter((x) => !x.kind)) {
        const reqs = await getDocs(query(collection(db, "HostRequests"), where("applicantId", "==", r.id)));
        const approved = reqs.docs.map((d) => d.data()).find((d) => d.status === "approved" && parseKind(d.liveType));
        if (approved) {
          await updateDoc(doc(db, "users", r.id), { hostType: String(approved.liveType) });
          filled++;
        }
      }
      toast.success(`Host type set for ${filled} host(s)`);
      await load();
    } catch (e) {
      console.error(e);
      toast.error("Could not set host types");
    } finally {
      setFilling(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-800 dark:text-white/90">Host Live Time</h2>
          <p className="text-sm text-gray-500">Each host's own live time as host. Lives under 20 minutes are not counted.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value || thisMonth())}
            className="h-10 rounded-lg border border-gray-300 bg-transparent px-3 text-sm dark:border-gray-700 dark:text-white/90"
          />
          <button
            onClick={load}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm dark:border-gray-700 dark:text-white/90"
          >
            <RefreshCw size={15} /> Refresh
          </button>
          {missing > 0 && (
            <button
              onClick={fillMissingTypes}
              disabled={filling}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-500 px-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {filling ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
              Set type for {missing} host(s)
            </button>
          )}
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, ID or agency"
          className="h-10 w-full rounded-lg border border-gray-300 bg-transparent pl-9 pr-3 text-sm dark:border-gray-700 dark:text-white/90"
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="animate-spin text-gray-400" />
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 text-xs uppercase text-gray-500 dark:border-gray-800">
              <tr>
                <th className="px-4 py-3">Host</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Agency</th>
                <th className="px-4 py-3">Today</th>
                <th className="px-4 py-3">Video ({month})</th>
                <th className="px-4 py-3">Audio ({month})</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Lives</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-gray-500">
                    No hosts found.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100 last:border-0 dark:border-gray-800">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {r.photo ? (
                          <img src={r.photo} alt="" className="h-9 w-9 rounded-full object-cover" />
                        ) : (
                          <div className="h-9 w-9 rounded-full bg-gray-200 dark:bg-gray-700" />
                        )}
                        <div>
                          <div className="font-semibold text-gray-800 dark:text-white/90">{r.name}</div>
                          <div className="text-xs text-gray-500">ID {r.displayId}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <KindBadge kind={r.kind} />
                    </td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{r.agencyId || "—"}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-200">{fmtMins(r.todayMins)}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-200">{fmtMins(r.videoMins)}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-200">{fmtMins(r.audioMins)}</td>
                    <td className="px-4 py-3 font-semibold text-gray-800 dark:text-white/90">
                      {fmtMins(r.videoMins + r.audioMins)}
                    </td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-200">{r.sessions}</td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setOpen(r)}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-white/5"
                      >
                        <History size={14} /> History
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {open && <HistoryModal host={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
