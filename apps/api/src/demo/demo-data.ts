import type { DeliveryMethod } from "@commercehub/contracts";

/**
 * The fictional catalogue, customers and order history of the demo store.
 * Everything here is invented: names, addresses, phone numbers and reviews.
 */


export interface DemoCategory {
  name: string;
  description: string;
  children: Array<{ name: string; description: string }>;
}

export interface DemoProduct {
  name: string;
  category: string;
  /**
   * The first paragraph is the summary shown on product cards.
   * Lines starting with "- " are shown as the product's key features.
   */
  description: string;
  status?: "ACTIVE" | "DRAFT";
  optionName?: string;
  variants: Array<{ sku: string; optionValue?: string; price: number; compareAt?: number; stock: number }>;
  /**
   * Files in ./photos (see ATTRIBUTION.md for sources). When a product's option is a colour,
   * the images are listed in the same order as the variants, so the storefront can show the
   * matching photograph for the chosen colour.
   */
  images: Array<{ file: string; alt: string }>;
  /** Recently added products carry a "New" badge. Must be before the product's first demo order. */
  addedDaysAgo?: number;
}

export const DEMO_CATEGORIES: DemoCategory[] = [
  {
    name: "Electronics",
    description: "Audio, wearables and desk gear for work, travel and everything between.",
    children: [
      { name: "Audio", description: "Headphones, earbuds and speakers." },
      { name: "Wearables", description: "Watches that keep up with you." },
      { name: "Desk Gear", description: "Tools for a better working day." },
    ],
  },
  {
    name: "Home & Living",
    description: "Considered pieces for the rooms you spend time in.",
    children: [
      { name: "Lighting", description: "Lamps for desks, corners and reading." },
      { name: "Kitchen", description: "Everyday tools for the kitchen table." },
      { name: "Decor", description: "Finishing touches for shelves and sofas." },
    ],
  },
  {
    name: "Fashion & Lifestyle",
    description: "Everyday carry and accessories, made to last.",
    children: [
      { name: "Bags & Wallets", description: "Carry what you need, comfortably." },
      { name: "Accessories", description: "Watches, eyewear and daily companions." },
      { name: "Footwear", description: "Comfortable shoes for every day." },
    ],
  },
];

