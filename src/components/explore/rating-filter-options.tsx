import { returnLabels } from "@/lib/return-rating";
import { hasOptions } from "@/lib/ratings";
import type { RatingDefinition } from "@/lib/types";

/** <option> set for the Explore rating filter, shaped by the definition type. */
export function RatingFilterOptions({ definition }: { definition?: RatingDefinition }) {
  if (!definition) return null;
  if (definition.type === "boolean") {
    const labels = definition.presetKey === "go_back" ? returnLabels : { true: "Yes", false: "No" };
    return (
      <>
        <option value="true">{labels.true}</option>
        <option value="false">{labels.false}</option>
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
