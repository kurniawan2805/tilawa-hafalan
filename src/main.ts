import "./style.css";
// Tilawa + ONNX runtime are heavy: lazy-load on first use so the shell paints fast.
type TilawaModule = typeof import("@tilawa/core/web");
let tilawaMod: TilawaModule | null = null;
async function loadTilawaModule(): Promise<TilawaModule> {
  tilawaMod ??= await import("@tilawa/core/web");
  return tilawaMod;
}
import { SURAHS } from "./surahs";

type Tilawa = Awaited<ReturnType<TilawaModule["createTilawa"]>>;
type Session = ReturnType<Tilawa["startMemorization"]>;
interface WordRef { surah: number; ayah: number; word: number }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const surahSel = $<HTMLSelectElement>("surah");
const fromIn = $<HTMLInputElement>("from");
const toIn = $<HTMLInputElement>("to");
const freeChk = $<HTMLInputElement>("free");
const pronChk = $<HTMLInputElement>("pron");
const statusEl = $("status");
const passageEl = $("passage");
const micBtn = $<HTMLButtonElement>("micBtn");
const fileIn = $<HTMLInputElement>("file");
const progressWrap = $("progressWrap");
const progress = $<HTMLProgressElement>("progress");
const progressText = $("progressText");
const detectedEl = $("detected");
const resultsEl = $("results");
const summaryEl = $("summary");
const mistakesEl = $("mistakes");
const bannerName = $("bannerName");
const bannerMeta = $("bannerMeta");
const bismillahEl = $("bismillah");
const qsizeIn = $<HTMLInputElement>("qsize");

// Default: Adi's current memorization, Maryam 30–35.
let surah = 19, fromAyah = 30, toAyah = 35;
let ayahWords: string[][] = []; // whole selected surah, lazy-loaded per surah
let tilawa: Tilawa | null = null;
let session: Session | null = null;
let mic: { stop(): Promise<unknown> } | null = null;
let running = false;
let readSet = new Set<string>();
let currentKey = "";
let lastDetected: WordRef | null = null;
let timerInt: number | undefined;

const key = (w: WordRef) => `${w.surah}:${w.ayah}:${w.word}`;
const surahName = (n: number) => SURAHS[n - 1]?.name ?? `Surah ${n}`;

for (const s of SURAHS) {
  const o = document.createElement("option");
  o.value = String(s.n);
  o.textContent = `${s.n}. ${s.name} (${s.meaning}) — ${s.ayahs} ayat`;
  surahSel.appendChild(o);
}
surahSel.value = String(surah);
fromIn.value = String(fromAyah);
toIn.value = String(toAyah);

function setStatus(msg: string) { statusEl.textContent = msg; }

async function loadSurahWords(n: number): Promise<string[][]> {
  const res = await fetch(`/ref/${n}.json`);
  if (!res.ok) throw new Error(`gagal memuat teks surah ${n}`);
  return (await res.json()).ayahs as string[][];
}

const arabicNum = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

function renderPassage() {
  const meta = SURAHS[surah - 1];
  bannerName.textContent = `سورة ${meta?.arabic ?? ""}`;
  bannerMeta.textContent = `${surahName(surah)} • ayat ${fromAyah}–${toAyah}`;
  // Bismillah heads a surah in the mushaf, except At-Taubah (9); in
  // Al-Fatihah it is ayah 1 itself, and mid-surah ranges continue the page.
  bismillahEl.hidden = !(fromAyah === 1 && surah !== 1 && surah !== 9);
  passageEl.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (let a = fromAyah; a <= toAyah; a++) {
    const words = ayahWords[a - 1] ?? [];
    words.forEach((w, i) => {
      const span = document.createElement("span");
      span.className = "w";
      span.id = `w-${surah}-${a}-${i + 1}`;
      span.textContent = w;
      frag.appendChild(span);
      frag.appendChild(document.createTextNode(" "));
    });
    const mark = document.createElement("span");
    mark.className = "ayahMark";
    mark.setAttribute("aria-label", `akhir ayat ${a}`);
    mark.textContent = ` ۝${arabicNum(a)} `;
    frag.appendChild(mark);
  }
  passageEl.appendChild(frag);
}

async function refreshPassage() {
  const meta = SURAHS[surah - 1];
  fromAyah = Math.min(Math.max(1, Number(fromIn.value) || 1), meta.ayahs);
  toAyah = Math.min(Math.max(fromAyah, Number(toIn.value) || fromAyah), meta.ayahs);
  fromIn.value = String(fromAyah); toIn.value = String(toAyah);
  fromIn.max = toIn.max = String(meta.ayahs);
  ayahWords = await loadSurahWords(surah);
  renderPassage();
  setStatus(freeChk.checked
    ? "Mode bebas: mulai baca dari mana saja."
    : `Siap: ${surahName(surah)} ayat ${fromAyah}–${toAyah}. Tekan “Mulai baca”.`);
}

