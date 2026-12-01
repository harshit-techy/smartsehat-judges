const centres = [
  {
    name: 'SmartSehat Demo Centre',
    liveDemo: true,
    enrolled: 3,
    days: {
      '2026-11-24': { present: 2, full: 2, gaps: 1, closed: 1, urgent: 0, reviews: [], due: 1, checked: 0 },
      '2026-11-25': { present: 2, full: 2, gaps: 0, closed: 0, urgent: 0, reviews: [], due: 0, checked: 0 },
      '2026-11-26': { present: 3, full: 0, gaps: 1, closed: 0, urgent: 1, reviews: [], due: 2, checked: 0 },
    },
  },
  {
    name: 'Paper Kite Demo Centre',
    enrolled: 12,
    days: {
      '2026-11-24': { present: 10, full: 9, gaps: 2, closed: 1, urgent: 0, reviews: [], due: 3, checked: 3 },
      '2026-11-25': { present: 9, full: 8, gaps: 2, closed: 1, urgent: 0, reviews: [['PK-04', 2]], due: 2, checked: 1 },
      '2026-11-26': { present: 10, full: 7, gaps: 4, closed: 1, urgent: 2, reviews: [['PK-04', 3]], due: 3, checked: 2 },
    },
  },
  {
    name: 'Blue Pebble Demo Centre',
    enrolled: 9,
    days: {
      '2026-11-24': { present: 8, full: 7, gaps: 2, closed: 1, urgent: 0, reviews: [['BP-02', 2]], due: 2, checked: 1 },
      '2026-11-25': { present: 8, full: 8, gaps: 1, closed: 1, urgent: 0, reviews: [], due: 1, checked: 1 },
      '2026-11-26': { present: 7, full: 7, gaps: 1, closed: 1, urgent: 0, reviews: [], due: 2, checked: 2 },
    },
  },
];

export const dates = Object.keys(centres[0].days).reverse();

export function getCentres(date) {
  return centres.map(({ days, ...centre }) => ({ ...centre, ...days[date] }))
    .sort((a, b) => b.urgent - a.urgent
      || b.reviews.length - a.reviews.length
      || (b.due - b.checked) - (a.due - a.checked)
      || (b.present - b.full) - (a.present - a.full)
      || a.name.localeCompare(b.name));
}
