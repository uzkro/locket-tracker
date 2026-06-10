import { useState, useEffect, useCallback, useMemo } from "react";
import { Heart, TrendingUp, Clock, Users, RefreshCw, Copy, ExternalLink, Flame, Key, CheckCircle, AlertCircle, Info, Award } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

const REWARDING_CONTRACT = "UQAVyWGkGJLgHAQ97zsNXNlIVM6IDb2rzpTJxH5KKdxaEl0F";
const REWARDING_CONTRACT_RAW = "0:15c961a41892e01c043def3b0d5cd94854ce880dbdabce94c9c47e4a29dc5a12";
const JETTON_MASTER = "EQBSgq-9i6aJhO1HKUK6BcrvuXIs5i4gN4_E2rukQ41gQtqq";
const BURN_ADDRESS = "UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJKZ";

interface Reward {
  amount: number;
  to: string;
  utime: number;
  txHash: string;
  lt: number;
  time: string;
}

const normalizeAddress = (addr: string): string => {
  if (!addr) return "";
  return addr.toUpperCase().trim().replace(/^(EQ|UQ|0:)/i, "");
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function HeartButton({ children, onClick, className = "", variant = "primary", ...props }: any) {
  const base = "group relative flex items-center justify-center gap-3 font-bold tracking-widest transition-all active:scale-95 shadow-xl overflow-hidden";
  const variants = {
    primary: "bg-gradient-to-br from-pink-500 via-rose-500 to-purple-600 hover:from-pink-400 hover:via-rose-400 hover:to-purple-500 text-white border border-pink-300/50",
    secondary: "bg-white/10 hover:bg-white/20 border border-white/30 text-white",
    accent: "bg-gradient-to-br from-pink-500 via-rose-500 to-purple-600 hover:from-pink-400 hover:via-rose-400 hover:to-purple-500 text-white border border-pink-300/50",
  };
  return (
    <button
      onClick={onClick}
      className={`${base} ${variants[variant as keyof typeof variants]} ${className} rounded-[3rem] px-8 py-4 text-lg relative`}
      {...props}
    >
      <div className="absolute inset-0 bg-white/20 scale-0 group-active:scale-150 transition-transform duration-300" />
      <Heart className="w-5 h-5 group-hover:scale-125 transition-transform" />
      {children}
    </button>
  );
}

function FloatingHearts() {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {Array.from({ length: 12 }).map((_, i) => (
        <Heart
          key={i}
          className="absolute text-pink-400/20 animate-float"
          style={{
            left: `${Math.random() * 100}%`,
            top: `${Math.random() * 100}%`,
            animationDelay: `-${Math.random() * 15}s`,
            fontSize: `${12 + Math.random() * 28}px`,
          }}
        />
      ))}
    </div>
  );
}

