// bun scripts/render-satchel.ts — offline, using librsvg and libwebp. No runtime drawing.
// Coordinates follow the original 1080 px adaptive icon. Only the lining hidden by the
// closed frame and the changing reflections have to be painted.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = readFileSync(resolve(root, 'branding/app-icon-adaptive-foreground.png'), 'base64');
const res = resolve(root, 'apps/app/android/app/src/main/res');
const duration = 850;
const frames = 30;

function ease(time: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

// Trace the underside of the brass itself. The source's opaque beige matte in the
// handle opening must never rotate with the handle or show on a dark background.
const arch = 'M450.7 421.7 C461 393 495 384.3 540 384.3 S619 393 629.5 421.7';
const grip = `${arch} L645 435 L662 424 V319 H419 V424 L435 435Z`;
const pins =
  'M410 452V421L418 421L422 411L451 416L451 422C463 426 466 443 457 452ZM622 452C615 443 619 426 630 422L630 416L658 411L663 421C672 424 677 443 668 452Z';
const clasp =
  'M506 452 Q506 429 517 428 H563 Q575 428 575 452 L574 463 Q574 471 564 471 H515 Q506 471 506 464Z';
const leather =
  'M308 674C308 602 353 537 365 493Q371 472 400 472H680Q709 472 716 497C735 551 774 611 773 674Q754 666 724 666H354Q324 666 308 674Z';
const ruby =
  'M527 530H557V553Q557 559 563 559H586V589H563Q557 589 557 595V619H527V595Q527 589 521 589H498V559H521Q527 559 527 553Z';

function crop(id: string, path: string, content = '<use xlink:href="#icon"/>') {
  return `<clipPath id="${id}"><path d="${path}"/></clipPath><g clip-path="url(#${id})">${content}</g>`;
}

function gradient(id: string, colors: string[], horizontal = false) {
  return `<linearGradient id="${id}" x2="${horizontal ? 1 : 0}" y2="${horizontal ? 0 : 1}">${colors
    .map((stop, i) => {
      const [color, alpha = '1'] = stop.split(' ');
      return `<stop offset="${i / (colors.length - 1)}" stop-color="#${color}" stop-opacity="${alpha}"/>`;
    })
    .join('')}</linearGradient>`;
}

// The brass frame separates into two rails. The folded sides expand around the
// ends of the rails, while the shadow deepens towards the front wall.
function lining(open: number) {
  if (open < 0.018) return '';
  const spread = 0.96 + 0.04 * open;
  const skirt = 42 + 48 / open;
  return `<g transform="translate(540 451) scale(${spread} ${open}) translate(-540 0)">
    <path fill="url(#fold)" stroke="#624019" stroke-width="3" d="M364 -52Q380 -62 400 -62H680Q700 -62 716 -52Q727 4 730 ${skirt}H350Q353 4 364 -52Z"/>
    <path fill="url(#inside)" d="M374 -51Q382 -59 406 -59H674Q698 -59 706 -51L689 -2L704 48H376L391 -2Z"/>
    <path fill="none" stroke="url(#welt)" stroke-width="4" d="M372 -49Q384 -59 405 -59H675Q696 -59 708 -49"/>
    <path fill="#271811" stroke="#805233" stroke-width="2" d="M415 20V-27Q540 -15 665 -27V20Z"/>
    <path stroke="#b98e61" stroke-opacity=".6" stroke-width="1.6" stroke-dasharray="4 4" fill="none" d="M418 -22Q540 -10 662 -22"/>
    <path id="gusset" fill="url(#pleat)" stroke="#10271a" stroke-width="2" d="M365 -52Q389 -25 394 -2Q370 14 364 64L353 ${skirt - 3}Q362 12 375 0Z"/>
    <use xlink:href="#gusset" transform="translate(1080 0) scale(-1 1)"/>
    <path fill="none" stroke="#a5dda5" stroke-opacity=".42" stroke-width="2" d="M366 -47Q378 -13 380 -3Q364 16 355 65M714 -47Q702 -13 700 -3Q716 16 725 65"/>
    <path fill="url(#depth)" d="M387 -7H693L706 49H374Z"/>
  </g>`;
}

function frame(time: number) {
  const open = ease(time, 90, 560) + 0.042 * (ease(time, 345, 520) - ease(time, 520, 720));
  const tilt =
    1 - 0.26 * ease(time, 100, 470) + 0.16 * ease(time, 470, 685) - 0.036 * ease(time, 685, 845);
  const lift = 15 * ease(time, 0, 115) - 7 * ease(time, 115, 320);
  const book = -2.65 * (ease(time, 85, 370) - ease(time, 370, 750));
  const sheen = ease(time, 65, 760);
  const shine = Math.sin(Math.PI * sheen);
  const rail = -73 * open;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
      width="720" height="720" viewBox="0 0 1080 1080">
    <defs>
      <image id="icon" width="1080" height="1080" xlink:href="data:image/png;base64,${source}"/>
      ${gradient('fold', ['063d1c', '07572c', '032413', '0a4c26'])}
      ${gradient('pleat', ['031d0e', '3e8750', '0d4826', '041609', '083517'], true)}
      ${gradient('welt', ['814416', 'f8c86c', 'ffefad', 'c69245', '995819'], true)}
      ${gradient('inside', ['21130f', '67432c', '402917', '110908', '0a0604'])}
      ${gradient('depth', ['170b07 0', '110805 .68', '090505'])}
      ${gradient('shade', ['031a0c .42', '031a0c .27', '031a0c 0'], true)}
      ${gradient('gloss', ['eafff6 0', 'eafff6 .06', 'eafff6 .36', 'eafff6 .12', 'eafff6 0'], true)}
      ${gradient('flash', ['ffb892 0', 'ffdcb1 .2', 'ffffff .96', 'ffe5b9 .25', 'fff1be 0'], true)}
      ${gradient('pages', ['3d1804', '8a470f', 'cd812c', 'daa756', 'fae5b3'])}
    </defs>

    ${crop('base', 'M285 707H754V749H792V778H285Z')}
    <g transform="rotate(${book * 0.45} 308 721)">
      ${crop('leaves', 'M296 698H754V725H296Z')}
    </g>
    <path opacity="${-book / 2.65}" fill="url(#pages)" d="M312 716 L758 ${714 + book * 7.8} L755 ${720 + book * 2.3}Z"/>
    <g transform="translate(0 752) scale(1 ${1 - book * 0.15}) translate(0 -752)">
      ${crop('edge', 'M751 694H792V753H751Z')}
    </g>
    <g transform="rotate(${book} 308 721)">
      ${crop('cover', 'M285 679 H792V698H755V716H285Z')}
      <g transform="translate(0 ${rail})">
        <g transform="translate(0 435) scale(1 ${tilt}) translate(0 -435)">
          <path d="${arch}" fill="none" stroke="#371b0b" stroke-width="8" opacity=".12"/>
          <path d="${arch}" fill="none" stroke="#371b0b" stroke-width="4" opacity=".16"/>
          ${crop('grip', grip)}
        </g>
        ${crop('pins', pins)}
        ${crop('back', 'M368 451H712V469Q707 473 694 473H386Q373 473 368 469Z')}
        <g transform="translate(0 ${-lift})">${crop('lock', clasp)}</g>
      </g>
      ${lining(open)}
      <g transform="translate(0 680) scale(1 ${1 - 0.185 * open}) translate(0 -680)">
        ${crop('body', 'M285 451H792V681H285Z')}
        ${crop('rail', 'M498 451H583V477H498Z', '<use xlink:href="#icon" transform="translate(-900 0) scale(3 1)"/>')}
        <g opacity="${ease(time, 10, 95)}">
          <rect x="522" y="447" width="36" height="12" rx="4" fill="url(#welt)" stroke="#60300c" stroke-width="1.5"/>
          <rect x="527" y="449" width="26" height="5" rx="2" fill="#553010"/>
        </g>
        ${crop(
          'enamel',
          leather,
          `
          <path fill="url(#shade)" opacity="${open}" d="M300 460H475V680H300Z"/>
          <g transform="translate(${256 + sheen * 575} 570) skewX(-22)" opacity="${shine}">
            <rect x="-92" y="-120" width="184" height="240" fill="url(#gloss)"/>
            <rect x="10" y="-120" width="8" height="240" fill="url(#gloss)"/>
          </g>`,
        )}
        <clipPath id="medal"><circle cx="542" cy="576" r="79"/></clipPath>
        <use clip-path="url(#medal)" xlink:href="#icon"/>
        ${crop(
          'ruby',
          ruby,
          `<g transform="translate(${455 + sheen * 180} 574) skewX(-30)">
          <rect x="-17" y="-60" width="34" height="120" opacity=".88" fill="url(#flash)"/>
          <rect x="-28" y="-60" width="7" height="120" opacity=".65" fill="url(#flash)"/>
        </g>`,
        )}
      </g>
      ${open < 0.15 ? `<g opacity="${1 - open / 0.15}" transform="translate(0 ${rail - lift})"><use xlink:href="#icon" clip-path="url(#lock)"/></g>` : ''}
    </g>
  </svg>`;
}

const target = resolve(res, 'drawable-nodpi-v31');
const still = resolve(res, 'drawable-nodpi');
mkdirSync(target, { recursive: true });
mkdirSync(still, { recursive: true });
const temp = mkdtempSync(resolve(tmpdir(), 'satchel-'));
try {
  const args = ['-loop', '1', '-lossy', '-q', '94', '-m', '5'];
  const at = (index: number) => Math.round((index * duration) / frames);
  for (let i = 0; i < frames; i++) {
    const png = resolve(temp, `frame-${i}.png`);
    execFileSync('rsvg-convert', ['-o', png], { input: frame(at(i)) });
    args.push('-d', String(at(i + 1) - at(i)), png);
  }
  // AndroidX uses a still drawable below API 31. Keep the same clean handle cutout there.
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '94',
    resolve(temp, 'frame-0.png'),
    '-o',
    resolve(still, 'splash_animated_bag.webp'),
  ]);
  execFileSync('img2webp', [...args, '-o', resolve(target, 'splash_animated_bag.webp')]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
