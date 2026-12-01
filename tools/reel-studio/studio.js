const $ = (id) => document.getElementById(id);
const form = $("editor");
const canvas = $("artwork");
const context = canvas.getContext("2d");
const video = $("source-video");
const photo = $("source-photo");
const result = $("result");
const download = $("download");
const play = $("play");
const status = $("status");
const fonts = '"Nirmala UI", "Noto Sans Telugu", system-ui, sans-serif';
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
let sourceUrl;
let resultUrl;
let revision = 0;
let activeRender = false;
let artworkFits = true;
let audioUrl;
const audioPlayer = $("audio-preview");

function wrap(text, width) {
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/u)) {
      const joined = line ? `${line} ${word}` : word;
      if (context.measureText(joined).width <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const { segment } of graphemes.segment(word)) {
        if (line && context.measureText(line + segment).width > width) {
          lines.push(line);
          line = "";
        }
        line += segment;
      }
    }
    lines.push(line);
  }
  return lines;
}

function write(text, { maxSize, minSize, weight, width, height, anchor, bottom, color }) {
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "top";
  for (let size = maxSize; size >= minSize; size -= 1) {
    context.font = `${weight} ${size}px ${fonts}`;
    const lines = wrap(text, width);
    const lineHeight = Math.ceil(size * 1.28);
    if (lines.length * lineHeight > height) continue;
    const top = bottom ? anchor - lines.length * lineHeight : anchor;
    lines.forEach((line, index) => context.fillText(line, 360, top + index * lineHeight));
    return true;
  }
  return false;
}

function draw() {
  for (const field of ["headline", "summary"]) {
    $(`${field}-count`).textContent = `${$(field).value.length} / ${$(field).maxLength}`;
  }
  $("audio-level").textContent = `${$("audio-volume").value}%`;
  context.clearRect(0, 0, 720, 1280);
  context.fillStyle = "#510604";
  context.fillRect(0, 0, 720, 354);
  context.fillStyle = "#f1dabd";
  context.fillRect(0, 952, 720, 328);
  context.lineWidth = 104;
  context.strokeStyle = "rgba(255,255,255,.075)";
  context.beginPath();
  context.roundRect(354, -4, 280, 278, [140, 140, 0, 140]);
  context.stroke();
  context.strokeStyle = "rgba(255,255,255,.14)";
  context.beginPath();
  context.roundRect(278, 1056, 438, 440, [110, 220, 0, 0]);
  context.stroke();
  context.fillStyle = "#510604";
  context.fillRect(698, 472, 22, 334);
  context.fillStyle = "#fffaf3";
  context.fillRect(601, 391, 94, 2);
  context.textAlign = "right";
  context.textBaseline = "top";
  context.font = "bold 35px system-ui";
  context.fillText("open", 696, 384);
  context.font = "bold 14px system-ui";
  context.fillText("Vaartha", 695, 415);

  const headline = write($("headline").value.trim() || "Headline", {
    maxSize: 54, minSize: 29, weight: 700, width: 642, height: 224, anchor: 339, bottom: true, color: "#fff9ef",
  });
  const summary = write($("summary").value.trim() || "Summary", {
    maxSize: 42, minSize: 26, weight: 400, width: 610, height: 232, anchor: 978, color: "#510604",
  });
  artworkFits = headline && summary;
}

function showDraft() {
  revision++;
  if (resultUrl) {
    result.pause();
    result.removeAttribute("src");
    result.load();
    URL.revokeObjectURL(resultUrl);
    resultUrl = undefined;
  }
  result.hidden = true;
  $("preview-state").textContent = "Draft · 720 × 1280";
  download.hidden = true;
  $("draft").hidden = false;
  play.hidden = video.hidden;
  draw();
  status.textContent = artworkFits ? "" : "Shorten the headline or summary to fit the template.";
}

form.addEventListener("input", (event) => {
  if (event.target === $("media") || event.target === $("story") || event.target === $("audio")) return;
  photo.style.objectFit = video.style.objectFit = $("fit").value;
  video.muted = $("mute").checked;
  audioPlayer.volume = Number($("audio-volume").value) / 100;
  showDraft();
});

