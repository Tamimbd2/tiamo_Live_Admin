import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  writeBatch,
  serverTimestamp,
} from "firebase/firestore";
import {
  Plus,
  Loader2,
  Gamepad2,
  Flame,
  Edit3,
  Trash2,
  Download,
  Home,
  Radio,
  Search,
  Sparkles,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../lib/firebase";
import { uploadFile } from "../../lib/upload";
import { Game, GameSettings, normalizeGame } from "./types";
import { GameModal, Toggle } from "./GameModal";
import { GameImportModal, ProviderGame } from "./GameImportModal";

type Filter = "all" | "active" | "off" | "hot";

const sortGames = (a: Game, b: Game) =>
  Number(b.isHot) - Number(a.isHot) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

export default function GameManager() {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<GameSettings>({
    homeEntryEnabled: true,
    roomEntryEnabled: true,
    defaultLang: "en-US",
    winBannerEnabled: true,
    winBannerMin: 10000,
  });
  const [minDraft, setMinDraft] = useState("10000");
  const [gameListUrl, setGameListUrl] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editData, setEditData] = useState<Game | null>(null);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const unsubGames = onSnapshot(
      collection(db, "games"),
      (snap) => {
        setGames(snap.docs.map((d) => normalizeGame(d.id, d.data())).sort(sortGames));
        setLoading(false);
      },
      () => {
        toast.error("Could not load games");
        setLoading(false);
      },
    );
    const unsubSettings = onSnapshot(doc(db, "appSettings", "game_settings"), (snap) => {
      const d = snap.data() || {};
      setSettings({
        homeEntryEnabled: d.homeEntryEnabled !== false,
        roomEntryEnabled: d.roomEntryEnabled !== false,
        defaultLang: d.defaultLang || "en-US",
        winBannerEnabled: d.winBannerEnabled !== false,
        winBannerMin: Number(d.winBannerMin) > 0 ? Math.floor(Number(d.winBannerMin)) : 10000,
      });
      setMinDraft(String(Number(d.winBannerMin) > 0 ? Math.floor(Number(d.winBannerMin)) : 10000));
    });
    const unsubCfg = onSnapshot(
      doc(db, "game_private", "leadercc"),
      (snap) => setGameListUrl(snap.data()?.gameListUrl || ""),
      () => {},
    );
    return () => {
      unsubGames();
      unsubSettings();
      unsubCfg();
    };
  }, []);

  const saveSetting = async (patch: Partial<GameSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    try {
      await setDoc(doc(db, "appSettings", "game_settings"), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
      toast.success("Saved");
    } catch {
      toast.error("Save failed");
    }
  };

  const quickUpdate = async (g: Game, patch: Partial<Game>) => {
    try {
      await updateDoc(doc(db, "games", g.id), { ...patch, updatedAt: serverTimestamp() });
    } catch {
      toast.error("Update failed");
    }
  };

  const move = async (g: Game, dir: -1 | 1) => {
    const list = [...games];
    const i = list.findIndex((x) => x.id === g.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const batch = writeBatch(db);
    list.forEach((x, idx) => {
      if (x.sortOrder !== idx) batch.update(doc(db, "games", x.id), { sortOrder: idx });
    });
    try {
      await batch.commit();
    } catch {
      toast.error("Reorder failed");
    }
  };

  const handleSubmit = async (data: Omit<Game, "id">, file: File | null) => {
    if (!data.fullUrl && !data.halfUrl && !data.hdUrl) {
      toast.error("Add at least one game URL");
      return;
    }
    const dup = games.find((g) => g.gameId === data.gameId && g.id !== editData?.id);
    if (dup) {
      toast.error(`Game ID ${data.gameId} already exists (${dup.name})`);
      return;
    }
    setSaving(true);
    const tid = toast.loading("Saving...");
    try {
      let iconUrl = data.iconUrl;
      if (file) iconUrl = await uploadFile(file);
      const payload = { ...data, iconUrl, updatedAt: serverTimestamp() };
      if (editData) {
        await updateDoc(doc(db, "games", editData.id), payload);
      } else {
        await addDoc(collection(db, "games"), { ...payload, createdAt: serverTimestamp() });
      }
      toast.success(editData ? "Game updated" : "Game added", { id: tid });
      setModalOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed", { id: tid });
    } finally {
      setSaving(false);
    }
  };

  const handleImport = async (list: ProviderGame[], activateNew: boolean, listUrl: string) => {
    setSaving(true);
    const tid = toast.loading("Importing...");
    try {
      const byGameId = new Map(games.map((g) => [g.gameId, g]));
      const batch = writeBatch(db);
      let order = games.length;
      let added = 0;
      for (const p of list) {
        const ex = byGameId.get(p.gameId);
        const urls = {
          fullUrl: p.full_url || "",
          halfUrl: p.half_url || "",
          hdUrl: p.hd_url || "",
          ver: p.ver || 0,
          title: p.title || "",
          updatedAt: serverTimestamp(),
        };
        if (ex) {
          batch.update(doc(db, "games", ex.id), { ...urls, ...(p.icon && !ex.iconUrl ? { iconUrl: p.icon } : {}) });
        } else {
          added++;
          batch.set(doc(collection(db, "games")), {
            ...urls,
            gameId: p.gameId,
            name: p.name || p.title || `Game ${p.gameId}`,
            iconUrl: p.icon || "",
            enabled: activateNew,
            isHot: false,
            isNew: true,
            showOnHome: true,
            showInRoom: !!(p.half_url || p.hd_url),
            roomMode: p.half_url ? "half" : p.hd_url ? "hd" : "full",
            sortOrder: order++,
            provider: "leadercc",
            createdAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      if (listUrl && listUrl !== gameListUrl) {
        await setDoc(doc(db, "game_private", "leadercc"), { gameListUrl: listUrl }, { merge: true }).catch(() => {});
      }
      toast.success(`Imported: ${added} new, ${list.length - added} updated`, { id: tid });
      setImportOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed", { id: tid });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (g: Game) => {
    toast((t) => (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium">Delete “{g.name}”?</p>
        <div className="flex gap-2">
          <button
            onClick={async () => {
              toast.dismiss(t.id);
              try {
                await deleteDoc(doc(db, "games", g.id));
                toast.success("Deleted");
              } catch {
                toast.error("Delete failed");
              }
            }}
            className="bg-red-500 text-white px-3 py-1 rounded-lg text-xs"
          >
            Delete
          </button>
          <button onClick={() => toast.dismiss(t.id)} className="bg-gray-200 text-black px-3 py-1 rounded-lg text-xs">
            Cancel
          </button>
        </div>
      </div>
    ));
  };

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (filter === "active" && !g.enabled) return false;
      if (filter === "off" && g.enabled) return false;
      if (filter === "hot" && !g.isHot) return false;
      if (q && !`${g.name} ${g.title} ${g.gameId}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [games, filter, search]);

  const stats = [
    { label: "Total games", value: games.length, cls: "dark:text-white text-black" },
    { label: "Active", value: games.filter((g) => g.enabled).length, cls: "text-emerald-500" },
    { label: "Off", value: games.filter((g) => !g.enabled).length, cls: "text-gray-400" },
    { label: "Hot", value: games.filter((g) => g.isHot).length, cls: "text-orange-500" },
  ];

  return (
    <div className="md:p-8 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-2xl bg-gradient-to-br from-purple-600 to-pink-600 shadow-lg shadow-emerald-500/20">
            <Gamepad2 className="text-white" size={26} />
          </div>
          <div>
            <h1 className="text-2xl font-bold dark:text-white text-black">Games</h1>
            <p className="text-sm text-gray-500">Add, edit, switch off and pin the games shown in the app.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setImportOpen(true)}
            className="px-5 py-3 rounded-xl border dark:border-gray-700 dark:text-white text-black font-bold flex items-center gap-2"
          >
            <Download size={18} /> Import list
          </button>
          <button
            onClick={() => {
              setEditData(null);
              setModalOpen(true);
            }}
            className="px-5 py-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold flex items-center gap-2 shadow-lg shadow-emerald-500/20"
          >
            <Plus size={18} /> Add Game
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {stats.map((s) => (
          <div key={s.label} className="p-5 rounded-2xl border dark:border-gray-800 bg-white dark:bg-white/[0.02]">
            <p className="text-gray-500 text-xs font-bold uppercase mb-1">{s.label}</p>
            <h2 className={`text-3xl font-semibold ${s.cls}`}>{s.value}</h2>
          </div>
        ))}
      </div>

      {/* Entry buttons in the app */}
      <div className="rounded-2xl border dark:border-gray-800 p-5 mb-8 bg-white dark:bg-white/[0.02]">
        <p className="text-sm font-bold dark:text-white text-black mb-1">Game buttons in the app</p>
        <p className="text-xs text-gray-500 mb-4">Switch off to hide the Games button for all users.</p>
        <div className="grid md:grid-cols-2 gap-3">
          <Toggle
            label="Home page Games button"
            hint="Top bar of the home page → full-screen games"
            checked={settings.homeEntryEnabled}
            onChange={(v) => saveSetting({ homeEntryEnabled: v })}
          />
          <Toggle
            label="Live room Games button"
            hint="Audio & video rooms → half-screen bottom sheet"
            checked={settings.roomEntryEnabled}
            onChange={(v) => saveSetting({ roomEntryEnabled: v })}
          />
        </div>
      </div>

      {/* Big win banner */}
      <div className="rounded-2xl border dark:border-gray-800 p-5 mb-8 bg-white dark:bg-white/[0.02]">
        <p className="text-sm font-bold dark:text-white text-black mb-1">Big win banner</p>
        <p className="text-xs text-gray-500 mb-4">
          When a player wins at least this many coins in one round, every user sees a banner at the top of the app
          (like the gift banner). Only the biggest winner of a round is shown.
        </p>
        <div className="grid md:grid-cols-2 gap-3 items-stretch">
          <Toggle
            label="Show big win banner"
            hint="Off = no game win banners in the app"
            checked={settings.winBannerEnabled}
            onChange={(v) => saveSetting({ winBannerEnabled: v })}
          />
          <form
            className="flex items-end gap-2 p-4 rounded-xl border dark:border-gray-800"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Math.floor(Number(minDraft));
              if (!Number.isFinite(n) || n < 1) {
                toast.error("Enter a number above 0");
                return;
              }
              saveSetting({ winBannerMin: n });
            }}
          >
            <label className="flex-1">
              <span className="block text-sm font-bold dark:text-white text-black">Minimum win (coins)</span>
              <span className="block text-xs text-gray-500 mb-2">
                Now: {settings.winBannerMin.toLocaleString()} coins
              </span>
              <input
                type="number"
                min={1}
                value={minDraft}
                onChange={(e) => setMinDraft(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border dark:border-gray-700 bg-transparent dark:text-white text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={Number(minDraft) === settings.winBannerMin}
              className="h-10 px-4 rounded-lg bg-black text-white dark:bg-white dark:text-black text-sm font-bold disabled:opacity-40"
            >
              Save
            </button>
          </form>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center justify-between mb-6">
        <div className="flex gap-1 p-1 rounded-xl border dark:border-gray-800">
          {(["all", "active", "off", "hot"] as Filter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-lg text-sm font-bold capitalize ${
                filter === f ? "bg-black text-white dark:bg-white dark:text-black" : "text-gray-500"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 px-3 rounded-xl border dark:border-gray-800">
          <Search size={16} className="text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or ID"
            className="py-2.5 bg-transparent outline-none text-sm dark:text-white text-black"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-emerald-500" size={40} />
        </div>
      ) : shown.length === 0 ? (
        <div className="text-center py-20 rounded-2xl border border-dashed dark:border-gray-800">
          <Gamepad2 className="mx-auto text-gray-400 mb-3" size={40} />
          <p className="dark:text-white text-black font-bold">No games yet</p>
          <p className="text-sm text-gray-500">Import the provider game list or add a game by hand.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
          {shown.map((g, idx) => (
            <div
              key={g.id}
              className={`rounded-2xl border dark:border-gray-800 overflow-hidden bg-white dark:bg-white/[0.02] transition-opacity ${
                g.enabled ? "" : "opacity-60"
              }`}
            >
              <div className="flex gap-4 p-4">
                <div className="relative shrink-0">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 flex items-center justify-center">
                    {g.iconUrl ? (
                      <img src={g.iconUrl} alt={g.name} className="w-full h-full object-cover" />
                    ) : (
                      <Gamepad2 className="text-emerald-500" size={30} />
                    )}
                  </div>
                  {g.isHot && (
                    <span className="absolute -top-2 -left-2 flex items-center gap-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-full bg-gradient-to-r from-orange-500 to-red-500 text-white shadow">
                      <Flame size={10} /> HOT
                    </span>
                  )}
                  {g.isNew && !g.isHot && (
                    <span className="absolute -top-2 -left-2 flex items-center gap-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow">
                      <Sparkles size={10} /> NEW
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold dark:text-white text-black truncate">{g.name}</h3>
                  <p className="text-xs text-gray-500 font-mono">ID {g.gameId}{g.ver ? ` · v${g.ver}` : ""}</p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {g.fullUrl && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500">FULL</span>}
                    {g.halfUrl && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-500">HALF</span>}
                    {g.hdUrl && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400">HD</span>}
                    {g.showOnHome && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-500/10 text-gray-500 flex items-center gap-1"><Home size={10} />Home</span>}
                    {g.showInRoom && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-500/10 text-gray-500 flex items-center gap-1"><Radio size={10} />Room</span>}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <button
                    disabled={idx === 0 || filter !== "all" || !!search}
                    onClick={() => move(g, -1)}
                    className="p-1 rounded-lg text-gray-400 hover:text-emerald-500 disabled:opacity-20"
                    title="Move up"
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    disabled={idx === shown.length - 1 || filter !== "all" || !!search}
                    onClick={() => move(g, 1)}
                    className="p-1 rounded-lg text-gray-400 hover:text-emerald-500 disabled:opacity-20"
                    title="Move down"
                  >
                    <ArrowDown size={16} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 border-t dark:border-gray-800">
                <button
                  onClick={() => quickUpdate(g, { enabled: !g.enabled })}
                  className={`py-2.5 text-xs font-bold border-r dark:border-gray-800 ${
                    g.enabled ? "text-emerald-500" : "text-gray-400"
                  }`}
                >
                  {g.enabled ? "● Active" : "○ Off"}
                </button>
                <button
                  onClick={() => quickUpdate(g, { isHot: !g.isHot })}
                  className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1 ${
                    g.isHot ? "text-orange-500" : "text-gray-400"
                  }`}
                >
                  <Flame size={13} /> {g.isHot ? "Hot" : "Make hot"}
                </button>
              </div>
              <div className="grid grid-cols-2 border-t dark:border-gray-800">
                <button
                  onClick={() => {
                    setEditData(g);
                    setModalOpen(true);
                  }}
                  className="py-2.5 text-xs font-bold dark:text-white text-black flex items-center justify-center gap-1 border-r dark:border-gray-800"
                >
                  <Edit3 size={13} /> Edit
                </button>
                <button
                  onClick={() => confirmDelete(g)}
                  className="py-2.5 text-xs font-bold text-red-500 flex items-center justify-center gap-1"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <GameModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        isSaving={saving}
        initialData={editData}
        nextSortOrder={games.length}
      />
      <GameImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        defaultUrl={gameListUrl}
        existingIds={new Set(games.map((g) => g.gameId))}
        isSaving={saving}
        onImport={handleImport}
      />
    </div>
  );
}