/** Prices are in naira; the seed converts them to kobo. */
export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    name: "Nova Wireless Headphones",
    category: "Audio",
    description:
      "Over-ear wireless headphones with active noise cancellation and a 40-hour battery.\n\nSoft memory-foam cushions make them comfortable for long calls and long flights alike.\n\n- Active noise cancellation\n- Up to 40 hours of battery life\n- Bluetooth 5.3 with two-device pairing\n- Built-in microphone for clear calls",
    optionName: "Colour",
    variants: [
      { sku: "NOVA-BLK", optionValue: "Midnight Black", price: 89_000, compareAt: 119_000, stock: 40 },
      { sku: "NOVA-WHT", optionValue: "Pearl White", price: 89_000, compareAt: 119_000, stock: 26 },
    ],
    images: [
      { file: "headphones-black.jpg", alt: "Black over-ear wireless headphones on a white surface" },
      { file: "headphones-white.jpg", alt: "White wireless headphones on a white background" },
    ],
  },
  {
    name: "Pulse Wireless Earbuds",
    category: "Audio",
    description:
      "Compact earbuds with a secure fit, clear calls and a pocket-sized charging case.\n\n- 6 hours per charge, 24 with the case\n- Sweat and splash resistant\n- Touch controls on each earbud",
    variants: [{ sku: "PULSE-01", price: 45_000, stock: 60 }],
    images: [
      { file: "earbuds-case.jpg", alt: "Black wireless earbuds resting in their open charging case" },
      { file: "earbuds-open.jpg", alt: "Black earbuds in their charging case on a wooden desk" },
    ],
  },
  {
    name: "Tempo Portable Speaker",
    category: "Audio",
    description:
      "A palm-sized speaker with surprisingly full sound and simple buttons you can find without looking.\n\n- 12 hours of playtime\n- Water resistant for kitchens and balconies\n- Pairs two speakers for stereo",
    variants: [{ sku: "TEMPO-01", price: 32_000, compareAt: 40_000, stock: 28 }],
    addedDaysAgo: 16,
    images: [{ file: "speaker-black.jpg", alt: "Small black portable speaker with raised control buttons" }],
  },
  {
    name: "FieldWatch Pro",
    category: "Wearables",
    description:
      "An everyday smartwatch with a week-long battery, GPS and a bright always-on display.\n\n- Seven-day battery life\n- Heart-rate and sleep tracking\n- Water resistant to 50 metres",
    optionName: "Size",
    variants: [
      { sku: "FW-PRO-42", optionValue: "42 mm", price: 199_000, stock: 18 },
      { sku: "FW-PRO-46", optionValue: "46 mm", price: 215_000, stock: 4 },
    ],
    images: [{ file: "smartwatch.jpg", alt: "Square smartwatch with a white strap" }],
  },
  {
    name: "Tactile 75 Mechanical Keyboard",
    category: "Desk Gear",
    description:
      "A compact 75% mechanical keyboard with hot-swappable switches and a satisfying, quiet keystroke.\n\n- Hot-swappable tactile switches\n- Wired USB-C or Bluetooth\n- Works with Windows, macOS and Linux",
    optionName: "Colour",
    variants: [
      { sku: "KEY-MOSS", optionValue: "Moss", price: 68_000, stock: 20 },
      { sku: "KEY-CRM", optionValue: "Cream", price: 72_000, stock: 12 },
    ],
    images: [
      { file: "keyboard-moss.jpg", alt: "Grey-green mechanical keyboard with an orange escape key on a wooden desk" },
      { file: "keyboard-cream.jpg", alt: "Cream and orange mechanical keyboard with a wooden wrist rest" },
    ],
  },
  {
    name: "Luma Desk Lamp",
    category: "Lighting",
    description:
      "An adjustable desk lamp with three colour temperatures and a weighted base that stays put.\n\n- Three colour temperatures\n- Fully adjustable arm and shade\n- Weighted steel base",
    variants: [{ sku: "LUMA-01", price: 59_000, compareAt: 79_000, stock: 35 }],
    images: [{ file: "desk-lamp.jpg", alt: "Black adjustable desk lamps on a white table" }],
  },
  {
    name: "Halo Floor Lamp",
    category: "Lighting",
    description:
      "A tall floor lamp that throws warm, even light across a reading chair or a sofa.\n\n- Warm, diffused light\n- Foot switch on the cable\n- Stable weighted base",
    variants: [{ sku: "HALO-01", price: 125_000, stock: 9 }],
    images: [
      { file: "floor-lamp-column.jpg", alt: "Floor lamp with a white shade beside a red armchair" },
      { file: "floor-lamp-brass.jpg", alt: "Brass floor lamp with three adjustable arms by a window" },
    ],
  },
  {
    name: "Dome Table Lamp",
    category: "Lighting",
    description:
      "A rechargeable table lamp with a soft dome shade, for desks, shelves and bedside tables.\n\n- Rechargeable, up to 10 hours\n- Three brightness levels\n- Cordless once charged",
    variants: [{ sku: "DOME-01", price: 42_000, stock: 17 }],
    addedDaysAgo: 14,
    images: [{ file: "table-lamp-yellow.jpg", alt: "Yellow dome table lamp glowing on a desk" }],
  },
  {
    name: "Stone Mug Set",
    category: "Kitchen",
    description:
      "Hand-glazed stoneware mugs with matching saucers. Dishwasher safe, and pleasantly heavy in the hand.\n\n- Set of four with saucers\n- Dishwasher safe\n- Each piece is slightly different",
    optionName: "Glaze",
    variants: [
      { sku: "MUG-OAT", optionValue: "Oat", price: 18_500, stock: 48 },
      { sku: "MUG-MOSS", optionValue: "Moss", price: 18_500, stock: 30 },
    ],
    images: [{ file: "cups-stoneware.jpg", alt: "Hand-glazed stoneware cups and saucers on a wooden table" }],
  },
  {
    name: "Everyday Mug Pair",
    category: "Kitchen",
    description:
      "Two plain white ceramic mugs for the first coffee of the day and every cup after it.\n\n- Set of two\n- Dishwasher and microwave safe\n- 350 ml each",
    variants: [{ sku: "EVERY-01", price: 9_500, stock: 80 }],
    addedDaysAgo: 9,
    images: [{ file: "mugs-white.jpg", alt: "Two plain white ceramic mugs side by side" }],
  },
  {
    name: "Brew Pour-Over Kettle",
    category: "Kitchen",
    description:
      "A gooseneck kettle with a slim spout for slow, precise pouring.\n\n- Gooseneck spout for control\n- Stainless steel body\n- Works on every hob",
    variants: [{ sku: "BREW-01", price: 38_000, stock: 3 }],
    images: [{ file: "kettle.jpg", alt: "Stainless steel gooseneck kettle on a wooden counter" }],
  },
  {
    name: "Terra Vase Trio",
    category: "Decor",
    description:
      "Three ribbed ceramic vases in earthy tones, sized to sit together on a shelf or a table.\n\n- Set of three\n- Matte ceramic finish\n- For dried or fresh stems",
    variants: [{ sku: "VASE-01", price: 27_000, compareAt: 34_000, stock: 24 }],
    images: [
      { file: "vases-terra.jpg", alt: "Three ribbed ceramic vases in sand, grey and terracotta" },
      { file: "vases-pastel.jpg", alt: "Small pastel ceramic vases on a linen cloth" },
    ],
  },
  {
    name: "Amber Candle Set",
    category: "Decor",
    description:
      "Three hand-poured soy candles in amber glass, with a warm cedar and sage scent.\n\n- Set of three\n- About 20 hours each\n- Natural soy wax, cotton wick",
    variants: [{ sku: "AMBER-01", price: 16_000, stock: 38 }],
    images: [
      { file: "candles-amber.jpg", alt: "Three candles in amber glass jars on brown paper" },
      { file: "candle-cedar.jpg", alt: "Candle in a dark glass jar on a wooden tray" },
    ],
  },
  {
    name: "Linen Throw Cushion",
    category: "Decor",
    description:
      "A soft linen cushion in a neutral shade that works on any chair or sofa.\n\n- Removable, washable cover\n- 45 by 45 centimetres\n- Feather-free filling",
    variants: [{ sku: "CUSH-01", price: 14_000, stock: 45 }],
    images: [{ file: "cushion-linen.jpg", alt: "Pale linen cushion on a brown leather armchair" }],
  },
  {
    name: "Voyager Backpack",
    category: "Bags & Wallets",
    description:
      "A 20-litre canvas backpack with a padded laptop sleeve and leather-trimmed straps.\n\n- Padded sleeve for a 15-inch laptop\n- Water-resistant canvas\n- Hidden passport pocket",
    variants: [{ sku: "VOY-01", price: 69_000, stock: 22 }],
    images: [{ file: "backpack-berry.jpg", alt: "Berry-red canvas backpack with tan leather straps" }],
  },
  {
    name: "Transit Canvas Tote",
    category: "Bags & Wallets",
    description:
      "A roomy heavyweight canvas tote for the market, the office and the weekend.\n\n- Heavyweight cotton canvas\n- Inner pocket for keys and phone\n- Long handles for shoulder carry",
    variants: [{ sku: "TRANSIT-01", price: 18_000, stock: 0 }],
    addedDaysAgo: 5,
    images: [
      { file: "tote-black.jpg", alt: "Black canvas tote bag hanging from a wooden coat stand" },
      { file: "tote-natural.jpg", alt: "Natural canvas tote bag on a table against a yellow wall" },
    ],
  },
  {
    name: "Atlas Card Wallet",
    category: "Bags & Wallets",
    description:
      "A slim leather wallet for six cards and folded notes.\n\n- Full-grain leather\n- Holds six cards\n- Slim enough for a front pocket",
    variants: [{ sku: "ATLAS-01", price: 15_000, compareAt: 20_000, stock: 75 }],
    images: [{ file: "wallet.jpg", alt: "Slim tan leather card wallet on a cream background" }],
  },
  {
    name: "Solis Round Sunglasses",
    category: "Accessories",
    description:
      "Lightweight round sunglasses with a thin metal frame and full UV protection.\n\n- UV400 lenses\n- Thin metal frame\n- Comes with a soft case",
    variants: [{ sku: "SOLIS-01", price: 24_000, compareAt: 30_000, stock: 33 }],
    images: [{ file: "sunglasses.jpg", alt: "Round metal-framed sunglasses on an orange and white surface" }],
  },
  {
    name: "Meridian Analog Watch",
    category: "Accessories",
    description:
      "A classic analog watch with a gold-tone case and a textured leather strap.\n\n- Quartz movement\n- Leather strap\n- Water resistant to 30 metres",
    variants: [{ sku: "MERID-01", price: 85_000, stock: 11 }],
    images: [{ file: "watch-analog.jpg", alt: "Gold-tone analog watch with a dark leather strap on a wooden box" }],
  },
  {
    name: "Flow Steel Bottle",
    category: "Accessories",
    description:
      "An insulated stainless steel bottle that keeps drinks cold for a day and hot through the morning.\n\n- 750 ml\n- Double-wall insulation\n- Leak-proof steel cap",
    variants: [{ sku: "FLOW-01", price: 12_500, stock: 64 }],
    images: [{ file: "bottle-steel.jpg", alt: "Stainless steel bottle beside a lemon" }],
  },
  {
    name: "Stride Everyday Sneakers",
    category: "Footwear",
    description:
      "All-white everyday sneakers with a cushioned sole, made to be worn all day.\n\n- Cushioned, flexible sole\n- Breathable lining\n- Wipes clean easily",
    optionName: "Size",
    variants: [
      { sku: "STRIDE-40", optionValue: "EU 40", price: 38_000, stock: 15 },
      { sku: "STRIDE-42", optionValue: "EU 42", price: 38_000, stock: 9 },
      { sku: "STRIDE-44", optionValue: "EU 44", price: 38_000, stock: 6 },
    ],
    addedDaysAgo: 18,
    images: [{ file: "sneakers-white.jpg", alt: "White sneaker seen from the side" }],
  },
  {
    name: "Ember Scented Candle",
    category: "Decor",
    description: "Not yet on sale: a draft product, visible only in the merchant workspace.",
    status: "DRAFT",
    variants: [{ sku: "EMBER-01", price: 12_000, stock: 0 }],
    images: [],
  },
];

