import { useEffect, useState } from "react";
import { X, UploadCloud, Loader2, Gamepad2 } from "lucide-react";
import { Game, RoomMode, emptyGame } from "./types";

interface GameModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: Omit<Game, "id">, file: File | null) => void;
  isSaving: boolean;
  initialData?: Game | null;
  nextSortOrder: number;
}

const inputCls =
  "w-full p-3 rounded-xl border dark:border-gray-800 bg-transparent text-black dark:text-white outline-none focus:border-emerald-500 transition-colors";
const labelCls = "text-[10px] font-black ml-1 uppercase tracking-wider text-gray-400";

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`flex items-center justify-between gap-3 w-full p-3 rounded-xl border text-left transition-colors ${
        checked
          ? "border-emerald-500/60 bg-emerald-500/10"
          : "dark:border-gray-800 border-gray-200"
      }`}
    >
      <span>
        <span className="block text-sm font-bold dark:text-white text-black">{label}</span>
        {hint && <span className="block text-[11px] text-gray-500">{hint}</span>}
      </span>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? "bg-emerald-500" : "bg-gray-300 dark:bg-gray-700"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

export const GameModal = ({
  isOpen,
  onClose,
  onSubmit,
  isSaving,
  initialData,
  nextSortOrder,
}: GameModalProps) => {
  const [form, setForm] = useState<Omit<Game, "id">>(emptyGame);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");

  useEffect(() => {
    if (initialData) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { id: _id, ...rest } = initialData;
      setForm({ ...emptyGame, ...rest });
      setPreview(initialData.iconUrl);
    } else {
      setForm({ ...emptyGame, sortOrder: nextSortOrder });
      setPreview("");
    }
    setFile(null);
  }, [initialData, isOpen, nextSortOrder]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!isOpen) return null;

  const set = <K extends keyof Omit<Game, "id">>(k: K, v: Omit<Game, "id">[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 backdrop-blur-sm lg:pl-64 dark:bg-black/80 bg-black/30">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[2rem] p-7 border dark:bg-gray-900 dark:border-gray-800 shadow-2xl bg-white">
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-purple-600 to-pink-600">
              <Gamepad2 className="text-white" size={20} />
            </div>
            <h2 className="text-xl font-bold dark:text-white text-black">
              {initialData ? "Edit Game" : "Add Game"}
            </h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-red-500">
            <X size={24} />
          </button>
        </div>

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(
              {
                ...form,
                gameId: form.gameId.trim(),
                name: form.name.trim(),
                fullUrl: form.fullUrl.trim(),
                halfUrl: form.halfUrl.trim(),
                hdUrl: form.hdUrl.trim(),
                iconUrl: form.iconUrl.trim(),
                sortOrder: Number(form.sortOrder) || 0,
                ver: Number(form.ver) || 0,
              },
              file,
            );
          }}
        >
          <div className="flex gap-5 items-start">
            <label className="shrink-0 w-28 h-28 rounded-2xl border-2 border-dashed dark:border-gray-700 flex flex-col items-center justify-center cursor-pointer overflow-hidden relative group">
              {preview ? (
                <img src={preview} alt="icon" className="w-full h-full object-cover" />
              ) : (
                <>
                  <UploadCloud className="text-gray-500 mb-1" />
                  <span className="text-[10px] text-gray-400">Game icon</span>
                </>
              )}
              <span className="absolute inset-x-0 bottom-0 text-[10px] text-center bg-black/60 text-white py-1 opacity-0 group-hover:opacity-100 transition-opacity">
                Change
              </span>
              <input
                type="file"
                className="hidden"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
            <div className="flex-1 grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className={labelCls}>Game name *</label>
                <input required className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Greedy Star" />
              </div>
              <div>
                <label className={labelCls}>Provider game ID *</label>
                <input required className={inputCls} value={form.gameId} onChange={(e) => set("gameId", e.target.value)} placeholder="101" />
              </div>
              <div>
                <label className={labelCls}>Sort order</label>
                <input type="number" className={inputCls} value={form.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value))} />
              </div>
            </div>
          </div>

          <div>
            <label className={labelCls}>Icon URL (or upload above)</label>
            <input className={inputCls} value={form.iconUrl} onChange={(e) => { set("iconUrl", e.target.value); if (!file) setPreview(e.target.value); }} placeholder="https://..." />
          </div>

          <div className="grid gap-3">
            <div>
              <label className={labelCls}>Full screen URL (home page)</label>
              <input className={inputCls} value={form.fullUrl} onChange={(e) => set("fullUrl", e.target.value)} placeholder="https://.../index.html?pl=...&v=15" />
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Half screen URL (room)</label>
                <input className={inputCls} value={form.halfUrl} onChange={(e) => set("halfUrl", e.target.value)} placeholder="https://..." />
              </div>
              <div>
                <label className={labelCls}>HD half URL (room)</label>
                <input className={inputCls} value={form.hdUrl} onChange={(e) => set("hdUrl", e.target.value)} placeholder="https://..." />
              </div>
            </div>
            <p className="text-[11px] text-gray-500 ml-1">
              At least one URL is needed. The app adds uid, token, lang and roomid to the URL itself.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Room bottom sheet size</label>
              <select className={inputCls} value={form.roomMode} onChange={(e) => set("roomMode", e.target.value as RoomMode)}>
                <option className="text-black" value="half">Half screen (1:1)</option>
                <option className="text-black" value="hd">HD half (750:1044)</option>
                <option className="text-black" value="full">Full height</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Version</label>
              <input type="number" className={inputCls} value={form.ver ?? 0} onChange={(e) => set("ver", Number(e.target.value))} />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <Toggle label="Active" hint="Off = hidden in the app" checked={form.enabled} onChange={(v) => set("enabled", v)} />
            <Toggle label="HOT badge" hint="Shows a fire badge and pins it first" checked={form.isHot} onChange={(v) => set("isHot", v)} />
            <Toggle label="Show on home Games page" checked={form.showOnHome} onChange={(v) => set("showOnHome", v)} />
            <Toggle label="Show in live rooms" checked={form.showInRoom} onChange={(v) => set("showInRoom", v)} />
            <Toggle label="NEW badge" checked={form.isNew} onChange={(v) => set("isNew", v)} />
          </div>

          <button
            disabled={isSaving}
            className="w-full h-14 rounded-xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 text-white disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="animate-spin mx-auto" /> : initialData ? "Save Changes" : "Add Game"}
          </button>
        </form>
      </div>
    </div>
  );
};

export { Toggle };
