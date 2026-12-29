/** Withdraw money: how many taka a host gets for their coins. */

export type HostKind = "audio" | "video";
export type Rates = Record<HostKind, number>;

export const LAKH = 100000;

/** "Audio Live" / "Audio" -> audio, "Video Live" / "Video" -> video. */
export function parseKind(value: unknown): HostKind | null {
  const s = String(value ?? "").toLowerCase();
  if (s.includes("audio")) return "audio";
  if (s.includes("video")) return "video";
  return null;
}

/** Taka for [coins] at [perLakh] taka for each lakh. */
export function takaFor(coins: number, perLakh: number): number {
  return Math.round(((Number(coins) || 0) / LAKH) * (Number(perLakh) || 0) * 100) / 100;
}

/** The two rates; until they are saved, the old single rate counts for both. */
export function ratesFrom(config: Record<string, unknown> | undefined): Rates {
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const old = num(config?.bdtPerLakh);
  return {
    audio: config?.audioBdtPerLakh === undefined ? old : num(config.audioBdtPerLakh),
    video: config?.videoBdtPerLakh === undefined ? old : num(config.videoBdtPerLakh),
  };
}

/** What a request pays: fixed once approved, the current rate before that. */
export function requestTaka(
  w: { amount: number; status: string; paidBdt?: number; kind: HostKind | null },
  rates: Rates,
): number | null {
  if (w.status === "approved" && typeof w.paidBdt === "number") return w.paidBdt;
  if (!w.kind) return null;
  return takaFor(w.amount, rates[w.kind]);
}
