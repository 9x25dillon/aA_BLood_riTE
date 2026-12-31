// ownAi.ts: prompts for, and hand-off to, an AI app the reader already uses.
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { clipboardText } from "./device";
import type { ChartResponse, Lens, Selection } from "../types";
import type { TarotReadingResponse } from "../api/client";

export const AI_APPS = [
  { name: "ChatGPT", url: "https://chatgpt.com/" },
  { name: "Claude", url: "https://claude.ai/new" },
  { name: "Gemini", url: "https://gemini.google.com/app" },
] as const;

const RULES =
  "You are writing an astrology reading for reflection. Use only the chart facts " +
  "below; do not recalculate them or add placements. Describe tendencies, not fixed " +
  "events, and give no medical, legal or financial advice. Write in clear, warm, " +
  "plain language with short '## ' section headings.";

const deg = (d: number, m: number) => `${d}°${String(m).padStart(2, "0")}'`;

/** The computed chart as text. Never includes the birth date, time or place. */
export function chartFacts(chart: ChartResponse): string {
  const planets = chart.planets.map((p) =>
    `- ${p.id}: ${deg(p.degree, p.minute)} ${p.sign}, house ${p.house}, ${p.dignity}${p.retrograde ? ", retrograde" : ""}`);
  const houses = chart.houses.map((h) => `- House ${h.index}: ${deg(h.degree, h.minute)} ${h.sign}`);
  const aspects = [...chart.aspects].sort((a, b) => a.orb - b.orb).slice(0, 30)
    .map((a) => `- ${a.p1} ${a.type} ${a.p2}, orb ${a.orb}°`);
  const patterns = chart.patterns.map((p) => `- ${p.type}: ${p.planets.join(", ")}`);
  const block = (title: string, rows: string[]) => (rows.length ? `${title}\n${rows.join("\n")}` : "");
  return [
    `Zodiac: ${chart.meta.zodiac}. House system: ${chart.meta.house_system}.`,
    block("PLACEMENTS", planets), block("HOUSE CUSPS", houses),
    block("CLOSEST ASPECTS", aspects), block("PATTERNS", patterns),
  ].filter(Boolean).join("\n\n");
}

export function askPrompt(
  chart: ChartResponse, question: string, lens: Lens, selection: Selection | null,
): string {
  const focus = selection
    ? `Focus on this ${selection.type}: ${selection.id.replace(/\|/g, " ")}. Explain its sign, house and aspects, then how it fits the whole chart.`
    : "Read the whole chart.";
  return [
    RULES, `Lens: ${lens}. ${focus}`,
    `Question: ${question.trim() || "What stands out most, and how can I work with it?"}`,
    chartFacts(chart),
  ].join("\n\n");
}

export function tarotPrompt(chart: ChartResponse | null, r: TarotReadingResponse): string {
  const cards = r.cards.map((c) =>
    `- ${c.position}: ${c.card.name}${c.reversed ? " (reversed)" : ""}. ${c.meaning}`);
  return [
    RULES, "Read this tarot spread. The cards are already drawn: do not redraw or change them.",
    `Question: ${r.question}`, `CARDS\n${cards.join("\n")}`,
    chart ? chartFacts(chart) : "",
  ].filter(Boolean).join("\n\n");
}

// The Android WebView has no navigator.share, so the app uses the native sheet.
export const canShare = (): boolean =>
  Capacitor.isNativePlatform() || (typeof navigator !== "undefined" && typeof navigator.share === "function");

export async function sharePrompt(text: string): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) await Share.share({ text });
    else await navigator.share({ text });
    return true;
  } catch { return false; }
}
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
export async function readClipboard(): Promise<string> {
  try { return (await clipboardText()).trim(); } catch { return ""; }
}
