import { LEGAL_LINKS } from '../src/legal-links';
import { ICONS } from './_site-icons';

/** Shell and small parts for the public home page. */

export const CONTACT_EMAIL = 'privacy@habibiland.org';

export function icon(name: keyof typeof ICONS, className = '') {
  return `<svg class="icon${className ? ' ' + className : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

const MARK = {
  orbits: 'M111.066 107.67C112.483 106.005 113.829 104.247 115.094 102.405C122.486 91.2537 126.298 78.0748 125.702 65.7307C125.106 53.3866 120.149 42.8744 111.909 36.4772C103.669 30.0801 92.8111 28.3148 81.6934 31.5647C70.5758 34.8147 60.0965 42.8174 52.5317 53.8346C45.1395 64.9858 41.3276 78.1647 41.9239 90.5088C42.5203 102.853 47.4768 113.365 55.7168 119.762C63.9568 126.159 74.8149 127.925 85.9325 124.675C95.1913 121.968 104.007 115.965 111.066 107.67Z',
  outer: 'M52.5317 53.8346C65.55 35.9767 81.6103 22.444 97.7614 15.7212C113.912 8.99838 129.07 9.53777 140.449 17.2402C151.829 24.9427 158.666 39.291 159.704 57.6491C160.743 76.0072 155.913 97.1422 146.102 117.171',
  inner: 'M111.066 107.67C98.8379 122.91 84.3943 134.451 69.878 140.488C53.7334 147.204 38.5824 146.661 27.2068 138.96C15.8313 131.26 8.99462 116.918 7.95213 98.5685C6.90963 80.2188 11.7313 59.0927 21.5317 39.069',
  core: 'M91.6174 78.125C91.6174 82.4397 88.1197 85.9375 83.8049 85.9375C79.4902 85.9375 75.9924 82.4397 75.9924 78.125C75.9924 73.8103 79.4902 70.3125 83.8049 70.3125C88.1197 70.3125 91.6174 73.8103 91.6174 78.125Z',
};

/** The orbital symbol, inline so it can take the accent colour and draw itself in. Ids must be unique on a page. */
export function mark(id: string, className = '') {
  return `<svg class="mark${className ? ' ' + className : ''}" viewBox="0 0 168 157" fill="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="84" y1="8" x2="84" y2="148" gradientUnits="userSpaceOnUse"><stop class="mark-from"/><stop class="mark-to" offset="1"/></linearGradient></defs>
    <g stroke="url(#${id})" stroke-width="15.625" stroke-linecap="round" stroke-linejoin="round">
      <path class="mark-arm" pathLength="1" d="${MARK.outer}"/><path class="mark-arm" pathLength="1" d="${MARK.inner}"/>
      <path class="mark-ring" pathLength="1" d="${MARK.orbits}"/><path class="mark-core" d="${MARK.core}"/>
      <path class="mark-core" d="M122.867 148.438H122.946M44.7424 7.8125H44.8206"/>
    </g></svg>`;
}

export const wordmark = 'habibi <span>intelligence</span>';

export function legalLinks() {
  return LEGAL_LINKS.map(({ path, title }) => `<a href="${path}">${title}</a>`).join('');
}

interface Page {
  title: string;
  description?: string;
  stylesheet: string;
  scripts?: string[];
  body: string;
  head?: string;
}

export function renderPage({ title, description, stylesheet, scripts = [], body, head = '' }: Page) {
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">
  <title>${title}</title>
  ${description ? `<meta name="description" content="${description}">` : ''}
  <link rel="icon" href="/favicon.ico?v=hi-purple" sizes="any">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" href="/pwa/apple-touch-icon.png">
  <link rel="stylesheet" href="/site.css">
  <link rel="stylesheet" href="/${stylesheet}">
  ${head}
  <script defer src="/pwa/register.js"></script>
  ${scripts.map((script) => `<script type="module" src="/${script}"></script>`).join('\n  ')}
</head>
<body>${body}</body>
</html>`;
}
