// Génère le logo optimisé et les icônes PWA à partir du logo officiel.
// Source : public/brand/logo-source.webp (fond transparent)
// Usage : npm run icons
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const src = path.join(pub, 'brand/logo-source.webp');
fs.mkdirSync(path.join(pub, 'icons'), { recursive: true });

const BG = { r: 9, g: 10, b: 14, alpha: 1 }; // #090A0E

// 1) Logo complet recadré (marges transparentes supprimées)
const trimmed = await sharp(src).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
await sharp(trimmed.data).resize({ width: 720 }).webp({ quality: 90 }).toFile(path.join(pub, 'brand/logo.webp'));
await sharp(trimmed.data).resize({ width: 720 }).png().toFile(path.join(pub, 'brand/logo.png'));
const { width: W, height: H } = trimmed.info;

// 2) Icônes carrées : logo COMPLET centré (la tête passe derrière le bandeau
//    « TEKKEN », un recadrage sur la tête seule la coupait).
//    `width` = part de la largeur de l'icône occupée par le logo. Pour l'icône
//    « maskable », le logo doit tenir dans le cercle de sécurité (80 % du diamètre).
async function icon(size, width, file, background = BG) {
  const resized = await sharp(trimmed.data).resize({ width: Math.round(size * width) }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: resized, gravity: 'center' }])
    .png()
    .toFile(path.join(pub, 'icons', file));
}

await icon(192, 0.9, 'icon-192.png');
await icon(512, 0.9, 'icon-512.png');
await icon(512, 0.7, 'icon-maskable-512.png');
await icon(180, 0.88, 'apple-touch-icon.png');
await icon(64, 1, 'favicon-64.png', { r: 0, g: 0, b: 0, alpha: 0 });

// 3) Image d'aperçu pour les partages (WhatsApp, Facebook, Telegram, X…) : 1200x630,
//    logo centré sur fond sombre avec une légère lueur verte/orange. JPEG < 300 Ko.
const OG_W = 1200;
const OG_H = 630;
const glow = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}">
     <defs>
       <radialGradient id="g1" cx="22%" cy="100%" r="70%"><stop offset="0" stop-color="#3db51e" stop-opacity=".35"/><stop offset="1" stop-color="#3db51e" stop-opacity="0"/></radialGradient>
       <radialGradient id="g2" cx="85%" cy="0%" r="65%"><stop offset="0" stop-color="#f0902a" stop-opacity=".30"/><stop offset="1" stop-color="#f0902a" stop-opacity="0"/></radialGradient>
     </defs>
     <rect width="100%" height="100%" fill="#090A0E"/>
     <rect width="100%" height="100%" fill="url(#g1)"/>
     <rect width="100%" height="100%" fill="url(#g2)"/>
   </svg>`,
);
const ogLogo = await sharp(trimmed.data).resize({ height: 400, fit: 'inside' }).toBuffer();
await sharp(glow)
  .composite([{ input: ogLogo, gravity: 'center' }])
  .jpeg({ quality: 88 })
  .toFile(path.join(pub, 'brand/og-image.jpg'));
console.log(`Logo ${W}x${H} recadré, icônes générées dans public/icons`);
