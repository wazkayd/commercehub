import type { DeliveryMethod } from "@commercehub/contracts";
import type { PlaceholderShape } from "./placeholder-image";

/**
 * The fictional catalogue, customers and order history of the demo store.
 * Everything here is invented: names, addresses, phone numbers and reviews.
 */

type Rgb = readonly [number, number, number];

export interface DemoCategory {
  name: string;
  description: string;
  children: Array<{ name: string; description: string }>;
}

export interface DemoProduct {
  name: string;
  category: string;
  description: string;
  status?: "ACTIVE" | "DRAFT";
  optionName?: string;
  variants: Array<{ sku: string; optionValue?: string; price: number; compareAt?: number; stock: number }>;
  images: Array<{ alt: string; background: Rgb; accent: Rgb; shape: PlaceholderShape }>;
}

const SAND: Rgb = [240, 232, 220];
const MIST: Rgb = [226, 236, 230];
const CLOUD: Rgb = [232, 234, 240];
const BLUSH: Rgb = [242, 228, 224];

const INK: Rgb = [38, 46, 52];
const FOREST: Rgb = [13, 91, 70];
const CLAY: Rgb = [176, 96, 64];
const SLATE: Rgb = [92, 108, 128];
const HONEY: Rgb = [206, 150, 48];

export const DEMO_CATEGORIES: DemoCategory[] = [
  {
    name: "Electronics",
    description: "Audio and wearables for work, travel and everything between.",
    children: [
      { name: "Audio", description: "Headphones and earbuds." },
      { name: "Wearables", description: "Watches that keep up with you." },
    ],
  },
  {
    name: "Home & Living",
    description: "Considered pieces for the rooms you spend time in.",
    children: [
      { name: "Lighting", description: "Lamps for desks, corners and reading." },
      { name: "Kitchen", description: "Everyday tools for the kitchen table." },
    ],
  },
  { name: "Bags & Travel", description: "Carry what you need, comfortably.", children: [] },
];

/** Prices are in naira; the seed converts them to kobo. */
export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    name: "Nova Wireless Headphones",
    category: "Audio",
    description:
      "Over-ear wireless headphones with active noise cancellation and a 40-hour battery.\n\nSoft memory-foam cushions make them comfortable for long calls and long flights alike.",
    optionName: "Colour",
    variants: [
      { sku: "NOVA-BLK", optionValue: "Midnight Black", price: 89_000, compareAt: 119_000, stock: 40 },
      { sku: "NOVA-SLV", optionValue: "Silver", price: 89_000, compareAt: 119_000, stock: 26 },
      { sku: "NOVA-SND", optionValue: "Sand", price: 92_000, stock: 14 },
    ],
    images: [
      { alt: "Black over-ear headphones, front view", background: MIST, accent: INK, shape: "ring" },
      { alt: "Headphones folded flat in their case", background: SAND, accent: INK, shape: "pill" },
    ],
  },
  {
    name: "Pulse Wireless Earbuds",
    category: "Audio",
    description: "Compact earbuds with a secure fit, clear calls and a pocket-sized charging case.",
    variants: [{ sku: "PULSE-01", price: 45_000, stock: 60 }],
    images: [{ alt: "Pair of dark earbuds beside their charging case", background: CLOUD, accent: SLATE, shape: "pill" }],
  },
  {
    name: "FieldWatch Pro",
    category: "Wearables",
    description: "A rugged everyday smartwatch with a week-long battery, GPS and a bright always-on display.",
    optionName: "Size",
    variants: [
      { sku: "FW-PRO-42", optionValue: "42 mm", price: 199_000, stock: 18 },
      { sku: "FW-PRO-46", optionValue: "46 mm", price: 215_000, stock: 4 },
    ],
    images: [{ alt: "Round smartwatch with a dark strap", background: SAND, accent: INK, shape: "circle" }],
  },
  {
    name: "Luma Desk Lamp",
    category: "Lighting",
    description: "An adjustable LED desk lamp with three colour temperatures and a weighted base that stays put.",
    variants: [{ sku: "LUMA-01", price: 59_000, compareAt: 79_000, stock: 35 }],
    images: [{ alt: "Slim desk lamp with a round base", background: BLUSH, accent: FOREST, shape: "diamond" }],
  },
  {
    name: "Halo Floor Lamp",
    category: "Lighting",
    description: "A tall arc lamp that throws warm, even light across a reading chair or a sofa.",
    variants: [{ sku: "HALO-01", price: 125_000, stock: 9 }],
    images: [{ alt: "Arched floor lamp with a globe shade", background: MIST, accent: HONEY, shape: "circle" }],
  },
  {
    name: "Stone Mug Set",
    category: "Kitchen",
    description: "Four hand-glazed stoneware mugs. Dishwasher safe, and pleasantly heavy in the hand.",
    optionName: "Glaze",
    variants: [
      { sku: "MUG-OAT", optionValue: "Oat", price: 18_500, stock: 48 },
      { sku: "MUG-MOSS", optionValue: "Moss", price: 18_500, stock: 30 },
    ],
    images: [{ alt: "Four stoneware mugs stacked in pairs", background: SAND, accent: CLAY, shape: "square" }],
  },
  {
    name: "Brew Pour-Over Kettle",
    category: "Kitchen",
    description: "A gooseneck kettle with a built-in thermometer for slow, precise pouring.",
    variants: [{ sku: "BREW-01", price: 38_000, stock: 3 }],
    images: [{ alt: "Matte gooseneck kettle", background: CLOUD, accent: INK, shape: "diamond" }],
  },
  {
    name: "Voyager Backpack",
    category: "Bags & Travel",
    description: "A water-resistant 20-litre backpack with a padded laptop sleeve and hidden passport pocket.",
    optionName: "Colour",
    variants: [
      { sku: "VOY-GRA", optionValue: "Graphite", price: 69_000, stock: 22 },
      { sku: "VOY-FOR", optionValue: "Forest", price: 69_000, stock: 16 },
    ],
    images: [{ alt: "Graphite backpack, front view", background: MIST, accent: SLATE, shape: "square" }],
  },
  {
    name: "Transit Weekender",
    category: "Bags & Travel",
    description: "A roomy canvas weekend bag with leather handles and a separate shoe compartment.",
    variants: [{ sku: "TRANSIT-01", price: 98_000, stock: 0 }],
    images: [{ alt: "Canvas weekend bag with leather handles", background: SAND, accent: CLAY, shape: "pill" }],
  },
  {
    name: "Atlas Card Wallet",
    category: "Bags & Travel",
    description: "A slim leather wallet for six cards and folded notes.",
    variants: [{ sku: "ATLAS-01", price: 15_000, compareAt: 20_000, stock: 75 }],
    images: [{ alt: "Slim leather card wallet", background: BLUSH, accent: CLAY, shape: "square" }],
  },
  {
    name: "Ember Scented Candle",
    category: "Lighting",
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
}

