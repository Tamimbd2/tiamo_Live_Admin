import { useEffect, useState } from "react";
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from "firebase/firestore";
import { Copy, KeyRound, Loader2, RefreshCw, Save, Server, ShieldCheck, UserRound } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../lib/firebase";
import { Toggle } from "./GameModal";
import { copyText, defaultCallbackBase, ProviderConfig, randomHex, randomKey } from "./types";

const inputCls =
  "w-full p-3 rounded-xl border dark:border-gray-800 bg-transparent text-black dark:text-white outline-none focus:border-emerald-500";
const labelCls = "text-[10px] font-black ml-1 uppercase tracking-wider text-gray-400";

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="flex gap-2 mt-1">
        <code className="flex-1 p-3 rounded-xl border dark:border-gray-800 text-xs dark:text-emerald-300 text-emerald-700 break-all bg-gray-50 dark:bg-black/30">
          {value || "—"}
        </code>
        <button
          type="button"
          disabled={!value}
          onClick={async () => {
            if (await copyText(value)) toast.success("Copied");
            else toast.error("Copy failed");
          }}
          className="px-3 rounded-xl border dark:border-gray-800 text-gray-500 hover:text-emerald-500 disabled:opacity-30"
          title="Copy"
        >
          <Copy size={16} />
        </button>
      </div>
    </div>
  );
}

