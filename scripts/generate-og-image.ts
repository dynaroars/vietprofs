// Generates the 1200x630 Open Graph / Twitter social preview cards (English and Vietnamese)
// directly from the live roster. Run `npm run og-image` to refresh public/vietprofs-og*.png.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import type { Roster } from '../src/data.ts';
import { escapeHtml } from '../src/utils.ts';

const root = resolve(import.meta.dirname, '..');

type CardSpec = {
  lang: 'en' | 'vi';
  outPath: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  stats: Array<{ value: string; label: string }>;
  footer: string;
};

function buildHtml(spec: CardSpec, logoSvg: string): string {
  const statsHtml = spec.stats
    .map(
      (stat) => `
      <div class="stat">
        <div class="stat-value">${escapeHtml(stat.value)}</div>
        <div class="stat-label">${escapeHtml(stat.label)}</div>
      </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="${spec.lang}">
<head>
  <meta charset="UTF-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1200px;
      height: 630px;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'DejaVu Sans', sans-serif;
      background: #ffffff;
      color: #212529;
    }
    .card {
      width: 1200px;
      height: 630px;
      padding: 56px 64px 48px;
      border-top: 8px solid #2e9e64;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .header {
      display: flex;
      align-items: center;
      gap: 20px;
      padding-bottom: 24px;
      border-bottom: 1px solid #dee2e6;
    }
    .logo-wrap {
      width: 76px;
      height: 76px;
      border: 1px solid #dee2e6;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 8px;
    }
    .logo-wrap svg { width: 100%; height: 100%; display: block; }
    .eyebrow {
      font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace;
      font-size: 18px;
      color: #0056b3;
    }
    .brand-title { font-size: 54px; font-weight: 700; line-height: 1.05; letter-spacing: -0.02em; }
    .subtitle { font-size: 36px; font-weight: 600; line-height: 1.25; max-width: 960px; color: #343a40; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
    .stat { border: 1px solid #dee2e6; background: #f8f9fa; padding: 18px 24px; }
    .stat-value { font-family: ui-monospace, Menlo, monospace; font-size: 36px; font-weight: 700; color: #1d7a4c; }
    .stat-label { margin-top: 4px; font-size: 18px; color: #495057; }
    .footer { font-family: ui-monospace, Menlo, monospace; font-size: 18px; color: #596169; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo-wrap">${logoSvg}</div>
      <div>
        <div class="eyebrow">${escapeHtml(spec.eyebrow)}</div>
        <div class="brand-title">${escapeHtml(spec.title)}</div>
      </div>
    </div>
    <p class="subtitle">${escapeHtml(spec.subtitle)}</p>
    <div class="stats">${statsHtml}</div>
    <div class="footer">${escapeHtml(spec.footer)}</div>
  </div>
</body>
</html>`;
}

async function main() {
  const [rawRoster, logoSvg] = await Promise.all([
    readFile(resolve(root, 'public/data.json'), 'utf8'),
    readFile(resolve(root, 'public/vietprofs-bamboo-v.svg'), 'utf8'),
  ]);
  const roster = JSON.parse(rawRoster) as Roster;
  const countries = new Set(roster.map((person) => person.country || 'United States'));
  const universities = new Set(roster.map((person) => person.university).filter(Boolean));
  const roundedScholars = Math.floor(roster.length / 100) * 100;
  const roundedOrgs = Math.floor(universities.size / 100) * 100;

  const specs: CardSpec[] = [
    {
      lang: 'en',
      outPath: resolve(root, 'public/vietprofs-og.png'),
      eyebrow: 'vietprofs.roars.dev',
      title: 'VietProfs',
      subtitle: 'Global Directory of Vietnamese Professors, Researchers & Scientists',
      stats: [
        { value: `${roundedScholars.toLocaleString('en-US')}+`, label: 'Scholars Worldwide' },
        { value: String(countries.size), label: 'Countries' },
        { value: `${roundedOrgs.toLocaleString('en-US')}+`, label: 'Universities & Labs' },
      ],
      footer: 'Academia · Government & Nonprofit Labs · Industry Research',
    },
    {
      lang: 'vi',
      outPath: resolve(root, 'public/vietprofs-og-vi.png'),
      eyebrow: 'vietprofs.roars.dev/vi',
      title: 'VietProfs',
      subtitle: 'Danh bạ Giáo sư & Nhà khoa học Người Việt trên Thế giới',
      stats: [
        { value: `${roundedScholars.toLocaleString('vi-VN')}+`, label: 'Học giả toàn cầu' },
        { value: String(countries.size), label: 'Quốc gia' },
        { value: `${roundedOrgs.toLocaleString('vi-VN')}+`, label: 'Trường & Viện nghiên cứu' },
      ],
      footer: 'Đại học · Viện nghiên cứu & Chính phủ · Doanh nghiệp',
    },
  ];

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 1,
    });
    for (const spec of specs) {
      await page.setContent(buildHtml(spec, logoSvg), { waitUntil: 'load' });
      await page.screenshot({ path: spec.outPath, type: 'png' });
      console.log(`Generated ${spec.outPath}`);
    }
  } finally {
    await browser.close();
  }
}

await main();