/** Spread over the last four weeks so the Overview chart and comparisons have something to show. */
export const DEMO_ORDERS: DemoOrder[] = [
  { customer: 0, daysAgo: 27, hour: 10, items: [{ sku: "NOVA-BLK", quantity: 1 }], outcome: "delivered" },
  { customer: 1, daysAgo: 25, hour: 14, items: [{ sku: "LUMA-01", quantity: 1 }, { sku: "MUG-OAT", quantity: 2 }], outcome: "delivered" },
  { customer: 2, daysAgo: 22, hour: 9, items: [{ sku: "VOY-GRA", quantity: 1 }], outcome: "delivered", delivery: "EXPRESS" },
  { customer: null, daysAgo: 20, hour: 19, items: [{ sku: "ATLAS-01", quantity: 2 }], outcome: "delivered" },
  { customer: 3, daysAgo: 18, hour: 11, items: [{ sku: "FW-PRO-42", quantity: 1 }], outcome: "delivered" },
  { customer: 0, daysAgo: 16, hour: 16, items: [{ sku: "PULSE-01", quantity: 1 }], outcome: "declined" },
  { customer: 1, daysAgo: 14, hour: 13, items: [{ sku: "NOVA-SLV", quantity: 1 }, { sku: "ATLAS-01", quantity: 1 }], outcome: "delivered" },
  { customer: 2, daysAgo: 12, hour: 8, items: [{ sku: "MUG-MOSS", quantity: 3 }], outcome: "delivered" },
  { customer: null, daysAgo: 11, hour: 21, items: [{ sku: "HALO-01", quantity: 1 }], outcome: "abandoned" },
  { customer: 3, daysAgo: 9, hour: 12, items: [{ sku: "LUMA-01", quantity: 2 }], outcome: "delivered" },
  { customer: 0, daysAgo: 7, hour: 15, items: [{ sku: "VOY-FOR", quantity: 1 }, { sku: "PULSE-01", quantity: 1 }], outcome: "delivered", delivery: "EXPRESS" },
  { customer: 1, daysAgo: 6, hour: 10, items: [{ sku: "BREW-01", quantity: 1 }], outcome: "cancelled" },
  { customer: 2, daysAgo: 5, hour: 17, items: [{ sku: "NOVA-SND", quantity: 1 }], outcome: "shipped" },
  { customer: null, daysAgo: 4, hour: 9, items: [{ sku: "MUG-OAT", quantity: 1 }, { sku: "ATLAS-01", quantity: 1 }], outcome: "shipped" },
  { customer: 3, daysAgo: 3, hour: 14, items: [{ sku: "FW-PRO-46", quantity: 1 }], outcome: "processing" },
  { customer: 0, daysAgo: 2, hour: 11, items: [{ sku: "HALO-01", quantity: 1 }], outcome: "processing" },
  { customer: 1, daysAgo: 1, hour: 16, items: [{ sku: "PULSE-01", quantity: 2 }], outcome: "paid" },
  { customer: 2, daysAgo: 0, hour: 8, items: [{ sku: "LUMA-01", quantity: 1 }], outcome: "paid" },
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
];
