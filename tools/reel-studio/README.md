# Open Vaartha Reel Studio

Run from the repository root with Node.js 22+ and FFmpeg on PATH.

```powershell
node tools/reel-studio/server.mjs
```

Open [Reel Studio](http://127.0.0.1:4317). Enter the headline and summary, select
a photo or video, and choose the framing and maximum duration. Render, review
the playable result, and download the MP4. Video audio is kept unless muted.
Optional MP3, WAV, M4A or AAC audio starts with the reel and mixes with the
original. Set its volume independently or mute the original to replace it.
The finished preview plays the mix. Added tracks can be up to 10 MB.
Short videos end at the end of their footage. Photos default to 28.1 seconds.

The editable layout recreates the supplied 720 × 1280 reference. The original
MP4 has flattened layers, so its baked-in text and footage are not used in
exports. Telugu uses Nirmala UI on Windows or an installed Noto Sans Telugu font.

## Automate an export

Save a UTF-8 story JSON file:

```json
{
  "headline": "Your headline",
  "summary": "Your summary",
  "duration": 12,
  "fit": "cover",
  "mute": false
}
```

Import the JSON in the browser or run the command below with the studio server
running, the web app's dev dependencies installed, and Chrome available.
Set `REEL_BROWSER=msedge` to use Edge.

```powershell
node tools/reel-studio/export.mjs story.json source.mp4 rendered.mp4 custom-audio.mp3
```

The audio argument is optional. Set `"audioVolume": 35` in the JSON to control
its volume as a percentage. Both paths use the same renderer. Media and text stay on the local computer.
The 75 MB source limit and 90-second duration limit apply to both paths.

## Host on Dokploy

In the Open Vaartha Compose environment, set `REEL_PUBLIC_ORIGIN` to the full
HTTPS origin, `REEL_USERNAME` to the studio login, and `REEL_PASSWORD` to a
unique password of at least 16 characters. Add the domain in Dokploy using
service `reel-studio`, container port `4317`, and HTTPS. Redeploy the Compose
project to build the Node.js and FFmpeg container.

The hosted studio asks for credentials and rejects requests for other domains.
It renders uploaded media on the server and deletes the temporary input and
output files after the response. Telugu text is drawn in the user's browser.
