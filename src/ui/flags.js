/**
 * Crisp inline SVG country flag icons (20x14, 10:7 ratio).
 * Avoids Windows Chromium rendering emoji flags as raw country letters ("JP", "US").
 * Zero internal SVG IDs so multiple rendered instances never create duplicate DOM IDs.
 */

export const FLAG_SVGS = Object.freeze({
  ja: `<svg class="flag-icon" viewBox="0 0 24 16" width="20" height="14" aria-hidden="true"><rect width="24" height="16" fill="#ffffff"/><circle cx="12" cy="8" r="4.5" fill="#bc002d"/></svg>`,

  en: `<svg class="flag-icon" viewBox="0 0 24 16" width="20" height="14" aria-hidden="true"><rect width="24" height="16" fill="#b22234"/><rect y="1.23" width="24" height="1.23" fill="#fff"/><rect y="3.69" width="24" height="1.23" fill="#fff"/><rect y="6.15" width="24" height="1.23" fill="#fff"/><rect y="8.62" width="24" height="1.23" fill="#fff"/><rect y="11.08" width="24" height="1.23" fill="#fff"/><rect y="13.54" width="24" height="1.23" fill="#fff"/><rect width="10.4" height="8.62" fill="#3c3b6e"/><g fill="#fff"><circle cx="2" cy="1.8" r="0.55"/><circle cx="4.2" cy="1.8" r="0.55"/><circle cx="6.4" cy="1.8" r="0.55"/><circle cx="8.6" cy="1.8" r="0.55"/><circle cx="3.1" cy="3.4" r="0.55"/><circle cx="5.3" cy="3.4" r="0.55"/><circle cx="7.5" cy="3.4" r="0.55"/><circle cx="2" cy="5.0" r="0.55"/><circle cx="4.2" cy="5.0" r="0.55"/><circle cx="6.4" cy="5.0" r="0.55"/><circle cx="8.6" cy="5.0" r="0.55"/><circle cx="3.1" cy="6.7" r="0.55"/><circle cx="5.3" cy="6.7" r="0.55"/><circle cx="7.5" cy="6.7" r="0.55"/></g></svg>`,

  zh: `<svg class="flag-icon" viewBox="0 0 24 16" width="20" height="14" aria-hidden="true"><rect width="24" height="16" fill="#de2910"/><polygon fill="#ffde00" points="4.8,2.4 5.5,4.4 7.6,4.4 5.9,5.6 6.5,7.6 4.8,6.4 3.1,7.6 3.7,5.6 2.0,4.4 4.1,4.4"/><g fill="#ffde00"><circle cx="9.2" cy="2.3" r="0.75"/><circle cx="10.5" cy="4.0" r="0.75"/><circle cx="10.4" cy="6.2" r="0.75"/><circle cx="9.1" cy="7.9" r="0.75"/></g></svg>`,

  ko: `<svg class="flag-icon" viewBox="0 0 24 16" width="20" height="14" aria-hidden="true"><rect width="24" height="16" fill="#ffffff"/><g transform="translate(12 8)"><path d="M-3.7,0 A3.7,3.7 0 0,1 3.7,0 A1.85,1.85 0 0,1 0,0 A1.85,1.85 0 0,0 -3.7,0 Z" fill="#cd2e3a"/><path d="M3.7,0 A3.7,3.7 0 0,1 -3.7,0 A1.85,1.85 0 0,1 0,0 A1.85,1.85 0 0,0 3.7,0 Z" fill="#0047a0"/></g><g stroke="#111827" stroke-width="0.75"><path d="M3.4,4.8 L5.9,2.6 M4.1,5.6 L6.6,3.4 M4.8,6.4 L7.3,4.2"/><path d="M18.1,2.6 L20.6,4.8 M17.4,3.4 L19.9,5.6 M16.7,4.2 L19.2,6.4" stroke-dasharray="1.3 0.5"/><path d="M3.4,11.2 L5.9,13.4 M4.1,10.4 L6.6,12.6 M4.8,9.6 L7.3,11.8"/><path d="M18.1,13.4 L20.6,11.2 M17.4,12.6 L19.9,10.4 M16.7,11.8 L19.2,9.6" stroke-dasharray="1.3 0.5"/></g></svg>`,

  vi: `<svg class="flag-icon" viewBox="0 0 24 16" width="20" height="14" aria-hidden="true"><rect width="24" height="16" fill="#da251d"/><polygon fill="#ffff00" points="12,3.2 13.2,6.8 17,6.8 13.9,9.0 15.1,12.6 12,10.4 8.9,12.6 10.1,9.0 7,6.8 10.8,6.8"/></svg>`,
});

export function getFlagSvg(lang) {
  return FLAG_SVGS[lang] || FLAG_SVGS.en;
}
