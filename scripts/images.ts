/** Redraws the icons and link preview from the app's own drawings: `node scripts/images.ts` */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { checker, die, gradients, warning } from '../src/ui/drawings.ts';

const defs = gradients.match(/<defs>[\s\S]*<\/defs>/)![0];
const svg = (size: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${size}">${defs}${body}</svg>`;
const icon = (r: number, spread: number) =>
  svg('0 0 512 512', `<rect width="512" height="512" fill="#125461"/><polygon points="20,512 492,512 256,-40" fill="#a9d3cf"/>${checker(-1, r, 256 - spread, 256 + spread)}${checker(1, r, 256 + spread, 256 - spread)}`);

const small = icon(140, 74);
const roomy = icon(100, 58); // Inside the circle that maskable icons may be cropped to.
await writeFile('public/icons/icon.svg', small.replace('<defs>', '<defs><clipPath id="round"><rect width="512" height="512" rx="110"/></clipPath>').replace('</defs>', '</defs><g clip-path="url(#round)">').replace('</svg>', '</g></svg>'));

const font = (await readFile('node_modules/@fontsource-variable/gabarito/files/gabarito-latin-wght-normal.woff2')).toString('base64');
const points = [0, 1, 2, 3].map((i) => `<polygon points="${i * 200 + 2},630 ${i * 200 + 198},630 ${i * 200 + 100},70" fill="${i % 2 ? '#a9d3cf' : '#0a3640'}"/>`);
const preview = (name: string, words: string, checkers: string) => `<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${font});font-weight:400 900}
body{margin:0;width:1200px;height:630px;display:flex;background:#0b3c47;color:#fdfaf3;font-family:G}
section{width:560px;box-sizing:border-box;padding:64px;display:flex;flex-direction:column;justify-content:space-between}
p{margin:0;font-size:32px;line-height:1.3}h1{margin:14px 0 0;font-size:112px;line-height:.95;letter-spacing:-4px;white-space:nowrap}svg{width:640px;height:630px}</style>
<section><div><p style="font-size:36px;color:#a9d3cf"><b style="color:#fdfaf3">Pipped</b> daily backgammon</p><h1>${name}</h1></div><p>${words}</p></section>
${svg('0 0 640 630', `<rect width="640" height="630" fill="#125461"/>${points.join('')}${checkers}`)}`;

const browser = await chromium.launch();
const page = await browser.newPage();
async function shoot(html: string, width: number, height: number, path: string) {
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path });
}
const full = (image: string) => `<style>body{margin:0}svg{display:block;width:100vw}</style>${image}`;
await shoot(full(small), 192, 192, 'public/icons/icon-192.png');
await shoot(full(small), 512, 512, 'public/icons/icon-512.png');
await shoot(full(roomy), 512, 512, 'public/icons/maskable-512.png');
await shoot(full(small), 180, 180, 'public/icons/apple-touch-icon.png');
const rolling = preview('On a roll', 'Eight decisions. Same positions for everyone. Who finds the best moves?', checker(-1, 130, 212, 400) + checker(1, 130, 355, 210));
await shoot(rolling, 1200, 630, 'public/previews/on-a-roll.png');
await shoot(preview('Blot', 'One position. Three tries. Can you find the best move?', checker(1, 150, 300, 380)), 1200, 630, 'public/previews/blot.png');
await shoot(preview('Bear off', 'Clear your checkers. Don’t get hit. Can you find the best moves?', checker(1, 105, 440, 500) + checker(1, 105, 440, 305) + checker(-1, 105, 200, 500) + warning(105, 200, 500)), 1200, 630, 'public/previews/bear-off.png');
await shoot(preview('Preloaded<br>dice', 'A game of backgammon a day. Same rolls for everyone. Who plays them best?', [0, 1, 2].map((i) => checker(-1, 84, 200, 130 + i * 154) + checker(1, 84, 440, 480 - i * 154)).join('')), 1200, 630, 'public/previews/preloaded-dice.png');
await shoot(preview('Free play', 'Backgammon against the computer, whenever you like.', checker(-1, 104, 190, 420) + checker(1, 104, 430, 420) + die(5, 140, 140, 90) + die(3, 140, 350, 90)), 1200, 630, 'public/previews/free-play.png');
await shoot(preview('Daily<br>games', 'Something new every day. Same positions for everyone.', checker(-1, 130, 212, 400) + checker(1, 130, 355, 210)), 1200, 630, 'public/previews/home.png');
await browser.close();
