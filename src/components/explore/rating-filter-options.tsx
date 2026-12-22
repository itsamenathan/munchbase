import { ratingText } from "@/lib/rating-text";
import { hasOptions } from "@/lib/ratings";
import type { RatingDefinition } from "@/lib/types";

/** <option> set for the Explore rating filter, shaped by the definition type. */
export function RatingFilterOptions({ definition }: { definition?: RatingDefinition }) {
  if (!definition) return null;
  if (definition.type === "boolean") {
    return (
      <>
        <option value="true">{ratingText(definition, "true")}</option>
        <option value="false">{ratingText(definition, "false")}</option>
      </>
    );
  }
  if (hasOptions(definition.type)) {
    return definition.options.map((o) => (<option key={o} value={o}>{o}</option>));
  }
  const options = [];
  for (let v = definition.min ?? 1; v <= (definition.max ?? 5); v += 1) {
    options.push(<option key={v} value={v}>{v}</option>);
  }
  return options;
}