export interface DemoCustomer {
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: "Lagos" | "Federal Capital Territory" | "Rivers" | "Oyo";
}

/** Addresses use the reserved `.test` domain, and phone numbers are invented. */
export const DEMO_CUSTOMERS: DemoCustomer[] = [
  { name: "Ada Obi", email: "ada@commercehub.test", phone: "+234 800 000 0101", address: "12 Marina Road", city: "Lagos", state: "Lagos" },
  { name: "Tunde Bello", email: "tunde@commercehub.test", phone: "+234 800 000 0102", address: "4 Aso Drive", city: "Abuja", state: "Federal Capital Territory" },
  { name: "Ngozi Eze", email: "ngozi@commercehub.test", phone: "+234 800 000 0103", address: "27 Trans Amadi Road", city: "Port Harcourt", state: "Rivers" },
  { name: "Kemi Adeyemi", email: "kemi@commercehub.test", phone: "+234 800 000 0104", address: "9 Ring Road", city: "Ibadan", state: "Oyo" },
];

export type DemoOutcome = "delivered" | "shipped" | "processing" | "paid" | "cancelled" | "declined" | "abandoned";

export interface DemoOrder {
  /** Index into DEMO_CUSTOMERS, or null for a guest checkout. */
  customer: number | null;
  daysAgo: number;
  hour: number;
  items: Array<{ sku: string; quantity: number }>;
  outcome: DemoOutcome;
  delivery?: DeliveryMethod;
  /** A code from DEMO_DISCOUNTS entered at checkout. */
  discount?: string;
}

