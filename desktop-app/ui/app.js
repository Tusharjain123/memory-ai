// Floating recording strip: shown by the app while a recording is live.
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const $ = (id) => document.getElementById(id);
const NOTE = "On this device · tell others you're recording";
const PAUSE_ICON = '<svg viewBox="0 0 12 12" width="10" height="10"><rect x="2" y="1.5" width="2.6" height="9" rx="0.8" /><rect x="7.4" y="1.5" width="2.6" height="9" rx="0.8" /></svg>';
const RESUME_ICON = '<svg viewBox="0 0 12 12" width="10" height="10"><path d="M3 1.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1L3.9 1.1a.6.6 0 0 0-.9.5z" /></svg>';
let silentSince = null;
let paused = false;
let busy = false;

function clock(ms) {
  const s = Math.floor(ms / 1000);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

function note(text, warn) {
  $("note").textContent = text;
  $("note").title = text;
  $("note").classList.toggle("warn", Boolean(warn));
}

function setPaused(next) {
  paused = next;
  document.body.classList.toggle("paused", paused);
  $("pause-label").textContent = paused ? "Resume" : "Pause";
  $("pause").querySelector(".glyph").innerHTML = paused ? RESUME_ICON : PAUSE_ICON;
  $("pause").setAttribute("aria-label", paused ? "Resume recording" : "Pause recording");
  $("pause").title = paused ? "Resume (Space)" : "Pause (Space)";
}

async function refresh() {
  let status;
  try { status = await invoke("get_status"); } catch { return; }
  const rec = status.agent && status.agent.recording;
  if (!rec) {
    document.body.classList.add("saving");
    document.body.classList.remove("paused");
    $("state").textContent = "Saving";
    $("stop").disabled = true;
    $("pause").disabled = true;
    note("Uploading the recording · find it in Memories");
    return;
  }
  document.body.classList.remove("saving");
  $("stop").disabled = busy;
  $("pause").disabled = busy;
  setPaused(Boolean(rec.paused));
  $("state").textContent = paused ? "Paused" : "Recording";
  $("time").textContent = clock(rec.durationMs);
  $("title").textContent = rec.title;
  $("title").title = rec.title;
  $("lvl-mic").style.width = `${Math.min(100, Math.round(rec.microphoneLevel * 140))}%`;
  $("lvl-call").style.width = `${Math.min(100, Math.round(rec.meetingLevel * 140))}%`;
  if (paused) {
    silentSince = null;
    note("Paused · nothing is being recorded");
    return;
  }
  // No call audio for 10 seconds: the other side may not be heard.
  if (rec.meetingLevel < 0.005) silentSince = silentSince || Date.now();
  else silentSince = null;
  if (silentSince && Date.now() - silentSince > 10000) note("Can't hear the call · check audio output", true);
  else if (rec.droppedChunks > 0) note("Fell behind · a little audio was skipped", true);
  else note(NOTE);
}

async function togglePause() {
  if (busy || $("pause").disabled) return;
  busy = true;
  try {
    await invoke(paused ? "resume_recording" : "pause_recording");
  } catch (e) {
    note(String(e), true);
  } finally {
    busy = false;
    refresh();
  }
}

async function stop() {
  if ($("stop").disabled) return;
  busy = true;
  $("stop").disabled = true;
  $("pause").disabled = true;
  try { await invoke("stop_recording"); } catch (e) { note(String(e), true); }
  busy = false;
  refresh();
}

$("pause").addEventListener("click", togglePause);
$("stop").addEventListener("click", stop);
$("open").addEventListener("click", () => invoke("show_main_window", { route: "/record" }));
// Space pauses/resumes, ⌘. (Ctrl+. elsewhere) stops, while the strip has focus.
document.addEventListener("keydown", (event) => {
  if (event.code === "Space" && !event.repeat) { event.preventDefault(); togglePause(); }
  else if (event.key === "." && (event.metaKey || event.ctrlKey)) { event.preventDefault(); stop(); }
});

refresh();
setInterval(refresh, 500);