function App() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [personalRewards, setPersonalRewards] = useState<Reward[]>([]);
  const [tonPrice, setTonPrice] = useState<number>(0);
  const [jettonSupply, setJettonSupply] = useState<number>(0);
  const [jettonSymbol, setJettonSymbol] = useState<string>("$LOCKET");
  const [burnedTokens, setBurnedTokens] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [myAddress, setMyAddress] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem("tonapi_client_key") || "");
  const [keyStatus, setKeyStatus] = useState<"none" | "valid" | "invalid">("none");
  const [mode, setMode] = useState<'global' | 'personal'>('global');
  const [lastGlobalFetch, setLastGlobalFetch] = useState<number>(0);
  const [isRateLimited, setIsRateLimited] = useState(false);

  const shortAddr = useCallback((addr: string) => {
    if (!addr) return "";
    const a = addr.trim();
    if (a.length <= 12) return a;
    return `${a.slice(0, 6)}...${a.slice(-4)}`;
  }, []);

  const isPersonalMode = mode === 'personal' && !!myAddress;
  const displayedRewards = isPersonalMode ? personalRewards : rewards;

  const CACHE_TTL = 5 * 60 * 1000;

  const getFromCache = useCallback((key: string) => {
    const item = localStorage.getItem(key);
    if (!item) return null;
    const parsed = JSON.parse(item);
    if (Date.now() - parsed.timestamp > CACHE_TTL) {
      localStorage.removeItem(key);
      return null;
    }
    return { data: parsed.data, timestamp: parsed.timestamp };
  }, []);

  const saveToCache = useCallback((key: string, data: any) => {
    try {
      if (key === "locket_global_rewards" && Array.isArray(data) && data.length > 3000) {
        const trimmed = [...data].slice(0, 3000);
        localStorage.setItem(key, JSON.stringify({ data: trimmed, timestamp: Date.now() }));
        console.warn("Global rewards trimmed to 3000 newest (quota protection)");
      } else {
        localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
      }
    } catch (e: any) {
      if (e.name === "QuotaExceededError" || (e.message && e.message.toLowerCase().includes("quota"))) {
        console.warn("localStorage quota exceeded — skipping cache for", key);
        localStorage.removeItem(key);
      } else {
        console.error("Cache error", e);
      }
    }
  }, []);

  const fetchTonapi = useCallback(async (path: string) => {
    const url = `https://tonapi.io${path.startsWith('/') ? '' : '/'}${path}`;
    const headers: HeadersInit = {};
    const trimmedKey = apiKey.trim();
    if (trimmedKey) headers.Authorization = `Bearer ${trimmedKey}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      if (res.status === 401) {
        setKeyStatus("invalid");
        throw new Error("INVALID_KEY");
      }
      if (res.status === 429) {
        setIsRateLimited(true);
        throw new Error("RATE_LIMIT");
      }
      throw new Error(`HTTP ${res.status}`);
    }
    if (trimmedKey && keyStatus !== "valid") setKeyStatus("valid");
    return res.json();
  }, [apiKey, keyStatus]);

  const fetchTonPrice = useCallback(async () => {
    try {
      const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd");
      if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
      const data = await res.json();
      const price = data["the-open-network"]?.usd || 0;
      if (price > 0) setTonPrice(price);
    } catch {
      console.warn("CoinGecko price unavailable — keeping previous value");
    }
  }, []);

  const fetchJettonInfo = useCallback(async () => {
    try {
      const data = await fetchTonapi(`/v2/jettons/${JETTON_MASTER}`);
      if (data.jetton) {
        const raw = BigInt(data.jetton.total_supply || "0");
        const dec = data.jetton.decimals ?? 9;
        setJettonSupply(Number(raw) / Math.pow(10, dec));
        setJettonSymbol(data.jetton.symbol || "$LOCKET");
      }
    } catch (e) {
      console.warn("Jetton info fetch failed (non-critical)", e);
    }
  }, [fetchTonapi]);

  const fetchBurnedTokens = useCallback(async () => {
    try {
      const data = await fetchTonapi(`/v2/accounts/${BURN_ADDRESS}/jettons/${JETTON_MASTER}`);
      const balance = BigInt(data.balance || "0");
      const dec = data.jetton?.decimals ?? 9;
      setBurnedTokens(Number(balance) / Math.pow(10, dec));
    } catch {}
  }, [fetchTonapi]);

  const fetchGlobalRewards = useCallback(async (forceFresh = false) => {
    const cacheKey = "locket_global_rewards";
    const cache = getFromCache(cacheKey);
    if (cache && !forceFresh) {
      setRewards(cache.data);
      setLastGlobalFetch(cache.timestamp);
      return;
    }
    let all: Reward[] = [];
    let beforeLt: string | null = null;
    let pages = 0;
    const MAX_PAGES = 600;
    const MAX_TXS = 25000;

    while (pages < MAX_PAGES && all.length < MAX_TXS) {
      let url = `/v2/blockchain/accounts/${REWARDING_CONTRACT}/transactions?limit=100`;
      if (beforeLt) url += `&before_lt=${beforeLt}`;
      try {
        const data = await fetchTonapi(url);
        const txs: any[] = data.transactions || [];
        if (txs.length === 0) break;

        for (const tx of txs) {
          for (const msg of (tx.out_msgs || [])) {
            if (msg.value && parseInt(msg.value) > 0 && msg.destination?.address) {
              const amount = parseInt(msg.value) / 1e9;
              const dest = msg.destination.address;
              if (dest.toUpperCase() !== "0:0000000000000000000000000000000000000000000000000000000000000000") {
                all.push({
                  amount,
                  to: dest,
                  utime: tx.utime,
                  txHash: tx.hash,
                  lt: tx.lt,
                  time: new Date(tx.utime * 1000).toLocaleString(),
                });
              }
            }
          }
        }
        beforeLt = txs[txs.length - 1].lt.toString();
        pages++;
        await sleep(pages % 4 === 0 ? 2200 : 750);
      } catch (e: any) {
        if (e.message === "RATE_LIMIT") {
          console.warn("Rate limit on global — saving partial");
          setIsRateLimited(true);
          if (all.length > 0) {
            const uniqueMap = new Map<string, Reward>();
            all.forEach((r, index) => uniqueMap.set(`${r.txHash}-${r.lt}-${r.to}-${r.amount.toFixed(6)}-${index}`, r));
            const final = Array.from(uniqueMap.values()).sort((a, b) => b.utime - a.utime);
            setRewards(final);
            saveToCache(cacheKey, final);
            setLastGlobalFetch(Date.now());
          }
          break;
        }
        console.error("Global fetch error", e);
        break;
      }
    }

    if (all.length > 0) {
      const uniqueMap = new Map<string, Reward>();
      all.forEach((r, index) => {
        const key = `${r.txHash}-${r.lt}-${r.to}-${r.amount.toFixed(6)}-${index}`;
        if (!uniqueMap.has(key)) uniqueMap.set(key, r);
      });
      const final = Array.from(uniqueMap.values()).sort((a, b) => b.utime - a.utime);
      setRewards(final);
      saveToCache(cacheKey, final);
      setLastGlobalFetch(Date.now());
    }
    setIsRateLimited(false);
    console.log(`✅ Global rewards: ${all.length} txs | Pages: ${pages}`);
  }, [fetchTonapi, getFromCache, saveToCache]);

  const fetchPersonalRewards = useCallback(async (address: string, forceFresh = false) => {
    if (!address) return;
    const norm = normalizeAddress(address);
    const cacheKey = `locket_personal_${norm}`;
    const cache = getFromCache(cacheKey);
    if (cache && !forceFresh) {
      setPersonalRewards(cache.data);
      return;
    }
    let all: Reward[] = [];
    let beforeLt: string | null = null;
    let pages = 0;
    const MAX_PAGES = 250;

    while (pages < MAX_PAGES) {
      let url = `/v2/blockchain/accounts/${address}/transactions?limit=100`;
      if (beforeLt) url += `&before_lt=${beforeLt}`;
      try {
        const data = await fetchTonapi(url);
        const txs = data.transactions || [];
        if (txs.length === 0) break;

        for (const tx of txs) {
          const inMsg = tx.in_msg;
          if (inMsg && inMsg.value && parseInt(inMsg.value) > 0) {
            const sourceAddr = (inMsg.source?.address || "").toUpperCase().trim();
            if (sourceAddr === REWARDING_CONTRACT_RAW.toUpperCase()) {
              const amount = parseInt(inMsg.value) / 1e9;
              all.push({
                amount,
                to: address,
                utime: tx.utime,
                txHash: tx.hash,
                lt: tx.lt,
                time: new Date(tx.utime * 1000).toLocaleString(),
              });
            }
          }
        }
        beforeLt = txs[txs.length - 1].lt.toString();
        pages++;
        await sleep(pages % 3 === 0 ? 2800 : 850);
      } catch (e: any) {
        if (e.message === "RATE_LIMIT") {
          console.warn("Rate limit during personal");
          setIsRateLimited(true);
          if (all.length > 0) {
            const uniqueMap = new Map<string, Reward>();
            all.forEach((r, i) => uniqueMap.set(`${r.txHash}-${r.lt}-${i}`, r));
            const final = Array.from(uniqueMap.values()).sort((a, b) => b.utime - a.utime);
            setPersonalRewards(final);
            saveToCache(cacheKey, final);
          }
          return;
        }
        console.error(e);
        break;
      }
    }

    if (all.length > 0) {
      const uniqueMap = new Map<string, Reward>();
      all.forEach((r, i) => uniqueMap.set(`${r.txHash}-${r.lt}-${i}`, r));
      const final = Array.from(uniqueMap.values()).sort((a, b) => b.utime - a.utime);
      setPersonalRewards(final);
      saveToCache(cacheKey, final);
      console.log(`✅ Personal rewards for ${shortAddr(address)}: ${final.length} txs`);
    }
    setIsRateLimited(false);
  }, [fetchTonapi, getFromCache, saveToCache, shortAddr]);

  const testApiKey = useCallback(async () => {
    if (!apiKey.trim()) {
      setKeyStatus("none");
      return;
    }
    try {
      await fetchTonapi("/v2/blockchain/masterchain-head");
      setKeyStatus("valid");
      alert("✅ TONAPI key valid! Higher limits activated.");
    } catch (e: any) {
      setKeyStatus("invalid");
      alert(e.message === "INVALID_KEY" ? "❌ Invalid key" : "❌ Could not validate key");
    }
  }, [apiKey, fetchTonapi]);

  const fetchAllData = useCallback(async (forceFresh = false) => {
    setLoading(true);
    setIsRateLimited(false);
    try {
      await fetchTonPrice();
      await sleep(120);
      await fetchJettonInfo();
      await sleep(120);
      await fetchBurnedTokens();
      await sleep(120);
      await fetchGlobalRewards(forceFresh);
      if (isPersonalMode && myAddress) {
        await sleep(200);
        await fetchPersonalRewards(myAddress, forceFresh);
      }
    } catch (e) {
      console.warn("Some fetches had non-fatal issues", e);
    } finally {
      setLastUpdated(new Date());
      setLoading(false);
    }
  }, [fetchTonPrice, fetchJettonInfo, fetchBurnedTokens, fetchGlobalRewards, fetchPersonalRewards, isPersonalMode, myAddress]);

  useEffect(() => {
    if (apiKey.trim()) localStorage.setItem("tonapi_client_key", apiKey.trim());
    else localStorage.removeItem("tonapi_client_key");
  }, [apiKey]);

  useEffect(() => {
    fetchAllData(false);
    const interval = setInterval(() => fetchAllData(false), 300000);
    return () => clearInterval(interval);
  }, [fetchAllData]);

  useEffect(() => {
    if (isPersonalMode && myAddress) fetchPersonalRewards(myAddress, false);
  }, [myAddress, mode, fetchPersonalRewards, isPersonalMode]);

  // ====================== CALCULATIONS ======================
  const totalTON = useMemo(() => displayedRewards.reduce((sum, r) => sum + r.amount, 0), [displayedRewards]);
  const totalUSD = useMemo(() => totalTON * tonPrice, [totalTON, tonPrice]);
  const now = Date.now() / 1000;
  const last24h = useMemo(() => displayedRewards.filter(r => now - r.utime < 86400), [displayedRewards, now]);
  const last7d = useMemo(() => displayedRewards.filter(r => now - r.utime < 604800), [displayedRewards, now]);
  const h24TON = useMemo(() => last24h.reduce((sum, r) => sum + r.amount, 0), [last24h]);
  const h7dTON = useMemo(() => last7d.reduce((sum, r) => sum + r.amount, 0), [last7d]);
  const chartData = useMemo(() => {
    const dailyMap = new Map<string, number>();
    displayedRewards.forEach(r => {
      const date = new Date(r.utime * 1000).toISOString().split("T")[0];
      dailyMap.set(date, (dailyMap.get(date) || 0) + r.amount);
    });
    return Array.from(dailyMap.entries())
      .map(([date, amount]) => ({ date, amount }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30);
  }, [displayedRewards]);
  const topHolders = useMemo(() => {
    const holderMap = new Map<string, number>();
    rewards.forEach(r => holderMap.set(r.to, (holderMap.get(r.to) || 0) + r.amount));
    return Array.from(holderMap.entries())
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10);
  }, [rewards]);
  const cacheAge = useMemo(() => {
    if (!lastGlobalFetch) return "just now";
    return `${Math.floor((Date.now() - lastGlobalFetch) / 60000)} min ago`;
  }, [lastGlobalFetch]);

  const formatBurned = (num: number) => {
    if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return num.toLocaleString();
  };

  // ====================== RENDER ======================
  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0a23] via-[#1a0a2e] to-[#2e0a2e] text-white font-sans overflow-hidden relative">
      <FloatingHearts />
      <div className="border-b border-white/10 bg-black/60 backdrop-blur-3xl sticky top-0 z-50 shadow-2xl">
        <div className="max-w-7xl mx-auto px-8 py-6 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <div className="relative flex items-center justify-center w-16 h-16">
              <div className="absolute inset-0 bg-pink-500/30 rounded-full blur-2xl animate-pulse" />
              <Heart className="w-16 h-16 text-pink-400 drop-shadow-[0_0_30px_rgb(236,72,153)]" />
            </div>
            <div>
              <h1 className="text-5xl font-black tracking-[-3px] bg-gradient-to-r from-white via-pink-100 to-pink-300 bg-clip-text text-transparent">
                $Locket
              </h1>
              <p className="text-pink-300 text-sm font-medium tracking-[4px] -mt-1">HEART REWARDS</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className={`flex items-center gap-2.5 px-6 py-3 rounded-3xl text-sm font-medium border transition-all ${
              keyStatus === "valid" ? "bg-emerald-500/10 border-emerald-400 text-emerald-400" :
              keyStatus === "invalid" ? "bg-red-500/10 border-red-400 text-red-400" :
              "bg-white/5 border-white/20 text-white/70"
            }`}>
              {keyStatus === "valid" && <CheckCircle className="w-4 h-4" />}
              {keyStatus === "invalid" && <AlertCircle className="w-4 h-4" />}
              {keyStatus === "none" && <Info className="w-4 h-4" />}
              <span>{keyStatus === "valid" ? "KEY ACTIVE 💖" : keyStatus === "invalid" ? "INVALID KEY" : "PUBLIC MODE"}</span>
            </div>
            <div className="flex items-center gap-2 bg-white/5 px-6 py-3 rounded-3xl border border-white/10">
              <div className="w-3 h-3 bg-emerald-400 rounded-full animate-pulse" />
              <span className="text-sm font-medium">LIVE</span>
            </div>
            {lastGlobalFetch > 0 && (
              <div className="text-xs px-5 py-3 bg-white/5 rounded-3xl border border-white/10 text-pink-300">
                ♥ Cached {cacheAge}
              </div>
            )}
            <HeartButton onClick={() => fetchAllData(false)} variant="primary">
              <RefreshCw className="w-5 h-5" /> REFRESH
            </HeartButton>
            <HeartButton onClick={() => fetchAllData(true)} variant="accent" className="text-sm py-3.5">
              FORCE FRESH
            </HeartButton>
          </div>
        </div>
      </div>

      {loading && (
        <div className="max-w-7xl mx-auto px-8 mt-8">
          <div className="bg-white/5 backdrop-blur-xl border border-pink-400/30 rounded-3xl p-6 flex items-center gap-4">
            <RefreshCw className="w-7 h-7 animate-spin text-pink-400" />
            <span className="font-medium text-pink-200">Fetching full history...</span>
          </div>
        </div>
      )}

      {isRateLimited && (
        <div className="max-w-7xl mx-auto px-8 mt-4">
          <div className="bg-amber-400/10 border border-amber-400/30 text-amber-300 rounded-3xl p-5 flex items-center gap-4">
            <AlertCircle className="w-6 h-6" />
            Rate limited by TONAPI — showing cached / partial data
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-8 py-10">
        <div className="relative mb-12 bg-white/5 backdrop-blur-3xl border border-white/10 rounded-[3rem] p-10 shadow-2xl">
          <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-gradient-to-r from-pink-500 to-rose-500 text-white text-xs font-bold tracking-widest px-8 py-1.5 rounded-full border border-white/30 shadow-lg">
            ENTER YOUR HEART WALLET
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end pt-6">
            <div className="lg:col-span-5">
              <label className="block text-pink-300 text-sm font-medium mb-3 tracking-widest">YOUR TON WALLET</label>
              <input
                type="text"
                value={myAddress}
                onChange={(e) => setMyAddress(e.target.value.trim())}
                placeholder="EQ... or UQ... (or raw 0:...)"
                className="w-full bg-white/10 border-2 border-white/20 focus:border-pink-400 rounded-3xl px-8 py-7 text-xl font-mono placeholder:text-white/40 outline-none transition-all"
              />
            </div>
            <div className="lg:col-span-5">
              <div className="flex justify-between items-center mb-3">
                <label className="block text-pink-300 text-sm font-medium tracking-widest">TONAPI CLIENT KEY</label>
                <a href="https://t.me/tonapi_bot" target="_blank" rel="noopener noreferrer" className="text-xs text-pink-400 hover:text-white flex items-center gap-1.5">
                  GET FREE KEY <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="flex gap-4">
                <input
                  type="text"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="clientSideKey from @tonapi_bot"
                  className="flex-1 bg-white/10 border-2 border-white/20 focus:border-pink-400 rounded-3xl px-8 py-7 text-xl font-mono placeholder:text-white/40 outline-none transition-all"
                />
                <HeartButton onClick={testApiKey} variant="secondary" className="px-10">
                  <Key className="w-5 h-5" /> TEST
                </HeartButton>
              </div>
            </div>
            <div className="lg:col-span-2">
              <HeartButton onClick={() => setMode(myAddress ? "personal" : "global")} className="w-full py-8 text-2xl">
                {myAddress ? "MY HEART REWARDS" : "GLOBAL REWARDS"}
              </HeartButton>
              {isPersonalMode && (
                <button onClick={() => { setMyAddress(""); setMode("global"); }} className="text-pink-300 hover:text-white text-sm mt-4 underline block mx-auto">
                  ← Back to Global
                </button>
              )}
            </div>
          </div>
        </div>

        {isPersonalMode && (
          <div className="text-center mb-10">
            <p className="inline-flex items-center gap-3 bg-white/10 px-8 py-4 rounded-3xl text-pink-200 font-medium">
              Showing rewards for <span className="font-mono bg-black/50 px-4 py-1 rounded-2xl">{shortAddr(myAddress)}</span>
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-6 mb-16">
          {[
            { label: isPersonalMode ? "YOUR TOTAL" : "TOTAL DISTRIBUTED", value: `${totalTON.toFixed(2)} TON`, sub: `$${totalUSD.toFixed(2)}`, icon: Heart },
            { label: isPersonalMode ? "YOUR 24H" : "LAST 24H", value: `${h24TON.toFixed(2)} TON`, sub: `$${(h24TON * tonPrice).toFixed(2)}`, icon: TrendingUp },
            { label: isPersonalMode ? "YOUR 7D" : "LAST 7 DAYS", value: `${h7dTON.toFixed(2)} TON`, sub: `$${(h7dTON * tonPrice).toFixed(2)}`, icon: Clock },
            {
              label: "BURNED $LOCKET",
              value: formatBurned(burnedTokens),
              sub: jettonSupply > 0
                ? `${jettonSymbol} • ${((burnedTokens / jettonSupply) * 100).toFixed(1)}% burned`
                : jettonSymbol,
              icon: Flame
            },
            { label: isPersonalMode ? "RECEIVED" : "REWARDS PAID", value: displayedRewards.length.toString(), sub: "transactions", icon: Users },
          ].map((stat, i) => (
            <div key={i} className="group bg-white/5 backdrop-blur-3xl border border-white/10 hover:border-pink-400/50 rounded-3xl p-8 hover:-translate-y-2 transition-all relative overflow-hidden">
              <div className="absolute top-6 right-6 opacity-10 group-hover:opacity-30 transition-opacity">
                <stat.icon className="w-20 h-20" />
              </div>
              <p className="text-pink-300 text-sm font-medium tracking-widest mb-2">{stat.label}</p>
              <p className="text-5xl font-black tracking-tighter mt-3">{stat.value}</p>
              <p className="text-2xl text-white/70 mt-1">{stat.sub}</p>
            </div>
          ))}
        </div>

        <div className="bg-white/5 backdrop-blur-3xl border border-white/10 rounded-3xl p-10 mb-16">
          <h2 className="text-3xl font-bold mb-8 flex items-center gap-4">
            <Award className="w-9 h-9 text-pink-400" />
            {isPersonalMode ? "YOUR REWARDS JOURNEY" : "COMMUNITY HEART FLOW"}
          </h2>
          <ResponsiveContainer width="100%" height={380}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ffffff15" />
              <XAxis dataKey="date" stroke="#ec4899" />
              <YAxis stroke="#ec4899" />
              <Tooltip contentStyle={{ backgroundColor: "#1a0a2e", border: "none", borderRadius: "16px", boxShadow: "0 0 30px rgba(236, 72, 153, 0.3)" }} />
              <Line type="natural" dataKey="amount" stroke="#ec4899" strokeWidth={6} dot={{ fill: "#fff", stroke: "#ec4899", r: 6, strokeWidth: 3 }} activeDot={{ r: 10, fill: "#fff" }} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className={`grid ${isPersonalMode ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2"} gap-8`}>
          <div className="bg-white/5 backdrop-blur-3xl border border-white/10 rounded-3xl p-8">
            <h2 className="text-3xl font-bold mb-8 flex items-center gap-4">
              <Clock className="w-8 h-8 text-pink-400" />
              {isPersonalMode ? "YOUR RECENT HEARTS" : "LATEST REWARDS"}
            </h2>
            <div className="max-h-[560px] overflow-auto pr-2 custom-scroll">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-white/10 text-pink-300 text-sm uppercase tracking-widest">
                    <th className="text-left pb-6">TIME</th>
                    <th className="text-right pb-6">AMOUNT</th>
                    {!isPersonalMode && <th className="text-left pb-6 pl-12">RECEIVER</th>}
                    <th className="w-14"></th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-white/10">
                  {displayedRewards.slice(0, 80).map((r, index) => {
                    const usd = r.amount * tonPrice;
                    const txLink = `https://tonscan.org/tx/${r.txHash}`;
                    return (
                      <tr key={`${r.txHash}-${index}`} className="hover:bg-white/5 transition-all group">
                        <td className="py-6 text-white/70 font-light">{r.time}</td>
                        <td className="py-6 text-right font-semibold">
                          {r.amount.toFixed(4)} <span className="text-pink-400">TON</span>
                          <div className="text-xs text-pink-300/70">≈ ${usd.toFixed(2)}</div>
                        </td>
                        {!isPersonalMode && (
                          <td className="py-6 pl-12 font-mono text-white/70 group-hover:text-white transition-colors">
                            {shortAddr(r.to)}
                          </td>
                        )}
                        <td className="py-6">
                          <a href={txLink} target="_blank" rel="noopener noreferrer" className="text-pink-400 hover:text-pink-300 block">
                            <ExternalLink className="w-5 h-5" />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {!isPersonalMode && (
            <div className="bg-white/5 backdrop-blur-3xl border border-white/10 rounded-3xl p-8">
              <h2 className="text-3xl font-bold mb-8 flex items-center gap-4">
                <Users className="w-8 h-8 text-pink-400" /> TOP HEART RECIPIENTS
              </h2>
              <div className="space-y-4">
                {topHolders.map(([addr, total], i) => {
                  const usd = total * tonPrice;
                  return (
                    <div key={addr} className="flex items-center justify-between bg-white/5 hover:bg-white/10 rounded-3xl px-8 py-6 group transition-all">
                      <div className="flex items-center gap-6">
                        <div className="w-11 h-11 bg-gradient-to-br from-pink-500 to-rose-500 rounded-2xl flex items-center justify-center font-bold text-lg shadow-inner">
                          {i + 1}
                        </div>
                        <div className="font-mono text-lg text-white/80">{shortAddr(addr)}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-2xl">{total.toFixed(4)} TON</div>
                        <div className="text-pink-300/70 text-sm">${usd.toFixed(2)}</div>
                      </div>
                      <button onClick={() => navigator.clipboard.writeText(addr)} className="text-pink-400 hover:text-pink-300 opacity-0 group-hover:opacity-100 transition-all">
                        <Copy className="w-6 h-6" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="mt-20 text-center text-white/40 text-sm flex flex-col items-center gap-3 pb-12">
          <div className="flex items-center gap-2">
            Built with ❤️ for the <span className="text-pink-400 font-medium">$Locket</span> community
          </div>
          <div>Last updated: {lastUpdated.toLocaleTimeString()} {loading && <RefreshCw className="inline w-3 h-3 animate-spin ml-1" />}</div>
        </div>
      </div>
    </div>
  );
}

export default App;
