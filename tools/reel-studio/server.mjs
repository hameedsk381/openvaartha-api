import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);
const port = Number(process.env.REEL_PORT || 4317);
const bind = process.env.REEL_BIND || "127.0.0.1";
const localAddress = new URL(`http://127.0.0.1:${port}`);
const hosted = bind !== "127.0.0.1";
const publicAddress = URL.canParse(process.env.REEL_PUBLIC_ORIGIN ?? "")
  ? new URL(process.env.REEL_PUBLIC_ORIGIN)
  : null;
const address = hosted ? publicAddress : localAddress;
const hash = (value) => createHash("sha256").update(value).digest();
const username = process.env.REEL_USERNAME;
const password = process.env.REEL_PASSWORD;
const credentials = hosted && address?.protocol === "https:" && address.href === `${address.origin}/`
  && username && !username.includes(":") && password?.length >= 16
  ? hash(`${username}:${password}`)
  : null;
const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/studio.js": ["studio.js", "application/javascript; charset=utf-8"],
  "/studio.css": ["studio.css", "text/css; charset=utf-8"],
};
const photoFormats = new Set(["jpg", "jpeg", "png", "webp"]);
const videoFormats = new Set(["mp4", "mov", "webm", "m4v"]);
const audioFormats = new Map([["mp3", "mp3"], ["wav", "wav"], ["m4a", "mov"], ["aac", "aac"]]);
const maxUpload = 89 * 1024 * 1024 + 4;
let rendering = false;

function fail(response, status, message) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(message);
}

