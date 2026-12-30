import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const sourcePath = process.argv[2] || path.join(root, 'build', 'icon-source.jpg');
const outPng512 = path.join(root, 'assets', 'icon.png');
const buildPng512 = path.join(root, 'build', 'icon.png');
const buildIco = path.join(root, 'build', 'icon.ico');

if (!fs.existsSync(sourcePath)) {
  console.error(`Icon source not found: ${sourcePath}`);
  process.exit(1);
}

fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
fs.mkdirSync(path.join(root, 'build'), { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256, 512];
const tmpDir = path.join(root, 'build', '.icon-tmp');
fs.mkdirSync(tmpDir, { recursive: true });

// Use built-in Windows .NET System.Drawing to crop tightly to the squircle badge,
// add crisp rounded alpha mask, and render clean high-quality bicubic PNGs.
const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${sourcePath.replace(/'/g, "''")}')
$cropMargin = [int]($src.Width * 0.13)
$cropSize = $src.Width - ($cropMargin * 2)
$sizes = @(${sizes.join(',')})

foreach ($sz in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

  $radius = [float]($sz * 0.22)
  $d = $radius * 2
  $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
  $gp.AddArc(0, 0, $d, $d, 180, 90)
  $gp.AddArc($sz - $d, 0, $d, $d, 270, 90)
  $gp.AddArc($sz - $d, $sz - $d, $d, $d, 0, 90)
  $gp.AddArc(0, $sz - $d, $d, $d, 90, 90)
  $gp.CloseFigure()
  $g.SetClip($gp)

  $destRect = New-Object System.Drawing.Rectangle(0, 0, $sz, $sz)
  $srcRect = New-Object System.Drawing.Rectangle($cropMargin, $cropMargin, $cropSize, $cropSize)
  $g.DrawImage($src, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)

  $outFile = Join-Path '${tmpDir.replace(/'/g, "''")}' ("icon-" + $sz + ".png")
  $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
  $gp.Dispose()
  $g.Dispose()
  $bmp.Dispose()
}
$src.Dispose()
`;

execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
  stdio: 'inherit'
});

// Copy crisp optimized PNGs: 256px for runtime window icon, 64px for 24px titlebar UI, 512px for build resources
fs.mkdirSync(path.join(root, 'public'), { recursive: true });
fs.copyFileSync(path.join(tmpDir, 'icon-256.png'), outPng512);
fs.copyFileSync(path.join(tmpDir, 'icon-64.png'), path.join(root, 'public', 'icon.png'));
fs.copyFileSync(path.join(tmpDir, 'icon-512.png'), buildPng512);

// Pack multi-resolution PNG-in-ICO (16, 32, 48, 64, 128, 256)
const icoSizes = [16, 32, 48, 64, 128, 256];
const pngBuffers = icoSizes.map((sz) => ({
  size: sz,
  buf: fs.readFileSync(path.join(tmpDir, `icon-${sz}.png`))
}));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // Reserved
header.writeUInt16LE(1, 2); // Icon type
header.writeUInt16LE(pngBuffers.length, 4);

const dirEntries = [];
let offset = 6 + pngBuffers.length * 16;

for (const item of pngBuffers) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(item.size >= 256 ? 0 : item.size, 0);
  entry.writeUInt8(item.size >= 256 ? 0 : item.size, 1);
  entry.writeUInt8(0, 2); // Color palette
  entry.writeUInt8(0, 3); // Reserved
  entry.writeUInt16LE(1, 4); // Color planes
  entry.writeUInt16LE(32, 6); // Bits per pixel
  entry.writeUInt32LE(item.buf.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += item.buf.length;
  dirEntries.push(entry);
}

const icoBuffer = Buffer.concat([header, ...dirEntries, ...pngBuffers.map((p) => p.buf)]);
fs.writeFileSync(buildIco, icoBuffer);
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log(`Built icons successfully:`);
console.log(`  - ${outPng512}`);
console.log(`  - ${buildPng512}`);
console.log(`  - ${buildIco} (${(icoBuffer.length / 1024).toFixed(1)} KB, ${icoSizes.join('/')}px)`);
