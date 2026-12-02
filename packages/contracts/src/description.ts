/**
 * Product descriptions are plain text with two light conventions:
 *
 * - the first paragraph is the summary, shown on product cards and under the product name;
 * - lines starting with "- " are key features, shown as a list on the product page.
 *
 * Nothing is interpreted as markup, so a description can never inject HTML.
 */
export interface ParsedDescription {
  summary: string;
  /** Paragraphs after the summary. */
  paragraphs: string[];
  features: string[];
}

const FEATURE_LINE = /^\s*[-•]\s+(.+)$/;

export function parseDescription(text: string): ParsedDescription {
  const features: string[] = [];
  const prose: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const feature = FEATURE_LINE.exec(line);
    if (feature) features.push(feature[1]!.trim());
    else prose.push(line);
  }
  const paragraphs = prose
    .join("\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const [summary = "", ...rest] = paragraphs;
  return { summary, paragraphs: rest, features };
}

/** The summary cut at a word boundary for places with little room. */
export function shortSummary(text: string, maxLength = 90): string {
  const { summary } = parseDescription(text);
  if (summary.length <= maxLength) return summary;
  const cut = summary.slice(0, maxLength + 1);
  const end = cut.lastIndexOf(" ");
  return `${cut.slice(0, end > 40 ? end : maxLength).replace(/[.,;:\s]+$/, "")}…`;
}
