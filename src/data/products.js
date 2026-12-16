// RIFTORA merchandise, transcribed from the brand team's catalogue sheets.
// Prices are in Kenyan shillings exactly as shown on those sheets. Stock,
// sizing, delivery and payment are NOT established yet, so the site only takes
// order *requests* that the team confirms.
export const CURRENCY = "KES";

export const shopCategories = [
  { id: "nature-walks", name: "Nature Walks & Eco-Tours", blurb: "Keep your footprint light with our signature eco-trail gear." },
  { id: "beach-sea", name: "Beach & Sea Trips", blurb: "Seas the day with our signature, sun-ready coastal and ocean essentials." },
  { id: "caving-diving", name: "Cave Diving & Caving", blurb: "Gear up for dark, rugged underground adventures with our specialized equipment." },
  { id: "mountain-trekking", name: "Mountain Climbing & High-Altitude Trekking", blurb: "Gear up for the summit with our durable, high-altitude expedition essentials." },
];

const item = (id, categoryId, name, price, alt) => ({
  id,
  categoryId,
  name,
  price,
  image: `/shop/${id}.webp`,
  alt,
});

export const products = [
  // Nature Walks & Eco-Tours
  item("explorer-safari-hat", "nature-walks", "Riftora Explorer Safari Hat", 1800, "Khaki wide-brim safari hat with the Riftora logo, on a wooden log"),
  item("eco-daypack", "nature-walks", "Riftora Lightweight Eco-Daypack", 3500, "Dark green daypack with the Riftora logo on a rock"),
  item("thermal-flask", "nature-walks", "Riftora Insulated Thermal Flask", 2500, "Olive green insulated flask with a carabiner on a mossy rock"),
  item("trail-journal-set", "nature-walks", "Riftora Eco-Adventure Trail Journal Set", 1200, "Kraft-paper journal with an embossed Riftora logo and a pen on a tree stump"),
  item("pocket-binoculars", "nature-walks", "Riftora Wildlife Pocket Binoculars", 3000, "Compact green binoculars beside a Riftora-branded carry pouch"),
  item("trailside-multipack", "nature-walks", "Riftora Trailside Survival Multi-Pack", 1100, "Canvas Riftora pouch with sunscreen, insect repellent and lip balm"),
  // Beach & Sea Trips
  item("quick-dry-beach-towel", "beach-sea", "Riftora Quick-Dry Beach Towel", 2800, "Patterned beach towel with the Riftora logo laid on sand"),
  item("canvas-beach-tote", "beach-sea", "Riftora Canvas Beach Tote", 3200, "Cream and green canvas tote with rope handles and the Riftora logo"),
  item("polarized-sunglasses", "beach-sea", "Riftora Polarized Sunglasses", 1800, "Dark sunglasses on a Riftora-branded cloth pouch"),
  item("uv-sun-shirt", "beach-sea", "Riftora UV UPF 50+ Sun Shirt", 3500, "Blue long-sleeve sun shirt with the Riftora logo on a beach"),
  item("waterproof-dry-tube", "beach-sea", "Riftora 10L Waterproof Dry Tube", 1900, "Bright blue roll-top dry bag with the Riftora logo"),
  item("explorer-bucket-hat", "beach-sea", "Riftora Explorer Bucket Hat", 1600, "Green and khaki bucket hat with the Riftora logo on a boat deck"),
  // Cave Diving & Caving
  item("waterproof-led-headlamp", "caving-diving", "Riftora Waterproof LED Headlamp", 2500, "Green and orange headlamp with the Riftora logo on wet rock"),
  item("pvc-dry-bag-15l", "caving-diving", "Riftora Heavy-Duty PVC Dry Bag (15L)", 2200, "Black and green PVC dry bag with the Riftora logo"),
  item("floating-phone-pouch", "caving-diving", "Riftora Waterproof Floating Phone Pouch", 1000, "Clear waterproof phone pouch with a green lanyard"),
  item("neoprene-mask-strap", "caving-diving", "Riftora Neoprene Mask Strap", 850, "Green neoprene dive-mask strap with the Riftora logo"),
  item("grip-caving-gloves", "caving-diving", "Riftora Rugged Grip Caving Gloves", 1600, "Green and black grip gloves on a rock"),
  item("dive-logbook", "caving-diving", "Riftora Subterranean Dive Logbook", 1500, "Green and orange logbook with a pen on a tree stump"),
  // Mountain Climbing & High-Altitude Trekking
  item("thermal-knit-beanie", "mountain-trekking", "Riftora Thermal Knit Beanie", 1500, "Dark green knit beanie with the Riftora logo"),
  item("neck-gaiter", "mountain-trekking", "Riftora Multi-Functional Neck Gaiter", 800, "Patterned neck gaiter with mountain motifs in snow"),
  item("summit-expedition-backpack", "mountain-trekking", "Riftora Summit Expedition Backpack", 6500, "Large green and orange expedition backpack on a rock"),
  item("vacuum-flask-1l", "mountain-trekking", "Riftora Insulated Vacuum Flask (1L)", 3200, "Dark green 1 litre vacuum flask on a rock"),
  item("merino-trekking-socks", "mountain-trekking", "Riftora Merino Trekking Socks Set", 1200, "Grey and green trekking socks with a Riftora band"),
  item("peak-patch-sticker-pack", "mountain-trekking", "Riftora Peak Conquest Patch & Sticker Pack", 600, "Round mountain patch and Riftora stickers on a log"),
];

export const productById = Object.fromEntries(products.map((p) => [p.id, p]));

export function formatKES(amount) {
  return `${CURRENCY} ${Number(amount).toLocaleString("en-KE")}`;
}
