// RIFTORA campaign posters supplied by the brand team. Files live in
// /public/posters as <slug>-640.webp (grid) and <slug>-1122.webp (full size).
const P = (slug) => ({
  src: `/posters/${slug}-640.webp`,
  full: `/posters/${slug}-1122.webp`,
});

export const posters = [
  { id: "kenya-stories", title: "Discover the Stories of Kenya.", categoryId: "cultural", ...P("kenya-stories"),
    alt: "Friends sharing food and handwoven baskets in a coastal town, with sailing dhows on the water behind them" },
  { id: "coast", title: "Escape to the Coast.", categoryId: "coastal-getaways", ...P("coast"),
    alt: "Sun loungers under palm trees on a white-sand beach beside calm turquoise water" },
  { id: "skydive", title: "Feel Alive. Go Beyond.", categoryId: "extreme-adrenaline", ...P("skydive"),
    alt: "A smiling skydiver in freefall above a coastline and turquoise bay" },
  { id: "wild-side", title: "Find Your Wild Side.", categoryId: "nature-walks", ...P("wild-side"),
    alt: "Hikers on a forest trail beside a tall waterfall" },
  { id: "sea", title: "Life Is Better by the Sea.", categoryId: "beach-sea", ...P("sea"),
    alt: "A snorkeller over a coral reef and a woman in a sun hat on the beach, with a sailing dhow behind" },
  { id: "weekend", title: "Your Weekend Deserves More.", categoryId: "weekend-getaways", ...P("weekend"),
    alt: "Friends laughing around a fire pit with drinks beside a lake at dusk" },
  { id: "safari", title: "Into the Wild.", categoryId: "wildlife-safari", ...P("safari"),
    alt: "Elephants and giraffes on the savannah at sunset under an acacia tree" },
  { id: "romantic", title: "Just You, Me & Somewhere Beautiful.", categoryId: "romantic-escapes", ...P("romantic"),
    alt: "A couple sharing a candle-lit dinner on a lodge terrace at sunset" },
  { id: "caves", title: "Explore the Unknown.", categoryId: "caving-diving", ...P("caves"),
    alt: "Cavers with headlamps above a diver exploring a clear underwater cave" },
  { id: "summit", title: "Rise Above the Ordinary.", categoryId: "mountain-trekking", ...P("summit"),
    alt: "Trekkers with backpacks on a mountain ridge below snow-covered peaks" },
];

export const posterById = Object.fromEntries(posters.map((p) => [p.id, p]));
