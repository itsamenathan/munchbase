import { RATING_ICON_MAP, RATING_PRESETS, repeatedIcon, type RatingDefinition } from "./rating-common";
import { ratingSentence, ratingText } from "@/lib/rating-text";
import { DollarSign, Star, Tag } from "lucide-react";

export function RatingBadge({ definition, value }: { definition: RatingDefinition; value: string }) {
  if (!ratingText(definition, value)) return null;
  if (definition.presetKey === "go_back") {
    return (
      <span className={value === "true" ? "entry-rating-badge positive" : "entry-rating-badge"}>
        {ratingText(definition, value)}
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
  return (
    <span className="entry-rating-badge">
      {RATING_ICON_MAP[icon] ?? <Tag size={14} />}
      {ratingSentence(definition, value)}
    </span>
  );
}
