export const returnTitle = "Return visit";
export const returnLabels = {
  true: "Would return",
  false: "Wouldn’t return",
  unrated: "Not rated",
};

export function returnRating(value?: string) {
  return value === "true" || value === "false" ? value : "unrated";
}