async function render(request, response) {
  const { origin, host, "content-type": contentType } = request.headers;
  if (host !== address.host || (origin && origin !== address.origin) || contentType !== "application/x-openvaartha-reel") {
    return fail(response, 403, "Open Reel Studio from its configured address.");
  }
  const { searchParams } = new URL(request.url, address);
  const format = searchParams.get("format");
  const seconds = Number(searchParams.get("seconds"));
  const fit = searchParams.get("fit");
  const image = photoFormats.has(format);
  const audioFormat = searchParams.get("audio");
  const audioSize = Number(searchParams.get("audioBytes"));
  const gain = Number(searchParams.get("audioVolume") ?? 35) / 100;
  const keepSource = !image && searchParams.get("mute") !== "true";
  if ((!image && !videoFormats.has(format)) || !Number.isFinite(seconds) || seconds < 1 || seconds > 90 || !["cover", "contain"].includes(fit)) {
    return fail(response, 400, "Choose a supported media file and a duration between 1 and 90 seconds.");
  }
  if ((audioFormat && (!audioFormats.has(audioFormat) || !Number.isSafeInteger(audioSize) || audioSize < 1 || audioSize > 10 * 1024 * 1024))
    || (!audioFormat && audioSize !== 0) || !Number.isFinite(gain) || gain < 0 || gain > 1) {
    return fail(response, 400, "Choose an MP3, WAV, M4A or AAC track under 10 MB.");
  }
  if (Number(request.headers["content-length"]) > maxUpload) return fail(response, 413, "The combined upload is too large.");
  if (rendering) return fail(response, 409, "A reel is already rendering. Try again in a moment.");
  rendering = true;
  let directory;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > maxUpload) {
        fail(response, 413, "The combined upload is too large.");
        return;
      }
      chunks.push(chunk);
    }
    const payload = Buffer.concat(chunks);
    const artworkSize = size >= 4 ? payload.readUInt32BE(0) : 0;
    const artwork = payload.subarray(4, 4 + artworkSize);
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (artwork.length < 24 || artwork.length > 4 * 1024 * 1024 || 4 + artworkSize >= size
      || 4 + artworkSize + audioSize >= size || !artwork.subarray(0, 8).equals(signature) || artwork.readUInt32BE(16) !== 720 || artwork.readUInt32BE(20) !== 1280) {
      return fail(response, 400, "The reel artwork is missing or invalid.");
    }
    if (size - artworkSize - audioSize - 4 > 75 * 1024 * 1024) {
      return fail(response, 413, "Media must be under 75 MB.");
    }
    directory = await mkdtemp(join(tmpdir(), "openvaartha-reel-"));
    const media = join(directory, `media.${format}`);
    const overlay = join(directory, "overlay.png");
    const output = join(directory, "reel.mp4");
    const audio = join(directory, "custom-audio");
    await Promise.all([
      writeFile(media, payload.subarray(4 + artworkSize, size - audioSize)),
      writeFile(overlay, artwork),
      ...(audioFormat ? [writeFile(audio, payload.subarray(size - audioSize))] : []),
    ]);
    let audioGraph = "";
    if (audioFormat) {
      const { stdout } = keepSource
        ? await exec("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-select_streams", "a:0",
          "-show_entries", "stream=index", "-of", "csv=p=0", media], { timeout: 10000, windowsHide: true })
        : { stdout: "" };
      audioGraph = stdout.trim()
        ? `;[0:a:0]aformat=channel_layouts=stereo[original];[2:a:0]aformat=channel_layouts=stereo,volume=${gain}[custom];[original][custom]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=false:latency=true,apad[a]`
        : `;[2:a:0]volume=${gain},apad[a]`;
    }
    const resize = fit === "cover"
      ? "scale=720:598:force_original_aspect_ratio=increase:force_divisible_by=2,crop=720:598"
      : "scale=720:598:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=720:598:(ow-iw)/2:(oh-ih)/2";
    await exec("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin",
      "-protocol_whitelist", "file",
      ...(image ? ["-f", "image2", "-loop", "1", "-framerate", "30"] : ["-f", format === "webm" ? "matroska" : "mov"]),
      "-i", media, "-f", "image2", "-i", overlay,
      ...(audioFormat ? ["-protocol_whitelist", "file", "-f", audioFormats.get(audioFormat), "-i", audio] : []),
      "-filter_complex_threads", "1",
      "-filter_complex", `[0:v]scale=iw*sar:ih,setsar=1,${resize},pad=720:1280:0:354,setsar=1[base];[base][1:v]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[v]${audioGraph}`,
      "-map", "[v]",
      ...(audioFormat ? ["-map", "[a]", "-shortest", "-c:a", "aac", "-b:a", "128k"]
        : keepSource ? ["-map", "0:a:0?", "-af", "apad", "-shortest", "-c:a", "aac", "-b:a", "128k"] : ["-an"]),
      "-t", String(seconds), "-r", "30", "-c:v", "libx264", "-preset", "veryfast",
      "-crf", "20", "-movflags", "+faststart", output,
    ], { timeout: 180000, windowsHide: true });
    response.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": (await stat(output)).size, "Cache-Control": "no-store" });
    await pipeline(createReadStream(output), response);
  } catch (error) {
    if (!response.headersSent) {
      fail(response, 422, error.code === "ENOENT"
        ? "FFmpeg is required on PATH to export an MP4."
        : "Could not render this media. Try a standard MP4, WebM, JPEG, PNG or WebP file.");
    }
  } finally {
    rendering = false;
    if (directory) {
      await Promise.allSettled([`media.${format}`, "overlay.png", "reel.mp4", "custom-audio"].map(file => unlink(join(directory, file))));
      await rmdir(directory).catch(() => {});
    }
  }
}

const server = createServer(async (request, response) => {
  const pathname = request.url.split("?")[0];
  if (hosted) {
    if (!credentials) return fail(response, 503, "Reel Studio is waiting for its HTTPS domain and credentials.");
    if (request.headers.host !== address.host) return fail(response, 403, "Use the configured domain.");
    const authorization = request.headers.authorization || "";
    if (!authorization.startsWith("Basic ")
      || !timingSafeEqual(hash(Buffer.from(authorization.slice(6), "base64")), credentials)) {
      response.setHeader("WWW-Authenticate", 'Basic realm="Open Vaartha Reel Studio", charset="UTF-8"');
      response.setHeader("Cache-Control", "no-store");
      return fail(response, 401, "Sign in to Reel Studio.");
    }
  }
  if (request.method === "POST" && pathname === "/render") return render(request, response);
  if (request.method !== "GET" || !Object.hasOwn(files, pathname)) return fail(response, 404, "Not found.");
  const [filename, contentType] = files[pathname];
  try {
    const body = await readFile(new URL(filename, import.meta.url));
    response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
    response.end(body);
  } catch {
    fail(response, 500, "Reel Studio could not load.");
  }
});
server.listen(port, bind, () => console.log(`Open Vaartha Reel Studio · ${address?.origin ?? "domain pending"}`));