function paintWord(w: WordRef, cls: string) {
  document.getElementById(`w-${w.surah}-${w.ayah}-${w.word}`)?.classList.add(cls);
}

function onEvent(e: { type: string; [k: string]: unknown }) {
  if (e.type === "position") {
    const obs = (e.observed as { word: WordRef }[] | undefined)?.[0]?.word;
    if (!obs) return;
    lastDetected = obs;
    if (freeChk.checked) {
      detectedEl.hidden = false;
      detectedEl.textContent = `Terdeteksi: ${surahName(obs.surah)} ayat ${obs.ayah}, kata ${obs.word}`;
      if (obs.surah !== surah || obs.ayah < fromAyah || obs.ayah > toAyah) {
        // Follow the reciter: show the detected ayah (whole ayah only).
        surah = obs.surah; surahSel.value = String(surah);
        fromAyah = toAyah = obs.ayah; fromIn.value = toIn.value = String(obs.ayah);
        void loadSurahWords(surah).then((w) => { ayahWords = w; renderPassage(); });
      }
    }
    const k = key(obs);
    if (currentKey && currentKey !== k) {
      const [s, a, w] = currentKey.split(":").map(Number);
      const prev = document.getElementById(`w-${s}-${a}-${w}`);
      prev?.classList.remove("current");
      prev?.classList.add("read");
      readSet.add(currentKey);
    }
    currentKey = k;
    const el = document.getElementById(`w-${obs.surah}-${obs.ayah}-${obs.word}`);
    el?.classList.add("current");
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  } else if (e.type === "checker" && e.state === "confirmed") {
    const loc = e.location as WordRef;
    const pron = !["wrong_word", "omitted_word", "added_word", "skipped_passage"].includes(e.errorClass as string);
    paintWord(loc, pron ? "warnPron" : "warnMem");
  }
}

const ERROR_ID: Record<string, string> = {
  wrong_word: "kata salah", omitted_word: "kata terlewat", added_word: "kata tambahan",
  skipped_passage: "bagian terlewat", short_vowel: "harakat pendek/salah", missing_shadda: "syaddah hilang",
  ghunna: "ghunnah", qalqalah: "qalqalah", tafkheem: "tafkhim/tarqiq", madd_natural: "mad terlalu pendek",
};

function showResults() {
  if (!session) return;
  const mistakes = session.mistakes() as unknown as { errorClass: string; location: WordRef; expected?: string; observed?: string }[];
  resultsEl.hidden = false;
  summaryEl.textContent = mistakes.length === 0
    ? "Tidak ada catatan. Bacaan bersih menurut Tilawa. 🎉"
    : `${mistakes.length} catatan — kata yang ditandai kuning (pengucapan) / merah (hafalan) di teks.`;
  mistakesEl.innerHTML = "";
  for (const m of mistakes) {
    const li = document.createElement("li");
    const wordText = ayahWords[m.location.ayah - 1]?.[m.location.word - 1] ?? "";
    li.textContent = `${surahName(m.location.surah)} ${m.location.ayah}:${m.location.word} ${wordText} — ${ERROR_ID[m.errorClass] ?? m.errorClass}` +
      (m.expected || m.observed ? ` (seharusnya ${m.expected ?? "?"}, terdengar ${m.observed ?? "?"})` : "");
    mistakesEl.appendChild(li);
  }
}

async function ensureTilawa(): Promise<Tilawa> {
  if (tilawa) return tilawa;
  progressWrap.hidden = false;
  setStatus("Mengunduh model Tilawa (sekali saja, lalu tersimpan di perangkat)…");
  const { createTilawa } = await loadTilawaModule();
  tilawa = await createTilawa({
    telemetry: false,
    tier: "auto", // lite on phones, full on desktop
    onProgress: (p) => {
      progress.value = p.fraction;
      progressText.textContent = p.fromCache ? "dari cache"
        : p.total > 0 ? `${Math.round(p.fraction * 100)}% (${(p.loaded/1048576).toFixed(0)}/${(p.total/1048576).toFixed(0)} MB)` : `${Math.round(p.fraction * 100)}%`;
    },
  });
  progressWrap.hidden = true;
  return tilawa;
}

function newSession(t: Tilawa): Session {
  readSet = new Set(); currentKey = ""; lastDetected = null;
  resultsEl.hidden = true;
  document.querySelectorAll(".w").forEach((el) => el.classList.remove("read", "current", "warnPron", "warnMem"));
  const policy = { pronunciation: pronChk.checked };
  session = freeChk.checked
    ? t.startFreeRecitation(policy)
    : t.startMemorization({ surah, fromAyah, toAyah }, policy);
  session.subscribe(onEvent as never);
  return session;
}

