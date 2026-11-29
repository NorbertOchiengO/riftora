import { px } from "../lib/images.js";

// RIFTORA experiences with day-by-day itinerary outlines and photo galleries.
// Itineraries are outlines of the experience, not confirmed schedules, and the
// photography is placeholder stock imagery until RIFTORA's own is supplied.
/** How a customer can engage with an experience. */
export const BOOKING_MODES = ["enquiry", "booking", "both"];

export const experiences = [
  {
    id: "coastal-escapes",
    categoryId: "coastal-getaways", // see data/categories.js
    // Commercial settings. These are the code-level defaults; the owner can
    // override them from the admin dashboard (public.experiences table).
    // No prices or availability are published until the business sets them.
    bookingMode: "enquiry", // "enquiry" | "booking" | "both"
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: "Coastal Escapes",
    label: "Coastal",
    tagline: "Four days of slow mornings, turquoise water and golden evenings.",
    description:
      "Slow days by turquoise water, golden sand, and the kind of horizon that resets you.",
    heroImage: px(5007562, { w: 1600, h: 900 }),
    image: px(5007562, { w: 1200, h: 1500 }),
    alt: "Aerial view of a tropical beach with palm trees and turquoise water",
    itinerary: [
      {
        day: "Day 1",
        title: "Arrival & first light",
        body: "Settle in, wander the shoreline, and watch your first sunset from the sand with a drink in hand.",
      },
      {
        day: "Day 2",
        title: "Hidden coves by boat",
        body: "A slow morning cruise to quiet coves only reachable by water. Swim, snorkel, and do absolutely nothing on schedule.",
      },
      {
        day: "Day 3",
        title: "Village & market morning",
        body: "Explore the local market, taste your way through the food stalls, and learn how the coast shapes daily life here.",
      },
      {
        day: "Day 4",
        title: "Golden hour farewell",
        body: "A final beach morning, one last swim, and a farewell dinner timed to the moment the sky turns amber.",
      },
    ],
    gallery: [
      { src: px(18557256, { w: 800, h: 800 }), alt: "Palm trees overhanging clear turquoise water" },
      { src: px(33549425, { w: 800, h: 800 }), alt: "Aerial view of a tropical beach with turquoise waves" },
      { src: px(27651087, { w: 800, h: 800 }), alt: "Crystal clear turquoise water and sandy shore" },
      { src: px(5007275, { w: 800, h: 800 }), alt: "Aerial view of a tropical beach with golden sand" },
    ],
  },
  {
    id: "sailing-experiences",
    categoryId: "beach-sea", // see data/categories.js
    // Commercial settings. These are the code-level defaults; the owner can
    // override them from the admin dashboard (public.experiences table).
    // No prices or availability are published until the business sets them.
    bookingMode: "enquiry", // "enquiry" | "booking" | "both"
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: "Sailing & Yacht Experiences",
    label: "On the water",
    tagline: "Three days on open water with a crew that knows the coast.",
    description:
      "Set out on open water with a crew that knows the coast, the wind, and where the light lands best.",
    heroImage: px(15883439, { w: 1600, h: 900 }),
    image: px(15883439, { w: 1200, h: 1500 }),
    alt: "Elegant yachts and sailing boats on a clear blue sea",
    itinerary: [
      {
        day: "Day 1",
        title: "Welcome aboard",
        body: "Meet the crew, stow your gear, and slip out of the harbour as the afternoon breeze settles in.",
      },
      {
        day: "Day 2",
        title: "Open water & a golden-hour swim",
        body: "A full day under sail between quiet anchorages, with a stop for a swim just as the light turns amber.",
      },
      {
        day: "Day 3",
        title: "Sunrise return",
        body: "An early start for the calmest water of the trip. Breakfast on deck as you cruise back into the harbour.",
      },
    ],
    gallery: [
      { src: px(15564127, { w: 800, h: 800 }), alt: "Sailing yacht cruising on calm blue water" },
      { src: px(17537156, { w: 800, h: 800 }), alt: "Drone shot of a luxury yacht crossing a calm sea" },
      { src: px(30710213, { w: 800, h: 800 }), alt: "Luxury yacht sailing on clear water" },
      { src: px(37693847, { w: 800, h: 800 }), alt: "Yacht docked in a marina during twilight" },
    ],
  },
  {
    id: "music-lifestyle",
    categoryId: "cultural", // see data/categories.js
    // Commercial settings. These are the code-level defaults; the owner can
    // override them from the admin dashboard (public.experiences table).
    // No prices or availability are published until the business sets them.
    bookingMode: "enquiry", // "enquiry" | "booking" | "both"
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: "Music & Lifestyle Festivals",
    label: "Festivals",
    tagline: "Three evenings of live sound under fading light.",
    description:
      "Outdoor evenings built around live sound, good company, and the glow of a setting sun.",
    heroImage: px(38431294, { w: 1600, h: 900 }),
    image: px(38431294, { w: 1200, h: 1500 }),
    alt: "A lively outdoor festival at sunset with people socializing",
    itinerary: [
      {
        day: "Day 1",
        title: "First stage, first sunset",
        body: "Arrive as the gates open, find your rhythm, and let the opening night carry you.",
      },
      {
        day: "Day 2",
        title: "The big night",
        body: "Food stalls in the afternoon, headline sets after dark, and the crowd at its best.",
      },
      {
        day: "Day 3",
        title: "Slow close",
        body: "A relaxed final day — acoustic sets, a long lunch, and one last evening together.",
      },
    ],
    gallery: [
      { src: px(7081216, { w: 800, h: 800 }), alt: "Outdoor concert crowd at dusk" },
      { src: px(16803238, { w: 800, h: 800 }), alt: "Musicians performing live at a summer outdoor concert" },
      { src: px(15203359, { w: 800, h: 800 }), alt: "Music festival crowd enjoying bright stage lights at night" },
      { src: px(2974236, { w: 800, h: 800 }), alt: "Outdoor festival scene with tents and a bustling crowd" },
    ],
  },
  {
    id: "group-adventures",
    categoryId: "weekend-getaways", // see data/categories.js
    // Commercial settings. These are the code-level defaults; the owner can
    // override them from the admin dashboard (public.experiences table).
    // No prices or availability are published until the business sets them.
    bookingMode: "enquiry", // "enquiry" | "booking" | "both"
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: "Group Adventures",
    label: "Together",
    tagline: "A long weekend built for your crew.",
    description:
      "Bring your people. Bonfires, laughter, and shared moments worth talking about for years.",
    heroImage: px(7148676, { w: 1600, h: 900 }),
    image: px(7148676, { w: 1200, h: 1500 }),
    alt: "A diverse group of friends around a beach bonfire at sunset",
    itinerary: [
      {
        day: "Day 1",
        title: "Beach welcome",
        body: "Arrive, unpack, and regroup around the first bonfire of the weekend.",
      },
      {
        day: "Day 2",
        title: "Choose your adventure",
        body: "Split up or stick together: water sports, a coastal walk, or a hammock and a book. Regroup for a big shared dinner.",
      },
      {
        day: "Day 3",
        title: "Bonfire finale",
        body: "Games on the beach, music after dark, and the kind of night that becomes group legend.",
      },
      {
        day: "Day 4",
        title: "One last swim",
        body: "A slow breakfast, a final dip, and goodbyes that already have a date attached for next year.",
      },
    ],
    gallery: [
      { src: px(7148673, { w: 800, h: 800 }), alt: "Friends clinking drinks at a beach bonfire" },
      { src: px(7148994, { w: 800, h: 800 }), alt: "Friends enjoying drinks by a bonfire at night" },
      { src: px(7148978, { w: 800, h: 800 }), alt: "Group sharing music around a campfire at the beach" },
      { src: px(7148988, { w: 800, h: 800 }), alt: "Friends at a nighttime beach campfire" },
    ],
  },
  {
    id: "reef-discovery",
    categoryId: "beach-sea", // see data/categories.js
    // Commercial settings. These are the code-level defaults; the owner can
    // override them from the admin dashboard (public.experiences table).
    // No prices or availability are published until the business sets them.
    bookingMode: "enquiry", // "enquiry" | "booking" | "both"
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: "Reef Discovery",
    label: "Underwater",
    tagline: "Three days above and below the surface.",
    description:
      "Slip below the surface and drift over coral gardens alive with colour and movement.",
    heroImage: px(3041872, { w: 1600, h: 900 }),
    image: px(3041872, { w: 1200, h: 1500 }),
    alt: "Diver exploring a vibrant coral reef in clear blue water",
    itinerary: [
      {
        day: "Day 1",
        title: "First snorkel",
        body: "Gear up, get comfortable in the water with your guide, and meet the residents of the shallow reef.",
      },
      {
        day: "Day 2",
        title: "The outer reef",
        body: "A boat trip to deeper gardens where the coral walls drop away and the fish get bigger.",
      },
      {
        day: "Day 3",
        title: "Reef & beach afternoon",
        body: "A final morning in the water, then back to dry land for a beach afternoon and a sunset debrief.",
      },
    ],
    gallery: [
      { src: px(2521579, { w: 800, h: 800 }), alt: "Snorkeling over a vibrant coral reef" },
      { src: px(4620455, { w: 800, h: 800 }), alt: "Scuba diver exploring a coral reef with marine life" },
      { src: px(3041867, { w: 800, h: 800 }), alt: "Person snorkeling over coral in clear water" },
      { src: px(17598833, { w: 800, h: 800 }), alt: "Colorful coral reef with vibrant marine life" },
    ],
  },
  {
    id: "sunset-trails",
    categoryId: "nature-walks", // see data/categories.js
    // Commercial settings. These are the code-level defaults; the owner can
    // override them from the admin dashboard (public.experiences table).
    // No prices or availability are published until the business sets them.
    bookingMode: "enquiry", // "enquiry" | "booking" | "both"
    isActive: true,
    durationLabel: null,
    priceFrom: null,
    priceCurrency: null,
    priceNote: null,
    availabilityNote: null,
    availableFrom: null,
    availableTo: null,
    minGroupSize: null,
    maxGroupSize: null,
    title: "Sunset Trails",
    label: "Adventure",
    tagline: "Two days on foot, chasing the last light.",
    description:
      "Trade the beach for the ridgeline and chase the last light across open country.",
    heroImage: px(4786303, { w: 1600, h: 900 }),
    image: px(4786303, { w: 1200, h: 1500 }),
    alt: "Scenic sunset view of hikers on a mountain trail",
    itinerary: [
      {
        day: "Day 1",
        title: "Up before the crowds",
        body: "An early start on the trail, a relaxed pace, and a ridge-top lunch with the view all to yourselves.",
      },
      {
        day: "Day 2",
        title: "Summit sunset",
        body: "The shorter, sharper climb to the best viewpoint of the trip — timed so you're standing there when the sky lights up.",
      },
    ],
    gallery: [
      { src: px(8696263, { w: 800, h: 800 }), alt: "A group at a mountain overlook during sunset" },
      { src: px(35660345, { w: 800, h: 800 }), alt: "Two people admiring mountain scenery" },
      { src: px(6125816, { w: 800, h: 800 }), alt: "People enjoying a sunset view on a mountain hike" },
      { src: px(13328037, { w: 800, h: 800 }), alt: "Two hikers on a mountain trail at sunrise" },
    ],
  },
];
