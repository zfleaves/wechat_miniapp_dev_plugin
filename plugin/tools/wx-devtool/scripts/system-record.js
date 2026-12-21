'use strict';
// The helper writes complete BGRA frames; FFmpeg finalizes the MP4 on EOF.
const fs = require('fs');
const { spawn } = require('child_process');
const { helper, ffmpeg, win, rect, fps, file, stopFile } = JSON.parse(process.argv[2]);
const bytes = rect.w * rect.h * 4;
const capture = spawn(helper, [win.hwnd, rect.x, rect.y, rect.w, rect.h, fps,
  win.width, win.height, stopFile, win.pid].map(String),
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const encode = spawn(ffmpeg, ['-loglevel', 'error', '-f', 'rawvideo', '-pixel_format', 'bgra',
  '-video_size', rect.w + 'x' + rect.h, '-framerate', String(fps), '-i', 'pipe:0',
  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-n', file],
  { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });

let count = 0, error = '';
const remember = e => { error = (error + String(e.message || e)).slice(-1200); };
function closed(child) {
  child.stderr.on('data', remember);
  child.on('error', remember);
  return new Promise(resolve => child.once('close', resolve));
}
const captured = closed(capture);
const encoded = closed(encode);
encode.stdin.on('error', remember);
capture.stdout.on('data', chunk => {
  if (count < bytes && count + chunk.length >= bytes) fs.writeFileSync(stopFile + '.ready', '1');
  count += chunk.length;
});
capture.stdout.pipe(encode.stdin);
encoded.then(code => {
  if (code !== 0 && capture.exitCode === null) capture.kill();
});
Promise.all([captured, encoded]).then(([source, codec]) => {
  if (source === 2) remember('微信开发者工具已最小化或目标窗口已失效');
  else if (source === 3) remember('录屏区域或帧率无效');
  else if (source === 4) remember('微信开发者工具已最小化、关闭或改变尺寸，录制提前结束');
  else if (source !== 0) remember(' WGC 退出码 ' + source);
  const ok = source === 0 && codec === 0 && count > 0 && count % bytes === 0;
  const done = { ok, frames: Math.floor(count / bytes), error };
  fs.writeFileSync(stopFile + '.tmp', JSON.stringify(done));
  fs.renameSync(stopFile + '.tmp', stopFile + '.done');
});
