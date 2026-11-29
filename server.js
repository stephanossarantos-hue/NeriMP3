const express = require('express');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const app = express();
const port = Number(process.env.PORT) || 3000;
const ytDlp = process.env.YT_DLP_PATH || 'yt-dlp';
const jobs = new Map();
const jobRoot = path.join(os.tmpdir(), 'nerimp3-jobs');
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_RUNNING_JOBS = 2;

fs.mkdirSync(jobRoot, { recursive: true });
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
app.use(express.json({ limit: '2kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function parseYouTubeVideoId(input) {
  if (typeof input !== 'string' || input.length > 2048) return null;
  let url;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'youtube.com' && host !== 'm.youtube.com' && host !== 'youtu.be') return null;

  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
  else if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
  else {
    const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})(?:\/|$)/);
    if (match) id = match[1];
  }
  return /^[\w-]{11}$/.test(id) ? id : null;
}

function cleanOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff && job.status !== 'processing') {
      jobs.delete(id);
      fs.rm(job.dir, { recursive: true, force: true }, () => {});
    }
  }
}
setInterval(cleanOldJobs, 60_000).unref();

function runDownload(job) {
  const output = path.join(job.dir, `${job.videoId}.%(ext)s`);
  const args = [
    '--no-playlist', '--no-warnings', '--newline', '--progress',
    '--progress-template', 'download:DL:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '0',
    '--output', output, `https://www.youtube.com/watch?v=${job.videoId}`
  ];
  const child = spawn(ytDlp, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  let stdoutBuffer = '';
  job.status = 'processing';
  job.message = 'Connecting to the video…';

  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk.toString();
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() || '';
    for (const line of lines) {
      const match = line.match(/^DL:\s*([\d.]+)%\s*\|\s*([^|]*)\|\s*(.*)$/);
      if (match) {
        job.progress = Math.max(0, Math.min(100, Number(match[1])));
        job.speed = match[2].trim();
        job.eta = match[3].trim();
        job.message = 'Downloading audio…';
      } else if (/\[ExtractAudio\]/.test(line)) {
        job.message = 'Converting to MP3…';
        job.progress = 100;
      }
    }
  });
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
  child.on('error', (error) => {
    job.status = 'error';
    job.message = error.code === 'ENOENT'
      ? 'The server is missing yt-dlp. Install it and try again.'
      : 'Could not start the download. Please try again.';
  });
  child.on('close', (code) => {
    if (job.status === 'error') return;
    const mp3Path = path.join(job.dir, `${job.videoId}.mp3`);
    if (code === 0 && fs.existsSync(mp3Path)) {
      job.status = 'complete';
      job.progress = 100;
      job.message = 'Your MP3 is ready.';
      job.filePath = mp3Path;
    } else {
      job.status = 'error';
      job.message = /ffmpeg|ffprobe/i.test(stderr)
        ? 'MP3 conversion needs FFmpeg installed on the server.'
        : 'We couldn’t convert that video. It may be unavailable or restricted.';
    }
  });
}

app.post('/api/download', (req, res) => {
  cleanOldJobs();
  const videoId = parseYouTubeVideoId(req.body && req.body.url);
  if (!videoId) return res.status(400).json({ error: 'Enter a valid YouTube video URL.' });
  const running = [...jobs.values()].filter((job) => job.status === 'processing').length;
  if (running >= MAX_RUNNING_JOBS) {
    return res.status(429).json({ error: 'The converter is busy. Please try again in a minute.' });
  }

  const id = crypto.randomUUID();
  const dir = path.join(jobRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  const job = { id, videoId, dir, status: 'queued', progress: 0, speed: '', eta: '', message: 'Preparing your conversion…', createdAt: Date.now() };
  jobs.set(id, job);
  runDownload(job);
  res.status(202).json({ jobId: id });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'This conversion has expired. Start a new one.' });
  res.json({ status: job.status, progress: job.progress, speed: job.speed, eta: job.eta, message: job.message });
});

app.get('/api/jobs/:id/file', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== 'complete' || !job.filePath || !fs.existsSync(job.filePath)) {
    return res.status(404).json({ error: 'Your MP3 is not ready yet.' });
  }
  res.download(job.filePath, `nerimp3-${job.videoId}.mp3`, (error) => {
    if (!error) {
      jobs.delete(job.id);
      fs.rm(job.dir, { recursive: true, force: true }, () => {});
    }
  });
});

app.listen(port, () => console.log(`NeriMP3 is running at http://localhost:${port}`));