function micErrorMessage(err: unknown): string {
  const reason = (err as { reason?: string })?.reason;
  if (reason === "denied") return "Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan browser, lalu coba lagi.";
  if (reason === "unavailable") return "Mikrofon tidak ditemukan di perangkat ini.";
  if (reason === "insecure-context") return "Mikrofon butuh koneksi aman (HTTPS atau localhost).";
  return `Gagal membuka mikrofon: ${(err as Error)?.message ?? err}`;
}

micBtn.addEventListener("click", async () => {
  if (running && mic) {
    micBtn.disabled = true;
    await mic.stop();
    mic = null; running = false;
    window.clearInterval(timerInt);
    $("meterWrap").hidden = true;
    micBtn.disabled = false;
    micBtn.textContent = "🎙 Mulai baca";
    setStatus("Selesai. Lihat hasil di bawah.");
    showResults();
    return;
  }
  // prepareMicrophone must be called synchronously in the tap (iOS Safari).
  let prepared: ReturnType<TilawaModule["prepareMicrophone"]> | undefined;
  try { prepared = tilawaMod?.prepareMicrophone(); } catch { prepared = undefined; }
  micBtn.disabled = true;
  try {
    const t = await ensureTilawa();
    const s = newSession(t);
    const meterWrap = $("meterWrap"), fill = $("meterFill"), timer = $("timer");
    meterWrap.hidden = false;
    const t0 = Date.now();
    timerInt = window.setInterval(() => {
      const sec = Math.floor((Date.now() - t0) / 1000);
      timer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    }, 500);
    mic = await t.listen(s, { prepared, onLevel: (db) => {
      fill.style.width = `${Math.min(100, Math.max(0, (db + 60) / 60 * 100))}%`;
    } });
    running = true;
    micBtn.textContent = "⏹ Berhenti";
    setStatus("Mendengarkan… silakan baca. Kata yang sedang dibaca akan menyala.");
  } catch (err) {
    prepared?.release();
    setStatus(micErrorMessage(err));
  } finally {
    micBtn.disabled = false;
  }
});

fileIn.addEventListener("change", async () => {
  const file = fileIn.files?.[0];
  if (!file || running) return;
  running = true;
  micBtn.disabled = true;
  try {
    setStatus(`Memeriksa file “${file.name}”…`);
    const t = await ensureTilawa();
    const s = newSession(t);
    const ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const samples = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i += 4800) {
      await s.pushAudio(samples.subarray(i, i + 4800), buf.sampleRate);
    }
    await s.end();
    await ctx.close();
    setStatus(lastDetected
      ? `Selesai — terbaca sampai ${surahName(lastDetected.surah)} ayat ${lastDetected.ayah}.`
      : "Selesai — tidak ada posisi yang terdeteksi. Coba file yang lebih jelas.");
    showResults();
  } catch (err) {
    setStatus(`Gagal memeriksa file: ${(err as Error)?.message ?? err}`);
  } finally {
    running = false;
    micBtn.disabled = false;
    fileIn.value = "";
  }
});

surahSel.addEventListener("change", () => {
  surah = Number(surahSel.value);
  fromIn.value = "1"; toIn.value = String(SURAHS[surah - 1].ayahs);
  if (!running) void refreshPassage();
});
for (const el of [fromIn, toIn, freeChk]) el.addEventListener("change", () => { if (!running) void refreshPassage(); });

// Mushaf text size, remembered per device.
const savedSize = Number(localStorage.getItem("qsize"));
if (savedSize >= 1.4 && savedSize <= 2.7) qsizeIn.value = String(savedSize);
const applySize = () => {
  document.documentElement.style.setProperty("--qsize", `${qsizeIn.value}rem`);
  localStorage.setItem("qsize", qsizeIn.value);
};
qsizeIn.addEventListener("input", applySize);
applySize();
$("sizeDown").addEventListener("click", () => { qsizeIn.stepDown(); applySize(); });
$("sizeUp").addEventListener("click", () => { qsizeIn.stepUp(); applySize(); });

// Page theme: auto (system) / sepia paper / dark, remembered per device.
const themeBtns = [...document.querySelectorAll<HTMLButtonElement>("[data-theme]")];
function applyTheme(name: string) {
  if (name === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = name;
  themeBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === name)));
  localStorage.setItem("theme", name);
}
themeBtns.forEach((b) => b.addEventListener("click", () => applyTheme(b.dataset.theme ?? "auto")));
applyTheme(localStorage.getItem("theme") ?? "auto");

window.addEventListener("offline", () => setStatus("Kamu offline. Model & teks yang sudah terunduh tetap bisa dipakai."));
window.addEventListener("online", () => setStatus("Kembali online."));
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js"); });
}
void refreshPassage();
