// What a rating says in words. Every place that shows one (badges, Map popups,
// filters, conflict messages) reads it here, so they cannot disagree; the markup
// around the words stays with each of them.
import { parseRatingValues } from "@/lib/ratings";
import type { RatingDefinition } from "@/lib/types";

const returnTitle = "Return visit";
export const returnLabels = {
  true: "Would return",
  false: "Wouldn’t return",
  unrated: "Not rated",
};

export function returnRating(value?: string) {
  return value === "true" || value === "false" ? value : "unrated";
}

/** The name people see for a rating. The `go_back` preset is stored under an older name. */
export function ratingTitle(definition: { presetKey?: string | null; name: string }) {
  return definition.presetKey === "go_back" ? returnTitle : definition.name;
}

type DescribedRating = Pick<RatingDefinition, "type" | "presetKey">;

/** A stored value in words, or "" when nothing is rated. */
export function ratingText(definition: DescribedRating, value: string | undefined) {
  if (!value?.trim()) return "";
  if (definition.type === "boolean") {
    if (definition.presetKey === "go_back") return value === "true" || value === "false" ? returnLabels[value] : "";
    return value === "true" ? "Yes" : "No";
  }
  return parseRatingValues(definition, value).join(", ");
}

/** "Name: value", except for Return visit, whose value already says what it is about. */
export function ratingSentence(definition: DescribedRating & { name: string }, value: string) {
  const text = ratingText(definition, value);
  return definition.presetKey === "go_back" ? text : `${ratingTitle(definition)}: ${text}`;
}