export default function GameProviderConfig() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<ProviderConfig>({
    secretKey: "",
    allowedIps: [],
    tokenTtlHours: 24,
    enabled: true,
    baseUrl: "",
    gameListUrl: "",
    testUid: "",
    testToken: "",
  });
  const [ipsText, setIpsText] = useState("");
  const [lookupId, setLookupId] = useState("");
  const [testUser, setTestUser] = useState<{ uid: string; name: string; displayId: string; gameCoins: number } | null>(null);
  const [busyTest, setBusyTest] = useState(false);

  useEffect(() => {
    return onSnapshot(
      doc(db, "game_private", "leadercc"),
      (snap) => {
        const d = snap.data() || {};
        const next: ProviderConfig = {
          secretKey: d.secretKey || "",
          allowedIps: Array.isArray(d.allowedIps) ? d.allowedIps : [],
          tokenTtlHours: Number(d.tokenTtlHours) || 24,
          enabled: d.enabled !== false,
          baseUrl: d.baseUrl || "",
          gameListUrl: d.gameListUrl || "",
          testUid: d.testUid || "",
          testToken: d.testToken || "",
        };
        setCfg(next);
        setIpsText(next.allowedIps.join("\n"));
        setLoading(false);
      },
      () => {
        toast.error("No permission to read provider config");
        setLoading(false);
      },
    );
  }, []);

  const base = (cfg.baseUrl || defaultCallbackBase).replace(/\/+$/, "");

  const save = async (patch?: Partial<ProviderConfig>) => {
    setSaving(true);
    const tid = toast.loading("Saving...");
    try {
      const next = { ...cfg, ...patch };
      await setDoc(
        doc(db, "game_private", "leadercc"),
        {
          secretKey: next.secretKey.trim(),
          allowedIps: ipsText
            .split(/[\s,]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          tokenTtlHours: Math.max(1, Number(next.tokenTtlHours) || 24),
          enabled: next.enabled,
          baseUrl: (next.baseUrl || "").trim(),
          gameListUrl: (next.gameListUrl || "").trim(),
          testUid: next.testUid || "",
          testToken: next.testToken || "",
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      toast.success("Saved", { id: tid });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed", { id: tid });
    } finally {
      setSaving(false);
    }
  };

  const findUser = async () => {
    const id = lookupId.trim();
    if (!id) return;
    setBusyTest(true);
    try {
      let snap = await getDocs(query(collection(db, "users"), where("displayId", "==", id), limit(1)));
      if (snap.empty) snap = await getDocs(query(collection(db, "users"), where("uid", "==", id), limit(1)));
      if (snap.empty) {
        toast.error("User not found");
        setTestUser(null);
        return;
      }
      const d = snap.docs[0].data();
      setTestUser({
        uid: snap.docs[0].id,
        name: d.displayName || d.name || "User",
        displayId: d.displayId || "",
        gameCoins: Math.floor(Number(d.gameCoins) || 0),
      });
    } catch {
      toast.error("Search failed");
    } finally {
      setBusyTest(false);
    }
  };

  /** Creates a long-lived test token (no expiry) for the chosen user and saves it as the test pair. */
  const createTestToken = async () => {
    if (!testUser) return;
    setBusyTest(true);
    const tid = toast.loading("Creating test token...");
    try {
      const token = `test_${randomHex(16)}`;
      await setDoc(doc(db, "game_tokens", token), {
        uid: testUser.uid,
        isTest: true,
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + 90 * 24 * 3600 * 1000),
      });
      if (cfg.testToken && cfg.testToken !== token) {
        // Revoke the previous test token.
        await setDoc(doc(db, "game_tokens", cfg.testToken), { revoked: true }, { merge: true }).catch(() => {});
      }
      await save({ testUid: testUser.uid, testToken: token });
      toast.success("Test token ready (valid 90 days)", { id: tid });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed", { id: tid });
    } finally {
      setBusyTest(false);
    }
  };

  const providerText = [
    "Tiamo Live Pro — LeaderCC integration",
    `Domain / base URL: ${base}`,
    `1. Query user information: ${base}/user_info`,
    `2. Update game currency: ${base}/update_coin`,
    `3. Order supplementation: ${base}/supply_order`,
    `Method: POST, Content-Type: application/json`,
    `Test uid: ${cfg.testUid || "-"}`,
    `Test token: ${cfg.testToken || "-"}`,
    `Key: ${cfg.secretKey || "-"}`,
  ].join("\n");

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="animate-spin text-emerald-500" size={40} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto md:py-8 space-y-6">
      <div className="flex items-center gap-3 mb-2">
        <div className="p-3 rounded-2xl bg-gradient-to-br from-purple-600 to-pink-600">
          <Server className="text-white" size={26} />
        </div>
        <div>
          <h1 className="text-2xl font-bold dark:text-white text-black">Game Provider (LeaderCC)</h1>
          <p className="text-sm text-gray-500">Endpoints, signing key and test account to send to the game provider.</p>
        </div>
      </div>

      {/* Endpoints */}
      <section className="rounded-2xl border dark:border-gray-800 p-6 space-y-4 bg-white dark:bg-white/[0.02]">
        <h2 className="font-bold dark:text-white text-black">① ② ③ ④ Endpoints & domain</h2>
        <CopyRow label="④ Domain / base URL" value={base} />
        <CopyRow label="① Query user information" value={`${base}/user_info`} />
        <CopyRow label="② Update game currency" value={`${base}/update_coin`} />
        <CopyRow label="③ Order supplementation (logged only, no coins added)" value={`${base}/supply_order`} />
        <div>
          <label className={labelCls}>Custom base URL (optional — leave empty to use the Cloud Functions URL)</label>
          <input className={inputCls} value={cfg.baseUrl} onChange={(e) => setCfg({ ...cfg, baseUrl: e.target.value })} placeholder={defaultCallbackBase} />
        </div>
      </section>

      {/* Key */}
      <section className="rounded-2xl border dark:border-gray-800 p-6 space-y-4 bg-white dark:bg-white/[0.02]">
        <h2 className="font-bold dark:text-white text-black flex items-center gap-2">
          <KeyRound size={18} className="text-emerald-500" /> ⑤ Signing key
        </h2>
        <p className="text-xs text-gray-500">
          Every request is signed with md5(fields + key). Share this key with the provider only. Changing it breaks games until the provider updates it too.
        </p>
        <div className="flex gap-2">
          <input className={`${inputCls} font-mono`} value={cfg.secretKey} onChange={(e) => setCfg({ ...cfg, secretKey: e.target.value })} placeholder="Generate or paste the key" />
          <button
            type="button"
            onClick={() => setCfg({ ...cfg, secretKey: randomKey(32) })}
            className="px-4 rounded-xl border dark:border-gray-700 dark:text-white text-black text-sm font-bold flex items-center gap-2 whitespace-nowrap"
          >
            <RefreshCw size={15} /> Generate
          </button>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Token validity (hours)</label>
            <input type="number" min={1} className={inputCls} value={cfg.tokenTtlHours} onChange={(e) => setCfg({ ...cfg, tokenTtlHours: Number(e.target.value) })} />
          </div>
          <div>
            <label className={labelCls}>Provider game list URL</label>
            <input className={inputCls} value={cfg.gameListUrl} onChange={(e) => setCfg({ ...cfg, gameListUrl: e.target.value })} placeholder="https://xxx.leadercc.com/games/prod_game_list.json" />
          </div>
        </div>
        <div>
          <label className={labelCls}>IP whitelist (optional, one per line — empty = allow all)</label>
          <textarea className={`${inputCls} h-20 font-mono text-xs`} value={ipsText} onChange={(e) => setIpsText(e.target.value)} placeholder="1.2.3.4" />
        </div>
        <Toggle
          label="Games server enabled"
          hint="Off = every provider request is refused and the app cannot start games"
          checked={cfg.enabled}
          onChange={(v) => setCfg({ ...cfg, enabled: v })}
        />
        <button
          disabled={saving}
          onClick={() => save()}
          className="w-full h-12 rounded-xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 text-white flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} Save settings
        </button>
      </section>

      {/* Test account */}
      <section className="rounded-2xl border dark:border-gray-800 p-6 space-y-4 bg-white dark:bg-white/[0.02]">
        <h2 className="font-bold dark:text-white text-black flex items-center gap-2">
          <UserRound size={18} className="text-emerald-500" /> ⑤ Test uid & token
        </h2>
        <p className="text-xs text-gray-500">
          Use a normal user account at level 2 or higher, with some Game Coins in it. The server refuses any other account.
        </p>
        <div className="flex gap-2">
          <input
            className={inputCls}
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && findUser()}
            placeholder="User ID (displayId) of a test account"
          />
          <button
            onClick={findUser}
            disabled={busyTest}
            className="px-5 rounded-xl bg-black text-white dark:bg-white dark:text-black font-bold text-sm disabled:opacity-50"
          >
            Find
          </button>
        </div>
        {testUser && (
          <div className="flex items-center justify-between p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/5">
            <div>
              <p className="font-bold dark:text-white text-black">{testUser.name}</p>
              <p className="text-xs text-gray-500">
                ID {testUser.displayId} · uid {testUser.uid} · {testUser.gameCoins.toLocaleString()} Game Coins
              </p>
            </div>
            <button
              onClick={createTestToken}
              disabled={busyTest}
              className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-sm font-bold disabled:opacity-50"
            >
              Create test token
            </button>
          </div>
        )}
        <CopyRow label="Test uid" value={cfg.testUid || ""} />
        <CopyRow label="Test token" value={cfg.testToken || ""} />
      </section>

      {/* All-in-one */}
      <section className="rounded-2xl border dark:border-gray-800 p-6 space-y-3 bg-white dark:bg-white/[0.02]">
        <h2 className="font-bold dark:text-white text-black flex items-center gap-2">
          <ShieldCheck size={18} className="text-emerald-500" /> Send to provider
        </h2>
        <pre className="p-4 rounded-xl bg-gray-50 dark:bg-black/40 text-xs dark:text-gray-200 text-gray-800 whitespace-pre-wrap break-all">{providerText}</pre>
        <button
          onClick={async () => {
            if (await copyText(providerText)) toast.success("Copied");
            else toast.error("Copy failed");
          }}
          className="px-4 py-2 rounded-xl border dark:border-gray-700 dark:text-white text-black text-sm font-bold flex items-center gap-2"
        >
          <Copy size={15} /> Copy all
        </button>
      </section>
    </div>
  );
}
