// Experience categories shown on the Experiences page. Each category has a
// campaign poster (see posters.js). A category with no experiences listed yet
// is shown as "coming soon" — no experiences are invented here.
export const categories = [
  { id: "coastal-getaways", name: "Coastal Getaways", blurb: "Sand, sea breeze and slow days on the coast.", poster: "coast" },
  { id: "wildlife-safari", name: "Wildlife & Safari", blurb: "Open savannah, big skies and wildlife at golden hour.", poster: "safari" },
  { id: "nature-walks", name: "Nature Walks & Eco-Tours", blurb: "Forest trails, waterfalls and light-footprint days outdoors.", poster: "wild-side" },
  { id: "romantic-escapes", name: "Romantic Escapes", blurb: "Quiet, beautiful settings made for two.", poster: "romantic" },
  { id: "weekend-getaways", name: "Weekend Getaways", blurb: "Short breaks that make the most of your weekend.", poster: "weekend" },
  { id: "cultural", name: "Cultural Experiences", blurb: "The food, crafts and stories of Kenya.", poster: "kenya-stories" },
  { id: "mountain-trekking", name: "Mountain Climbing & High-Altitude Trekking", short: "Mountain Trekking", blurb: "Summit days and high-altitude trails.", poster: "summit" },
  { id: "caving-diving", name: "Cave Diving & Caving (Spelunking)", short: "Caving & Diving", blurb: "Underground and underwater worlds for the curious.", poster: "caves" },
  { id: "beach-sea", name: "Beach & Sea Trips", blurb: "Days on the water, snorkelling and shoreline escapes.", poster: "sea" },
  { id: "extreme-adrenaline", name: "Skydiving & Extreme Adrenaline Trips", short: "Skydiving & Adrenaline", blurb: "For travellers who want their heart racing.", poster: "skydive" },
];

export const categoryById = Object.fromEntries(categories.map((c) => [c.id, c]));