export interface DemoDiscount {
  code: string;
  description: string;
  type: "PERCENT" | "FIXED";
  /** A whole percentage, or an amount in naira. */
  value: number;
  /** In naira. */
  minSubtotal?: number;
  usageLimit?: number;
  /** Relative to the day the demo is seeded; negative is in the past. */
  startsInDays?: number;
  endsInDays?: number;
  paused?: boolean;
}

/** One code in each state the Marketing page can show. */
export const DEMO_DISCOUNTS: DemoDiscount[] = [
  { code: "WELCOME10", description: "10% off for new customers", type: "PERCENT", value: 10 },
  { code: "SAVE2000", description: "₦2,000 off orders over ₦20,000", type: "FIXED", value: 2_000, minSubtotal: 20_000, usageLimit: 100 },
  { code: "FESTIVE15", description: "Festive season offer", type: "PERCENT", value: 15, startsInDays: 14, endsInDays: 45 },
  { code: "HARMATTAN", description: "Last season's sale", type: "PERCENT", value: 20, startsInDays: -90, endsInDays: -30 },
  { code: "STAFF25", description: "Staff discount, switched off for now", type: "PERCENT", value: 25, paused: true },
];

/**
 * Spread over the last eight weeks: the most recent four fill the dashboard, and the four
 * before them give its comparisons ("+12% vs previous 30 days") something real to compare with.
 */