for (const field of document.querySelectorAll(".drop")) {
  const input = field.querySelector("input");
  field.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    field.classList.add("is-over");
  });
  field.addEventListener("dragleave", (event) => {
    if (!field.contains(event.relatedTarget)) field.classList.remove("is-over");
  });
  field.addEventListener("drop", (event) => {
    event.preventDefault();
    field.classList.remove("is-over");
    const file = event.dataTransfer.files[0];
    if (!file) return;
    if (!input.accept.split(",").some(extension => file.name.toLowerCase().endsWith(extension))) {
      status.textContent = "This file format is not supported here.";
      return;
    }
    const dropped = new DataTransfer();
    dropped.items.add(file);
    input.files = dropped.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

$("audio").addEventListener("change", () => {
  audioPlayer.pause();
  audioPlayer.removeAttribute("src");
  audioPlayer.load();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  const file = $("audio").files[0];
  audioUrl = file ? URL.createObjectURL(file) : undefined;
  $("audio-tools").hidden = !audioUrl;
  if (audioUrl) audioPlayer.src = audioUrl;
  audioPlayer.volume = Number($("audio-volume").value) / 100;
  showDraft();
});

$("remove-audio").addEventListener("click", () => {
  $("audio").value = "";
  $("audio").dispatchEvent(new Event("change"));
  $("audio").focus();
});

$("media").addEventListener("change", () => {
  video.pause();
  video.removeAttribute("src");
  video.load();
  photo.removeAttribute("src");
  if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  const file = $("media").files[0];
  photo.hidden = video.hidden = true;
  if (file) {
    sourceUrl = URL.createObjectURL(file);
    const target = /\.(?:jpe?g|png|webp)$/i.test(file.name) ? photo : video;
    target.hidden = false;
    target.src = sourceUrl;
  }
  showDraft();
});

play.addEventListener("click", async () => {
  if (!video.paused) {
    video.pause();
    return;
  }
  try {
    if (video.currentTime >= Number($("duration").value)) video.currentTime = 0;
    await video.play();
  } catch {
    status.textContent = "This browser cannot preview the source. You can still render and review the MP4.";
  }
});
video.addEventListener("timeupdate", () => {
  if (video.currentTime >= Number($("duration").value)) video.pause();
});
video.addEventListener("play", () => { play.textContent = "Pause source video"; });
video.addEventListener("pause", () => { play.textContent = "Play source video"; });

$("story").addEventListener("change", async () => {
  const file = $("story").files[0];
  if (!file) return;
  try {
    const story = JSON.parse(await file.text());
    if (typeof story.headline !== "string" || typeof story.summary !== "string"
      || story.headline.length > 240 || story.summary.length > 400) throw Error("Invalid story");
    $("headline").value = story.headline;
    $("summary").value = story.summary;
    if (typeof story.duration === "number") $("duration").value = String(story.duration);
    if (story.fit === "contain" || story.fit === "cover") $("fit").value = story.fit;
    if (typeof story.mute === "boolean") $("mute").checked = story.mute;
    if (typeof story.audioVolume === "number") $("audio-volume").value = String(story.audioVolume);
    form.dispatchEvent(new Event("input"));
  } catch {
    status.textContent = "Import a JSON file with a headline and summary within the field limits.";
  } finally {
    $("story").value = "";
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (activeRender) return;
  draw();
  const file = $("media").files[0];
  const audio = $("audio").files[0];
  if (!artworkFits || !$("headline").value.trim() || !$("summary").value.trim()) {
    status.textContent = "Enter a headline and summary that fit the template.";
    return;
  }
  if (file.size > 75 * 1024 * 1024) {
    status.textContent = "Choose a media file under 75 MB.";
    return;
  }
  if (audio && audio.size > 10 * 1024 * 1024) {
    status.textContent = "Choose a custom audio file under 10 MB.";
    return;
  }
  const version = revision;
  activeRender = true;
  $("render").disabled = true;
  status.textContent = "Rendering MP4…";
  video.pause();
  audioPlayer.pause();
  try {
    const artwork = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!artwork) throw Error("Could not create reel artwork.");
    const prefix = new DataView(new ArrayBuffer(4));
    prefix.setUint32(0, artwork.size);
    const params = new URLSearchParams({
      format: file.name.split(".").at(-1).toLowerCase(),
      seconds: $("duration").value,
      fit: $("fit").value,
      mute: String($("mute").checked),
    });
    if (audio) {
      params.set("audio", audio.name.split(".").at(-1).toLowerCase());
      params.set("audioBytes", String(audio.size));
      params.set("audioVolume", $("audio-volume").value);
    }
    const response = await fetch(`/render?${params}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-openvaartha-reel" },
      body: new Blob(audio ? [prefix.buffer, artwork, file, audio] : [prefix.buffer, artwork, file]),
    });
    if (!response.ok) throw Error(await response.text());
    const mp4 = await response.blob();
    if (revision !== version) {
      status.textContent = "The draft changed during rendering. Render it again to export the latest version.";
      return;
    }
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(mp4);
    result.src = download.href = resultUrl;
    result.hidden = download.hidden = false;
    $("preview-state").textContent = "Rendered · 720 × 1280";
    $("draft").hidden = play.hidden = true;
    status.textContent = "MP4 ready to review and download.";
  } catch (error) {
    status.textContent = error.message || "Rendering failed.";
  } finally {
    activeRender = false;
    $("render").disabled = false;
  }
});
draw();
