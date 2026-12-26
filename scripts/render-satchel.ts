// Regenerate the Android launch drawables with Blender 5.2, FFmpeg and libwebp.
// Only the two WebPs ship. The system plays the animation once on API 31+.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const res = resolve(root, 'apps/app/android/app/src/main/res');
const target = resolve(res, 'drawable-nodpi-v31');
const still = resolve(res, 'drawable-nodpi');
const duration = 850; // SplashExitPolicy.ICON_ANIMATION_DURATION_MS
const frames = 52;
// Keep the turning book's corners inside Android's 480 px circular mask.
const size = 396;
const temp = mkdtempSync(resolve(tmpdir(), 'satchel-'));
try {
  execFileSync(
    'blender',
    [
      '--background',
      '--factory-startup',
      '--disable-autoexec',
      resolve(root, 'branding/satchel.blend'),
      '--python-exit-code',
      '1',
      '--python-expr',
      `import bpy
s = bpy.context.scene
assert (s.frame_start, s.frame_end, s.render.fps) == (1, ${frames}, 60)
s.render.resolution_x = s.render.resolution_y = ${size * 2}
s.cycles.samples = 36
s.cycles.device = 'CPU'
prefs = bpy.context.preferences.addons['cycles'].preferences
if bpy.app.build_options.cycles and 'METAL' in [k for k, *_ in prefs.get_device_types(bpy.context)]:
    prefs.compute_device_type = 'METAL'
    prefs.refresh_devices()
    for device in prefs.devices:
        device.use = device.type == 'METAL'
        if device.use:
            s.cycles.device = 'GPU'`,
      '-o',
      resolve(temp, 'render-##'),
      '-a',
    ],
    { stdio: 'inherit' },
  );
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-start_number',
    '1',
    '-i',
    resolve(temp, 'render-%02d.png'),
    '-vf',
    `scale=${size}:${size}:flags=lanczos,pad=720:720:(ow-iw)/2:(oh-ih)/2:color=black@0`,
    '-start_number',
    '1',
    resolve(temp, 'frame-%02d.png'),
  ]);
  const args = ['-loop', '1', '-lossy', '-q', '94', '-m', '5'];
  const at = (index: number) => Math.round((index * duration) / frames);
  for (let i = 0; i < frames; i++) {
    const png = resolve(temp, `frame-${String(i + 1).padStart(2, '0')}.png`);
    args.push('-d', String(at(i + 1) - at(i)), png);
  }
  mkdirSync(target, { recursive: true });
  mkdirSync(still, { recursive: true });
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '94',
    resolve(temp, 'frame-01.png'),
    '-o',
    resolve(still, 'splash_animated_bag.webp'),
  ]);
  execFileSync('img2webp', [...args, '-o', resolve(target, 'splash_animated_bag.webp')]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
