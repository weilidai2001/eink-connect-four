// Pictures: one face for each computer friend, and the discs shown in the player bars.
// Plain black and white shapes with thick lines, so they stay crisp on an e-ink panel.

const S = 'fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"';
const W = 'fill="#fff" stroke="#000" stroke-width="2.6" stroke-linejoin="round"';
const B = 'fill="#000"';

const FACES = {
  // 1 Sleepy Snail: a spiral shell on a slow body
  1:
    `<path d="M5 39H35C40 39 43 36 43 31" ${S}/>` +
    `<path d="M37 31C36 25 35 21 34 17M41 31C42 26 43 22 44 18" ${S}/>` +
    `<circle cx="34" cy="16" r="2.4" ${B}/><circle cx="44" cy="17" r="2.4" ${B}/>` +
    `<circle cx="20" cy="26" r="12.5" ${W}/>` +
    '<path d="M20 26A2.5 2.5 0 0 1 25 26A5 5 0 0 1 15 26A7.5 7.5 0 0 1 30 26" fill="none" stroke="#000" stroke-width="2.4" stroke-linecap="round"/>' +
    `<path d="M31 9L35 9L31 13L35 13" ${S} stroke-width="2"/>`,
  // 2 Little Ladybug: a spotted shell with a black head
  2:
    `<path d="M19 9L15 4M29 9L33 4" ${S}/>` +
    `<circle cx="24" cy="13" r="6.5" ${B}/>` +
    `<circle cx="24" cy="28" r="15" ${W}/>` +
    `<path d="M24 13V43" ${S}/>` +
    `<circle cx="17" cy="22" r="3.2" ${B}/><circle cx="31" cy="22" r="3.2" ${B}/>` +
    `<circle cx="15" cy="32" r="3.2" ${B}/><circle cx="33" cy="32" r="3.2" ${B}/>` +
    `<circle cx="20" cy="39" r="2.4" ${B}/><circle cx="28" cy="39" r="2.4" ${B}/>`,
  // 3 Busy Bee: stripes, wings and a sting
  3:
    `<ellipse cx="19" cy="15" rx="6" ry="8" ${W} transform="rotate(-20 19 15)"/>` +
    `<ellipse cx="31" cy="15" rx="6" ry="8" ${W} transform="rotate(20 31 15)"/>` +
    `<path d="M38 28L46 28L39 32" ${W}/>` +
    `<ellipse cx="25" cy="29" rx="14" ry="10.5" ${W}/>` +
    '<path d="M22 19V39M30 19.5V38.5" fill="none" stroke="#000" stroke-width="4.5"/>' +
    `<circle cx="9" cy="28" r="6.5" ${B}/><circle cx="7.5" cy="26.5" r="1.6" fill="#fff"/>`,
  // 4 Happy Hedgehog: a spiky back and a pointed nose
  4:
    '<path d="M12 38L9 28L14 30L13 19L19 24L21 13L26 21L30 12L33 22L38 15L39 25L45 22L43 31L47 33L42 38Z" fill="#000" stroke="#000" stroke-width="2" stroke-linejoin="round"/>' +
    `<path d="M15 38C13 33 12 28 8 27C5 27 2 30 2 32C2 35 6 38 15 38Z" ${W}/>` +
    `<circle cx="9" cy="30.5" r="1.8" ${B}/><circle cx="2.6" cy="32" r="1.8" ${B}/>` +
    `<path d="M14 38V43M36 38V43" ${S}/>`,
  // 5 Bouncy Rabbit: tall ears and whiskers
  5:
    `<ellipse cx="18.5" cy="12" rx="4.5" ry="10" ${W}/><ellipse cx="29.5" cy="12" rx="4.5" ry="10" ${W}/>` +
    '<path d="M18.5 6V17M29.5 6V17" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round"/>' +
    `<circle cx="24" cy="31" r="13" ${W}/>` +
    `<circle cx="19" cy="28" r="2.2" ${B}/><circle cx="29" cy="28" r="2.2" ${B}/>` +
    `<path d="M22 33H26L24 35.5Z" ${B} stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>` +
    `<path d="M24 35.5V38M20.5 39C22 40 26 40 27.5 39M8 33L18 34M8 38L18 36M40 33L30 34M40 38L30 36" ${S} stroke-width="1.8"/>`,
  // 6 Curious Cat: pointed ears and a wide smile
  6:
    `<path d="M11 22L12 6L23 15M37 22L36 6L25 15" ${W}/>` +
    `<circle cx="24" cy="28" r="14" ${W}/>` +
    `<ellipse cx="18" cy="25" rx="2.4" ry="3.4" ${B}/><ellipse cx="30" cy="25" rx="2.4" ry="3.4" ${B}/>` +
    `<path d="M22 31H26L24 33.5Z" ${B} stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>` +
    `<path d="M24 33.5C23 36 20 36 19 34.5M24 33.5C25 36 28 36 29 34.5M4 28L15 30M5 34L15 33M44 28L33 30M43 34L33 33" ${S} stroke-width="1.8"/>`,
  // 7 Sly Fox: a pointed face with white cheeks
  7:
    '<path d="M7 9L18 15H30L41 9L39 25L24 43L9 25Z" fill="#000" stroke="#000" stroke-width="2.6" stroke-linejoin="round"/>' +
    `<path d="M9 25C14 26 19 30 24 43C29 30 34 26 39 25L35 21C30 22 27 25 24 28C21 25 18 22 13 21Z" ${W}/>` +
    '<ellipse cx="17" cy="21" rx="2.6" ry="1.8" fill="#fff"/><ellipse cx="31" cy="21" rx="2.6" ry="1.8" fill="#fff"/>' +
    `<circle cx="24" cy="40" r="2.6" ${B}/>`,
  // 8 Brave Bear: round ears and a big muzzle
  8:
    `<circle cx="11" cy="14" r="6" ${W}/><circle cx="37" cy="14" r="6" ${W}/>` +
    `<circle cx="11" cy="14" r="2.5" ${B}/><circle cx="37" cy="14" r="2.5" ${B}/>` +
    `<circle cx="24" cy="27" r="15" ${W}/>` +
    `<circle cx="18" cy="23" r="2.3" ${B}/><circle cx="30" cy="23" r="2.3" ${B}/>` +
    `<ellipse cx="24" cy="32" rx="7.5" ry="6" ${W}/>` +
    `<ellipse cx="24" cy="30" rx="3.2" ry="2.3" ${B}/>` +
    `<path d="M24 32.5V35M21 36C22.5 37 25.5 37 27 36" ${S} stroke-width="1.8"/>`,
  // 9 Tricky Raccoon: a black mask
  9:
    `<path d="M10 20L9 6L20 13M38 20L39 6L28 13" ${W}/>` +
    `<circle cx="24" cy="28" r="15" ${W}/>` +
    '<path d="M9 26C12 20 19 20 24 25C29 20 36 20 39 26C37 31 31 32 24 28C17 32 11 31 9 26Z" fill="#000"/>' +
    '<circle cx="17" cy="25.5" r="2.4" fill="#fff"/><circle cx="31" cy="25.5" r="2.4" fill="#fff"/>' +
    `<ellipse cx="24" cy="35" rx="3" ry="2.2" ${B}/>` +
    `<path d="M24 37V39M21 40C22.5 41 25.5 41 27 40" ${S} stroke-width="1.8"/>`,
  // 10 Wise Owl: big round eyes and ear tufts
  10:
    `<path d="M10 14L12 4L19 10M38 14L36 4L29 10" ${W}/>` +
    `<ellipse cx="24" cy="27" rx="15" ry="17" ${W}/>` +
    `<circle cx="17.5" cy="20" r="6.5" ${W}/><circle cx="30.5" cy="20" r="6.5" ${W}/>` +
    `<circle cx="17.5" cy="20" r="3" ${B}/><circle cx="30.5" cy="20" r="3" ${B}/>` +
    `<path d="M21.5 26L26.5 26L24 31Z" ${B} stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>` +
    `<path d="M16 34C18 36 20 36 22 34C24 36 26 36 28 34C30 36 32 36 34 34M19 39C21 41 23 41 24 39C25 41 27 41 29 39" ${S} stroke-width="1.8"/>`,
};

export function avatarSVG(level, className) {
  const face = FACES[level] || FACES[1];
  return `<svg class="${className || 'avatar'}" viewBox="0 0 48 48" aria-hidden="true">${face}</svg>`;
}

// A small disc for the player bars: black, or white with a thick ring. The white edge on the
// black disc keeps it visible when the bar is inverted for the player to move.
export function discSVG(color, className) {
  const body =
    color === 'b'
      ? '<circle cx="16" cy="16" r="13.5" fill="#000" stroke="#fff" stroke-width="2.5"/><circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-width="1.8"/>'
      : '<circle cx="16" cy="16" r="12.5" fill="#fff" stroke="#000" stroke-width="4"/><circle cx="16" cy="16" r="6.5" fill="none" stroke="#000" stroke-width="1.8"/>';
  return `<svg class="${className || 'mini-disc'}" viewBox="0 0 32 32" aria-hidden="true">${body}</svg>`;
}
