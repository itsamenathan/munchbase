import { RATING_ICON_MAP, RATING_PRESETS, repeatedIcon, type RatingDefinition } from "./rating-common";
import { parseRatingValues } from "@/lib/ratings";
import { returnLabels, returnRating } from "@/lib/return-rating";
import { DollarSign, Star, Tag } from "lucide-react";

export function RatingBadge({ definition, value }: { definition: RatingDefinition; value: string }) {
  if (definition.presetKey === "go_back") {
    const rating = returnRating(value);
    if (rating === "unrated") return null;
    return (
      <span className={rating === "true" ? "entry-rating-badge positive" : "entry-rating-badge"}>
        {returnLabels[rating]}
      </span>
    );
  }
  if (definition.presetKey === "price") {
    return (
      <span className="entry-rating-badge price icon-badge" aria-label={`Price: ${value.length} dollar signs`} title={`Price: ${value}`}>
        {repeatedIcon(DollarSign, value.length, 13)}
      </span>
    );
  }
  if (definition.presetKey === "stars") {
    return (
      <span className="entry-rating-badge stars icon-badge" aria-label={`${value} stars`} title={`${value} stars`}>
        {repeatedIcon(Star, Number(value), 13, true)}
      </span>
    );
  }

  const presetIcon = definition.presetKey ? RATING_PRESETS.find((p) => p.key === definition.presetKey)?.icon : null;
  const icon = (presetIcon ?? definition.icon) || "tag";
  const displayValue = definition.type === "multi"
    ? parseRatingValues(definition, value).join(", ")
    : value === "true" ? "Yes" : value === "false" ? "No" : value;
  if (definition.type === "multi" && !displayValue) return null;
  return (
    <span className="entry-rating-badge">
      {RATING_ICON_MAP[icon] ?? <Tag size={14} />}
      {definition.name}: {displayValue}
    </span>
  );
}