export const DEMO_ORDERS: DemoOrder[] = [
  { customer: 0, daysAgo: 27, hour: 10, items: [{ sku: "NOVA-BLK", quantity: 1 }], outcome: "delivered" },
  { customer: 1, daysAgo: 25, hour: 14, items: [{ sku: "LUMA-01", quantity: 1 }, { sku: "MUG-OAT", quantity: 2 }], outcome: "delivered" },
  { customer: 2, daysAgo: 22, hour: 9, items: [{ sku: "VOY-01", quantity: 1 }], outcome: "delivered", delivery: "EXPRESS" },
  { customer: null, daysAgo: 20, hour: 19, items: [{ sku: "ATLAS-01", quantity: 2 }], outcome: "delivered" },
  { customer: 3, daysAgo: 18, hour: 11, items: [{ sku: "FW-PRO-42", quantity: 1 }], outcome: "delivered" },
  { customer: 0, daysAgo: 16, hour: 16, items: [{ sku: "PULSE-01", quantity: 1 }], outcome: "declined" },
  { customer: 1, daysAgo: 14, hour: 13, items: [{ sku: "NOVA-WHT", quantity: 1 }, { sku: "ATLAS-01", quantity: 1 }], outcome: "delivered" },
  { customer: 2, daysAgo: 12, hour: 8, items: [{ sku: "MUG-MOSS", quantity: 3 }], outcome: "delivered" },
  { customer: null, daysAgo: 11, hour: 21, items: [{ sku: "HALO-01", quantity: 1 }], outcome: "abandoned" },
  { customer: 3, daysAgo: 9, hour: 12, items: [{ sku: "LUMA-01", quantity: 2 }], outcome: "delivered" },
  { customer: 0, daysAgo: 7, hour: 15, items: [{ sku: "VOY-01", quantity: 1 }, { sku: "PULSE-01", quantity: 1 }], outcome: "delivered", delivery: "EXPRESS", discount: "WELCOME10" },
  { customer: 1, daysAgo: 6, hour: 10, items: [{ sku: "BREW-01", quantity: 1 }], outcome: "cancelled" },
  { customer: 2, daysAgo: 5, hour: 17, items: [{ sku: "NOVA-WHT", quantity: 1 }], outcome: "shipped" },
  { customer: null, daysAgo: 4, hour: 9, items: [{ sku: "MUG-OAT", quantity: 1 }, { sku: "ATLAS-01", quantity: 1 }], outcome: "shipped" },
  { customer: 3, daysAgo: 3, hour: 14, items: [{ sku: "FW-PRO-46", quantity: 1 }], outcome: "processing" },
  { customer: 0, daysAgo: 2, hour: 11, items: [{ sku: "HALO-01", quantity: 1 }], outcome: "processing" },
  { customer: 1, daysAgo: 1, hour: 16, items: [{ sku: "PULSE-01", quantity: 2 }], outcome: "paid" },
  { customer: 2, daysAgo: 0, hour: 8, items: [{ sku: "LUMA-01", quantity: 1 }], outcome: "paid" },
  { customer: 3, daysAgo: 26, hour: 13, items: [{ sku: "KEY-MOSS", quantity: 1 }], outcome: "delivered" },
  { customer: 0, daysAgo: 23, hour: 18, items: [{ sku: "VASE-01", quantity: 1 }, { sku: "AMBER-01", quantity: 2 }], outcome: "delivered" },
  { customer: 2, daysAgo: 19, hour: 12, items: [{ sku: "SOLIS-01", quantity: 1 }, { sku: "FLOW-01", quantity: 2 }], outcome: "delivered" },
  { customer: 1, daysAgo: 17, hour: 9, items: [{ sku: "STRIDE-42", quantity: 1 }], outcome: "delivered" },
  { customer: null, daysAgo: 15, hour: 20, items: [{ sku: "TEMPO-01", quantity: 1 }], outcome: "delivered" },
  { customer: 3, daysAgo: 13, hour: 15, items: [{ sku: "CUSH-01", quantity: 2 }, { sku: "DOME-01", quantity: 1 }], outcome: "delivered", discount: "SAVE2000" },
  { customer: 0, daysAgo: 10, hour: 10, items: [{ sku: "MERID-01", quantity: 1 }], outcome: "delivered", delivery: "EXPRESS" },
  { customer: 2, daysAgo: 8, hour: 14, items: [{ sku: "EVERY-01", quantity: 2 }, { sku: "KEY-CRM", quantity: 1 }], outcome: "delivered" },
  // The month before.
  { customer: 1, daysAgo: 56, hour: 11, items: [{ sku: "NOVA-BLK", quantity: 1 }], outcome: "delivered" },
  { customer: 3, daysAgo: 53, hour: 16, items: [{ sku: "FLOW-01", quantity: 2 }], outcome: "delivered" },
  { customer: null, daysAgo: 50, hour: 9, items: [{ sku: "CUSH-01", quantity: 1 }, { sku: "AMBER-01", quantity: 1 }], outcome: "delivered" },
  { customer: 0, daysAgo: 47, hour: 13, items: [{ sku: "PULSE-01", quantity: 1 }], outcome: "delivered" },
  { customer: 2, daysAgo: 44, hour: 18, items: [{ sku: "KEY-MOSS", quantity: 1 }], outcome: "delivered", delivery: "EXPRESS" },
  { customer: 1, daysAgo: 41, hour: 10, items: [{ sku: "VASE-01", quantity: 1 }], outcome: "delivered" },
  { customer: null, daysAgo: 39, hour: 20, items: [{ sku: "SOLIS-01", quantity: 1 }], outcome: "abandoned" },
  { customer: 3, daysAgo: 36, hour: 12, items: [{ sku: "HALO-01", quantity: 1 }], outcome: "delivered" },
  { customer: 0, daysAgo: 33, hour: 15, items: [{ sku: "MERID-01", quantity: 1 }], outcome: "delivered" },
  { customer: 2, daysAgo: 31, hour: 9, items: [{ sku: "VOY-01", quantity: 1 }, { sku: "FLOW-01", quantity: 1 }], outcome: "delivered" },
];

