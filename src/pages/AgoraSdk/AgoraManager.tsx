import { useState, useEffect } from "react";
import { db } from "../../lib/firebase";
import { doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { Loader2, Settings, Save, Eye, EyeOff, RadioTower, CheckCircle2, AlertCircle, RefreshCw, Server, Key, Link2 } from "lucide-react";
import toast from "react-hot-toast";

export default function AgoraManager() {
  const [activeTab, setActiveTab] = useState<"rtc" | "agora">("rtc");
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // RTC Intelligence / LiveKit Settings (Stored in appSettings/rtc_config)
  const [rtcTokenUrl, setRtcTokenUrl] = useState("https://primertc.io/api/token");
  const [rtcProjectKey, setRtcProjectKey] = useState("rtc_project_BOyhrKTFNIxpwU_ev9ClVRI18y0Qv0RvddQR1_afc-Y");
  const [rtcLiveKitUrl, setRtcLiveKitUrl] = useState("wss://livekit.primertc.io");
  const [rtcProjectId, setRtcProjectId] = useState("e8b8aa78-c321-49e1-8504-356b378d2236");
  const [showRtcKey, setShowRtcKey] = useState(false);

  // Agora Settings (Stored in appSettings/Agora_config)
  const [appCertificate, setAppCertificate] = useState("");
  const [appId, setAppId] = useState("");
  const [showAppId, setShowAppId] = useState(false);
  const [showAppCertificate, setShowAppCertificate] = useState(false);

  useEffect(() => {
    // 1. Listen to RTC config
    const unsubRtc = onSnapshot(doc(db, "appSettings", "rtc_config"), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.tokenUrl) setRtcTokenUrl(data.tokenUrl);
        if (data.projectKey) setRtcProjectKey(data.projectKey);
        if (data.liveKitUrl) setRtcLiveKitUrl(data.liveKitUrl);
        if (data.projectId) setRtcProjectId(data.projectId);
      }
    });

    // 2. Listen to Agora config
    const unsubAgora = onSnapshot(doc(db, "appSettings", "Agora_config"), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        setAppCertificate(data.appCertificate || "");
        setAppId(data.appId || "");
      }
      setLoading(false);
    });

    return () => {
      unsubRtc();
      unsubAgora();
    };
  }, []);

  const handleSaveRtc = async () => {
    if (!rtcProjectKey.trim()) {
      toast.error("Project API Key is required");
      return;
    }
    if (!rtcTokenUrl.trim()) {
      toast.error("Token API URL is required");
      return;
    }

    setIsSaving(true);
    const tid = toast.loading("Updating RTC Intelligence Settings...");

    try {
      await setDoc(doc(db, "appSettings", "rtc_config"), {
        projectKey: rtcProjectKey.trim(),
        tokenUrl: rtcTokenUrl.trim(),
        liveKitUrl: rtcLiveKitUrl.trim(),
        projectId: rtcProjectId.trim(),
        updatedAt: serverTimestamp(),
      }, { merge: true });

      toast.success("RTC Settings updated! Mobile app will sync automatically.", { id: tid });
    } catch (err: any) {
      toast.error(err?.message || "Update failed", { id: tid });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestRtcConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await fetch(rtcTokenUrl.trim(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${rtcProjectKey.trim()}`
        },
        body: JSON.stringify({
          roomName: "connection-test-room",
          participantName: "admin_test",
          participantIdentity: "admin_test_1"
        })
      });

      if (res.ok) {
        const json = await res.json();
        setTestResult({
          success: true,
          message: `Connection successful! Token generated (${json.token ? json.token.substring(0, 15) + "..." : "OK"})`
        });
        toast.success("RTC Token Server connection successful!");
      } else {
        const errText = await res.text().catch(() => "");
        setTestResult({
          success: false,
          message: `Server returned HTTP ${res.status} (${res.statusText}): ${errText || "Service unavailable"}`
        });
        toast.error(`Connection failed: HTTP ${res.status}`);
      }
    } catch (e: any) {
      setTestResult({
        success: false,
        message: `Network error: ${e?.message || "Could not reach server. Check if VPS backend is running."}`
      });
      toast.error("Could not reach token server");
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveAgora = async () => {
    if (!appCertificate || !appId) {
      toast.error("appCertificate and appId are required");
      return;
    }

    setIsSaving(true);
    const tid = toast.loading("Updating Agora Settings...");

    try {
      await setDoc(doc(db, "appSettings", "Agora_config"), {
        appCertificate,
        appId,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      toast.success("Agora settings updated", { id: tid });
    } catch {
      toast.error("Update failed", { id: tid });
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
    <div className="max-w-4xl mx-auto py-8 px-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gradient-to-tr from-purple-500/20 to-indigo-500/20 text-purple-600 dark:text-purple-400 rounded-2xl border border-purple-500/20">
            <RadioTower size={30} />
          </div>
          <div>
            <h1 className="text-2xl font-black text-gray-900 dark:text-white">Live RTC SDK Settings</h1>
            <p className="text-xs text-gray-500">Configure Live Streaming media server and token credentials</p>
          </div>
        </div>

        {/* Tab Buttons */}
        <div className="flex bg-gray-100 dark:bg-gray-800 p-1.5 rounded-2xl border dark:border-gray-700/80 self-start sm:self-auto">
          <button
            onClick={() => setActiveTab("rtc")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === "rtc"
                ? "bg-purple-600 text-white shadow-md shadow-purple-500/25"
                : "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            RTC Intelligence (LiveKit)
          </button>
          <button
            onClick={() => setActiveTab("agora")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "agora"
                ? "bg-purple-600 text-white shadow-md shadow-purple-500/25"
                : "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
            }`}
          >
            Agora (Legacy)
          </button>
        </div>
      </div>

      {/* RTC Intelligence / LiveKit Tab */}
      {activeTab === "rtc" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-gray-900 p-6 sm:p-8 rounded-[2.5rem] border dark:border-gray-800 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-4 border-b dark:border-gray-800">
              <div>
                <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <Server size={18} className="text-purple-500" />
                  RTC Intelligence Credentials
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Used by Tiamo Live mobile app to connect to self-hosted LiveKit SFU
                </p>
              </div>
              <span className="px-3 py-1 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-full text-[11px] font-black uppercase tracking-wider">
                Active Protocol
              </span>
            </div>

            {/* Project API Key */}
            <div>
              <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                <Key size={13} className="text-purple-500" />
                Project Server API Key (Bearer Credential)
              </label>
              <div className="relative mt-2">
                <input
                  type={showRtcKey ? "text" : "password"}
                  placeholder="rtc_project_..."
                  className="w-full p-4 pr-12 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 dark:text-white outline-none focus:ring-2 ring-purple-500/20 font-mono text-sm transition-all"
                  value={rtcProjectKey}
                  onChange={(e) => setRtcProjectKey(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowRtcKey(!showRtcKey)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors cursor-pointer"
                >
                  {showRtcKey ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mt-1.5 ml-1">
                Format: <code className="text-purple-600 dark:text-purple-400 font-bold">rtc_project_...</code>. Generated in your RTC Intelligence admin console.
              </p>
            </div>

            {/* Token API URL */}
            <div>
              <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                <Link2 size={13} className="text-purple-500" />
                Token Endpoint URL
              </label>
              <input
                type="text"
                placeholder="https://primertc.io/api/token"
                className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 dark:text-white outline-none focus:ring-2 ring-purple-500/20 font-mono text-sm transition-all"
                value={rtcTokenUrl}
                onChange={(e) => setRtcTokenUrl(e.target.value)}
              />
              <p className="text-[11px] text-gray-400 mt-1.5 ml-1">
                Endpoint where client mints short-lived participant JWTs (e.g., <code className="text-gray-600 dark:text-gray-300 font-mono">https://primertc.io/api/token</code>)
              </p>
            </div>

            {/* LiveKit Server URL */}
            <div>
              <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                <RadioTower size={13} className="text-purple-500" />
                LiveKit SFU Server URL (WebSocket)
              </label>
              <input
                type="text"
                placeholder="wss://livekit.primertc.io"
                className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 dark:text-white outline-none focus:ring-2 ring-purple-500/20 font-mono text-sm transition-all"
                value={rtcLiveKitUrl}
                onChange={(e) => setRtcLiveKitUrl(e.target.value)}
              />
              <p className="text-[11px] text-gray-400 mt-1.5 ml-1">
                WebSocket SFU server URL for media stream publishing/subscribing (starts with <code className="text-gray-600 dark:text-gray-300 font-mono">wss://</code>).
              </p>
            </div>

            {/* Project ID */}
            <div>
              <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                <Settings size={13} className="text-purple-500" />
                Project UUID (Reference)
              </label>
              <input
                type="text"
                placeholder="e8b8aa78-c321-49e1-8504-356b378d2236"
                className="w-full mt-2 p-4 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 dark:text-white outline-none focus:ring-2 ring-purple-500/20 font-mono text-sm transition-all"
                value={rtcProjectId}
                onChange={(e) => setRtcProjectId(e.target.value)}
              />
            </div>

            {/* Connection Test Result */}
            {testResult && (
              <div className={`p-4 rounded-2xl flex items-start gap-3 border ${
                testResult.success 
                  ? "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300"
                  : "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
              }`}>
                {testResult.success ? <CheckCircle2 size={20} className="shrink-0 mt-0.5" /> : <AlertCircle size={20} className="shrink-0 mt-0.5" />}
                <div className="text-xs">
                  <p className="font-bold">{testResult.success ? "Test Succeeded" : "Test Failed"}</p>
                  <p className="mt-0.5 opacity-90 break-all">{testResult.message}</p>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                disabled={isTesting}
                onClick={handleTestRtcConnection}
                className="py-4 px-6 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 font-bold text-sm hover:bg-gray-50 dark:hover:bg-gray-700 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isTesting ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
                <span>Test Connection</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveRtc}
                className="flex-1 py-4 px-6 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-500/25 transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                <span>Save RTC Config</span>
              </button>
            </div>
          </div>

          {/* Quick Notice */}
          <div className="bg-purple-50 dark:bg-purple-950/20 p-5 rounded-2xl border border-purple-200 dark:border-purple-800/50 flex items-start gap-3">
            <RadioTower size={20} className="text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
            <div className="text-xs text-purple-900 dark:text-purple-300">
              <p className="font-bold">Realtime Sync with Mobile App</p>
              <p className="mt-1 opacity-90 leading-relaxed">
                When you save the RTC configuration here, it is written to Firestore (<code className="font-mono">appSettings/rtc_config</code>). The Tiamo Live mobile app reads this automatically on startup, so you can rotate project keys or change servers anytime without releasing a new APK.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Agora Tab (Legacy) */}
      {activeTab === "agora" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-gray-900 p-6 sm:p-8 rounded-[2.5rem] border dark:border-gray-800 shadow-sm space-y-6">
            <div className="flex items-center justify-between pb-4 border-b dark:border-gray-800">
              <div>
                <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                  <Settings size={18} className="text-blue-500" />
                  Agora SDK Settings (Legacy)
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Backup Agora credentials stored in <code className="font-mono">appSettings/Agora_config</code>
                </p>
              </div>
              <span className="px-3 py-1 bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 rounded-full text-[11px] font-black uppercase tracking-wider">
                Legacy Backup
              </span>
            </div>

            <div>
              <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1">
                Agora App ID
              </label>
              <div className="relative mt-2">
                <input
                  type={showAppId ? "text" : "password"}
                  placeholder="Enter Agora App ID"
                  className="w-full p-4 pr-12 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 dark:text-white outline-none focus:ring-2 ring-blue-500/20 font-mono text-sm transition-all"
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowAppId(!showAppId)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors cursor-pointer"
                >
                  {showAppId ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-black text-gray-500 uppercase tracking-wider ml-1">
                Agora App Certificate
              </label>
              <div className="relative mt-2">
                <input
                  type={showAppCertificate ? "text" : "password"}
                  placeholder="Enter Agora App Certificate"
                  className="w-full p-4 pr-12 rounded-2xl border dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 dark:text-white outline-none focus:ring-2 ring-blue-500/20 font-mono text-sm transition-all"
                  value={appCertificate}
                  onChange={(e) => setAppCertificate(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowAppCertificate(!showAppCertificate)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors cursor-pointer"
                >
                  {showAppCertificate ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveAgora}
              className="w-full py-4 px-6 bg-gray-900 hover:bg-black dark:bg-blue-600 dark:hover:bg-blue-700 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              <span>Save Agora Config</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
