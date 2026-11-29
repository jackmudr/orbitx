/**
 * OrbitX 双端打包脚本（零依赖 Node.js）：
 * 同步生成纯净的 Chrome/Edge/Opera 发布包与 Firefox（桌面 + 安卓）发布包，
 * 互不干扰，避免 manifest 字段冲突。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.resolve(rootDir, '..');

const chromeManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
const firefoxManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.firefox.json'), 'utf8'));

if (chromeManifest.version !== firefoxManifest.version) {
  throw new Error(`Version mismatch: chrome=${chromeManifest.version}, firefox=${firefoxManifest.version}`);
}
const version = chromeManifest.version;

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function zipStage(stageDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${stageDir}\\*' -DestinationPath '${zipPath}' -CompressionLevel Optimal`,
      ],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('zip', ['-rq', zipPath, '.'], { cwd: stageDir, stdio: 'inherit' });
  }
}

function buildTarget(targetName, manifestFileName, zipFileName) {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `orbitx-${targetName}-`));
  try {
    fs.copyFileSync(path.join(rootDir, manifestFileName), path.join(stageDir, 'manifest.json'));
    for (const dirName of ['src', 'icons', '_locales']) {
      copyDirRecursive(path.join(rootDir, dirName), path.join(stageDir, dirName));
    }
    const zipPath = path.join(outDir, zipFileName);
    zipStage(stageDir, zipPath);
    const size = fs.statSync(zipPath).size;
    console.log(`[${targetName}] Built ${zipPath} (${size} bytes)`);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

buildTarget('chrome', 'manifest.json', `orbitx-chrome-v${version}.zip`);
buildTarget('firefox', 'manifest.firefox.json', `orbitx-firefox-v${version}.zip`);
