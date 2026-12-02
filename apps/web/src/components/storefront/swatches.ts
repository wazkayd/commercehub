/**
 * Colour names the storefront can draw as a swatch. Matching is by word, so "Midnight Black"
 * and "Matte Black" both resolve. Anything not listed falls back to a text button, which is
 * always correct: a swatch is only shown when every version of a product has a known colour.
 */
const COLOURS: Array<[RegExp, string]> = [
  [/\bblack\b|\bmidnight\b|\bonyx\b/, "#1f2630"],
  [/\bgraphite\b|\bcharcoal\b|\bslate\b/, "#4b5563"],
  [/\bgr[ae]y\b|\bsilver\b/, "#c5cad1"],
  [/\bwhite\b|\bpearl\b|\bivory\b/, "#f4f2ec"],
  [/\bcream\b|\boat\b|\bnatural\b|\blinen\b/, "#e8dcc3"],
  [/\bsand\b|\bbeige\b/, "#d8c7a8"],
  [/\btan\b|\bcamel\b|\bcaramel\b/, "#b98454"],
  [/\bbrown\b|\bwalnut\b|\bchocolate\b/, "#6b4a35"],
  [/\bmoss\b|\bolive\b|\bsage\b/, "#77866a"],
  [/\bforest\b|\bgreen\b/, "#1f5c45"],
  [/\bnavy\b/, "#1f2f4f"],
  [/\bblue\b|\bocean\b/, "#3f6fa8"],
  [/\bberry\b|\bburgundy\b|\bmaroon\b/, "#8a2846"],
  [/\bred\b/, "#c2413a"],
  [/\bpink\b|\bblush\b/, "#e9b7bd"],
  [/\borange\b|\bterracotta\b/, "#d0723c"],
  [/\byellow\b|\bsunflower\b|\bhoney\b/, "#e0a82e"],
];

export function swatchColour(optionValue: string | null): string | null {
  if (!optionValue) return null;
  const name = optionValue.toLowerCase();
  return COLOURS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
