import { useState, useEffect } from "react";
import { db } from "../../lib/firebase";
import { doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { Loader2, Rocket, Save } from "lucide-react";
import toast from "react-hot-toast";

export default function AppUpdateManager() {
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [minimumVersion, setMinimumVersion] = useState("3.6.4");
  const [latestVersion, setLatestVersion] = useState("3.6.4");
  const [updateUrl, setUpdateUrl] = useState(
    "https://play.google.com/store/apps/details?id=com.tiamolivepro.app"
  );
  const [updateMessage, setUpdateMessage] = useState(
    "Upgrade to the newest release of Tiamo Live Pro for smoother rooms, fresh effects, and better performance!"
  );

  useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, "appSettings", "app_version"), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.minimum_version) setMinimumVersion(data.minimum_version);
        if (data.latest_version) setLatestVersion(data.latest_version);
        if (data.update_url) setUpdateUrl(data.update_url);
        if (data.update_message) setUpdateMessage(data.update_message);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const handleSave = async () => {
    if (!minimumVersion.trim() || !latestVersion.trim() || !updateUrl.trim()) {
      toast.error("Minimum version, Latest version, and Store URL are required");
      return;
    }

    setIsSaving(true);
    const tid = toast.loading("Saving Tiamo Live Pro Version Config...");

    try {
      await setDoc(
        doc(db, "appSettings", "app_version"),
        {
          minimum_version: minimumVersion.trim(),
          latest_version: latestVersion.trim(),
          update_url: updateUrl.trim(),
          update_message: updateMessage.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      toast.success("Version control settings saved!", { id: tid });
    } catch {
      toast.error("Failed to save version settings", { id: tid });
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="animate-spin text-purple-500" size={40} />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto py-10">
      <div className="flex items-center gap-3 mb-10">
        <div className="p-3 bg-gradient-to-br from-purple-500/20 to-pink-500/20 rounded-2xl border border-purple-500/20">
          <Rocket className="text-pink-500" size={28} />
        </div>
        <div>
          <h1 className="text-2xl font-bold dark:text-white">Tiamo Live Pro — App Update</h1>
          <p className="text-sm text-gray-500">
            Configure forced &amp; optional update prompts for old APK builds (appSettings/app_version)
          </p>
        </div>
      </div>

      <div className="space-y-6 bg-white dark:bg-gray-900 p-8 rounded-[2.5rem] border dark:border-gray-800 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1">
              Latest Version (Optional Prompt)
            </label>
            <input
              type="text"
              placeholder="e.g. 3.6.4"
              className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-transparent dark:text-white outline-none focus:ring-2 ring-pink-500/30 font-bold transition-all"
              value={latestVersion}
              onChange={(e) => setLatestVersion(e.target.value)}
            />
            <p className="text-xs text-gray-400 mt-1 ml-1">
              APKs below this version see a skippable Update Now screen on open.
            </p>
          </div>

          <div>
            <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1">
              Minimum Version (Mandatory Update)
            </label>
            <input
              type="text"
              placeholder="e.g. 3.6.3"
              className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-transparent dark:text-white outline-none focus:ring-2 ring-pink-500/30 font-bold transition-all"
              value={minimumVersion}
              onChange={(e) => setMinimumVersion(e.target.value)}
            />
            <p className="text-xs text-gray-400 mt-1 ml-1">
              APKs below this version cannot enter without tapping Update Now (use X.Y.Z format without +).
            </p>
          </div>
        </div>

        <div>
          <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1">
            Download / Play Store URL
          </label>
          <input
            type="text"
            placeholder="https://play.google.com/store/apps/details?id=com.tiamolivepro.app"
            className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-transparent dark:text-white outline-none focus:ring-2 ring-pink-500/30 font-bold transition-all"
            value={updateUrl}
            onChange={(e) => setUpdateUrl(e.target.value)}
          />
        </div>

        <div>
          <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1">
            Release Notes / Prompt Message
          </label>
          <textarea
            rows={3}
            placeholder="Describe what is new in this release..."
            className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-transparent dark:text-white outline-none focus:ring-2 ring-pink-500/30 font-medium transition-all"
            value={updateMessage}
            onChange={(e) => setUpdateMessage(e.target.value)}
          />
        </div>

        <button
          disabled={isSaving}
          onClick={handleSave}
          className="w-full py-5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all active:scale-[0.98] disabled:opacity-50 shadow-lg shadow-pink-500/20"
        >
          {isSaving ? (
            <Loader2 className="animate-spin" size={24} />
          ) : (
            <>
              <Save size={22} />
              <span>Save Version Settings</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
