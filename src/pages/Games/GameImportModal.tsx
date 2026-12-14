import { useEffect, useState } from "react";
import { X, Download, Loader2, CheckCircle2 } from "lucide-react";

export interface ProviderGame {
  gameId: string;
  name: string;
  title?: string;
  ver?: number;
  full_url?: string;
  hd_url?: string;
  half_url?: string;
  icon?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  defaultUrl: string;
  existingIds: Set<string>;
  isSaving: boolean;
  onImport: (games: ProviderGame[], activateNew: boolean, listUrl: string) => void;
}

function parseList(raw: unknown): ProviderGame[] {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data)
      ? (raw as { data: unknown[] }).data
      : [];
  return arr
    .filter((g): g is Record<string, unknown> => !!g && typeof g === "object")
    .map((g) => ({
      gameId: String(g.gameId ?? g.game_id ?? g.id ?? "").trim(),
      name: String(g.name ?? g.title ?? "").trim(),
      title: g.title ? String(g.title) : "",
      ver: Number(g.ver) || 0,
      full_url: g.full_url ? String(g.full_url) : "",
      hd_url: g.hd_url ? String(g.hd_url) : "",
      half_url: g.half_url ? String(g.half_url) : "",
      icon: g.icon ? String(g.icon) : g.icon_url ? String(g.icon_url) : "",
    }))
    .filter((g) => g.gameId && (g.full_url || g.hd_url || g.half_url));
}

export const GameImportModal = ({ isOpen, onClose, defaultUrl, existingIds, isSaving, onImport }: Props) => {
  const [url, setUrl] = useState(defaultUrl);
  const [json, setJson] = useState("");
  const [games, setGames] = useState<ProviderGame[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [activateNew, setActivateNew] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setUrl(defaultUrl);
      setJson("");
      setGames([]);
      setError("");
    }
  }, [isOpen, defaultUrl]);

  if (!isOpen) return null;

  const fetchUrl = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await fetch(url.trim(), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = parseList(await res.json());
      if (!list.length) throw new Error("No games found in this list");
      setGames(list);
    } catch (e) {
      setError(
        `Could not load the list (${e instanceof Error ? e.message : "error"}). ` +
          "If the browser blocks it, open the URL, copy the JSON and paste it below.",
      );
    } finally {
      setLoading(false);
    }
  };

  const parsePasted = () => {
    setError("");
    try {
      const list = parseList(JSON.parse(json));
      if (!list.length) throw new Error("No games found");
      setGames(list);
    } catch (e) {
      setError(`Invalid JSON: ${e instanceof Error ? e.message : "error"}`);
    }
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 backdrop-blur-sm lg:pl-64 dark:bg-black/80 bg-black/30">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[2rem] p-7 border dark:bg-gray-900 dark:border-gray-800 shadow-2xl bg-white">
        <div className="flex justify-between items-center mb-2">
          <h2 className="text-xl font-bold dark:text-white text-black">Import from provider game list</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-red-500">
            <X size={24} />
          </button>
        </div>
        <p className="text-sm text-gray-500 mb-6">
          Existing games (same game ID) get new URLs, name and version; their on/off, HOT and order stay as they are.
        </p>

        <label className="text-[10px] font-black ml-1 uppercase tracking-wider text-gray-400">Game list JSON URL</label>
        <div className="flex gap-2 mb-4">
          <input
            className="flex-1 p-3 rounded-xl border dark:border-gray-800 bg-transparent text-black dark:text-white outline-none"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://xxx.leadercc.com/games/prod_game_list.json"
          />
          <button
            type="button"
            disabled={!url.trim() || loading}
            onClick={fetchUrl}
            className="px-4 rounded-xl bg-black text-white dark:bg-white dark:text-black font-bold text-sm flex items-center gap-2 disabled:opacity-50"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Load
          </button>
        </div>

        <label className="text-[10px] font-black ml-1 uppercase tracking-wider text-gray-400">…or paste the JSON</label>
        <textarea
          className="w-full h-28 p-3 rounded-xl border dark:border-gray-800 bg-transparent text-black dark:text-white outline-none font-mono text-xs"
          value={json}
          onChange={(e) => setJson(e.target.value)}
          placeholder='[{"gameId":"101","name":"GreedyStar","ver":15,"full_url":"https://..."}]'
        />
        <button
          type="button"
          disabled={!json.trim()}
          onClick={parsePasted}
          className="mt-2 px-4 py-2 rounded-xl border dark:border-gray-700 dark:text-white text-black text-sm font-bold disabled:opacity-50"
        >
          Read pasted JSON
        </button>

        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}

        {games.length > 0 && (
          <div className="mt-6">
            <p className="text-sm font-bold dark:text-white text-black mb-2">
              {games.length} games found · {games.filter((g) => !existingIds.has(g.gameId)).length} new
            </p>
            <div className="max-h-56 overflow-y-auto rounded-xl border dark:border-gray-800 divide-y dark:divide-gray-800">
              {games.map((g) => (
                <div key={g.gameId} className="flex items-center justify-between px-4 py-2 text-sm">
                  <span className="dark:text-white text-black">
                    <span className="font-mono text-gray-400 mr-2">#{g.gameId}</span>
                    {g.name} {g.title && <span className="text-gray-500">· {g.title}</span>}
                  </span>
                  <span className="flex items-center gap-2 text-[10px] uppercase font-bold">
                    {g.full_url && <span className="text-emerald-500">full</span>}
                    {g.half_url && <span className="text-cyan-500">half</span>}
                    {g.hd_url && <span className="text-indigo-400">hd</span>}
                    {existingIds.has(g.gameId) ? (
                      <span className="text-gray-400">update</span>
                    ) : (
                      <span className="text-orange-500">new</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 mt-4 text-sm dark:text-gray-300 text-gray-700">
              <input type="checkbox" checked={activateNew} onChange={(e) => setActivateNew(e.target.checked)} />
              New games start as Active
            </label>
            <button
              disabled={isSaving}
              onClick={() => onImport(games, activateNew, url.trim())}
              className="mt-4 w-full h-14 rounded-xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 text-white flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="animate-spin" /> : <CheckCircle2 size={18} />} Import {games.length} games
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
