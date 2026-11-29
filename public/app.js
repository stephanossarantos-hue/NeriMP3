const form = document.querySelector('#convert-form');
const input = document.querySelector('#video-url');
const button = document.querySelector('#convert-button');
const clearButton = document.querySelector('#clear-button');
const message = document.querySelector('#message');
const progressArea = document.querySelector('#progress-area');
const progressFill = document.querySelector('#progress-fill');
const progressPercent = document.querySelector('#progress-percent');
const progressMessage = document.querySelector('#progress-message');
const progressSpeed = document.querySelector('#progress-speed');
const progressEta = document.querySelector('#progress-eta');
const downloadButton = document.querySelector('#download-button');
let pollTimer;

document.querySelector('#year').textContent = new Date().getFullYear();
input.addEventListener('input', () => { clearButton.hidden = !input.value; });
clearButton.addEventListener('click', () => {
  input.value = '';
  clearButton.hidden = true;
  input.focus();
  resetResult();
});

function resetResult() {
  clearTimeout(pollTimer);
  message.textContent = '';
  message.className = 'message';
  progressArea.hidden = true;
  downloadButton.hidden = true;
  progressFill.style.width = '0%';
}
function showError(text) {
  resetResult();
  message.textContent = text;
  message.className = 'message error-message';
}
function setBusy(isBusy) {
  button.disabled = isBusy;
  input.disabled = isBusy;
  button.querySelector('.button-label').textContent = isBusy ? 'Working on it…' : 'Convert to MP3';
  button.classList.toggle('is-busy', isBusy);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  resetResult();
  const url = input.value.trim();
  if (!url) return showError('Paste a YouTube video link to get started.');
  setBusy(true);
  progressArea.hidden = false;
  try {
    const response = await fetch('/api/download', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not start the conversion.');
    poll(data.jobId);
  } catch (error) {
    setBusy(false);
    showError(error.message || 'Something went wrong. Please try again.');
  }
});

async function poll(jobId) {
  try {
    const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
    const job = await response.json();
    if (!response.ok) throw new Error(job.error || 'This conversion is no longer available.');
    const percent = Math.round(job.progress || 0);
    progressFill.style.width = `${percent}%`;
    progressPercent.textContent = `${percent}%`;
    progressMessage.textContent = job.message;
    progressSpeed.textContent = job.speed ? `${job.speed}` : '';
    progressEta.textContent = job.eta && job.eta !== 'NA' ? `About ${job.eta} left` : '';
    if (job.status === 'complete') {
      setBusy(false);
      progressMessage.textContent = 'Conversion complete — ready when you are.';
      downloadButton.href = `/api/jobs/${encodeURIComponent(jobId)}/file`;
      downloadButton.hidden = false;
      downloadButton.focus();
      return;
    }
    if (job.status === 'error') {
      setBusy(false);
      return showError(job.message);
    }
    pollTimer = setTimeout(() => poll(jobId), 1000);
  } catch (error) {
    setBusy(false);
    showError(error.message || 'Could not check the conversion status.');
  }
}
