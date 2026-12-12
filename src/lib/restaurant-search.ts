// Fold Latin accents without stripping meaningful marks in other scripts.
function normalize(value: string) {
  return value.toLowerCase().normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC").replace(/[^\p{L}\p{N}\p{M}]/gu, "");
}

function tokens(text: string) {
  return text.split(/\s+/).map(normalize).filter(Boolean);
}

export function restaurantSearch(query: string) {
  const words = tokens(query);
  const needle = words.join("");
  return (text: string) => {
    if (!needle) return true;
    const fields = tokens(text);
    return fields.join("").includes(needle) ||
      words.every((word) => fields.some((field) => field.includes(word)));
  };
}
