# NeriMP3

A small, responsive YouTube-to-MP3 web app for videos you own or are authorized to download. It accepts standard YouTube video links, converts audio to high-quality MP3, shows conversion progress, and removes temporary files after download or expiration.

## Requirements

- Node.js 18 or newer
- [yt-dlp](https://github.com/yt-dlp/yt-dlp)
- FFmpeg (including `ffprobe`) available on the server's `PATH`

## Run locally

```bash
npm install
npm start
```

Open <http://localhost:3000>. If `yt-dlp` is not on `PATH`, set `YT_DLP_PATH` to its executable path. Set `PORT` to change the listening port.

## Notes

The server accepts only YouTube video URLs (not arbitrary URLs or playlists), runs at most two conversions concurrently, and keeps generated audio in a temporary directory. Finished and failed jobs are cleaned up after 30 minutes; successful downloads are removed after they are sent. Deploy behind HTTPS and add appropriate access controls and rate limiting before exposing the service publicly.

Only download or convert content you own or have permission to use. Respect creators' rights and the applicable platform terms.