export interface DemoReview {
  customer: number;
  product: string;
  rating: number;
  body: string;
}

/** Each reviewer has a delivered order above containing the product, as the store requires. */
export const DEMO_REVIEWS: DemoReview[] = [
  { customer: 0, product: "Nova Wireless Headphones", rating: 5, body: "Comfortable for long calls, and the battery easily lasts the week." },
  { customer: 1, product: "Nova Wireless Headphones", rating: 4, body: "Great sound. The case is a little bulky for a small bag." },
  { customer: 1, product: "Luma Desk Lamp", rating: 5, body: "The warm setting is perfect for late evenings at my desk." },
  { customer: 3, product: "Luma Desk Lamp", rating: 4, body: "Solid and steady. I bought a second one for the bedroom." },
  { customer: 2, product: "Voyager Backpack", rating: 5, body: "Survived a rainy commute with my laptop completely dry." },
  { customer: 3, product: "FieldWatch Pro", rating: 3, body: "Good battery, but the strap took a while to get used to." },
  { customer: 2, product: "Stone Mug Set", rating: 5, body: "Lovely glaze and a good weight. Arrived carefully packed." },
  { customer: 3, product: "Tactile 75 Mechanical Keyboard", rating: 5, body: "Quiet enough for the office and lovely to type on." },
  { customer: 0, product: "Terra Vase Trio", rating: 4, body: "They look even better in person. One is smaller than I expected." },
  { customer: 0, product: "Amber Candle Set", rating: 5, body: "A gentle scent that fills the room without being heavy." },
  { customer: 2, product: "Solis Round Sunglasses", rating: 4, body: "Light and comfortable. The case is a nice touch." },
  { customer: 2, product: "Flow Steel Bottle", rating: 5, body: "Still cold after a full day in the car." },
  { customer: 1, product: "Stride Everyday Sneakers", rating: 4, body: "True to size and comfortable from the first day." },
  { customer: 3, product: "Linen Throw Cushion", rating: 5, body: "Soft, well made and the cover washes well." },
  { customer: 0, product: "Meridian Analog Watch", rating: 5, body: "Elegant and keeps perfect time. Bought as a gift." },
  { customer: 1, product: "Atlas Card Wallet", rating: 4, body: "Slim and sturdy. Holds more than it looks like it should." },
];
