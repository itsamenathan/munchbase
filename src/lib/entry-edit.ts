// The notes and ratings edit, shared by the form (to send only what changed), the
// server (to detect that someone else changed a field first) and the offline copy.
// Only this file knows the field names; they are also stored in offline queues, so
// they cannot change. Each posted `note:<id>` and
// `rating:<id>` field travels with a `base:<same key>` field holding the value it
// had when editing began.
import { ratingText, returnLabels } from "@/lib/rating-text";
import { parseNotes } from "@/lib/note-sections";
import { parseRatingValues, serializeRatingValues, validateRatingValue } from "@/lib/ratings";
import type { AppState, RatingDefinition } from "@/lib/types";

const BASE_PREFIX = "base:";

export const noteField = (sectionId: number) => `note:${sectionId}`;
export const ratingField = (definitionId: number) => `rating:${definitionId}`;
export const baseField = (field: string) => BASE_PREFIX + field;

/** Every rating an edit can carry. Global ratings are kept apart from the list-level ones in AppState. */
export function editableRatings(state: Pick<AppState, "globalRatingDefinitions" | "allRatingDefinitions">) {
  return [...state.globalRatingDefinitions, ...state.allRatingDefinitions];
}

/**
 * A field whose stored value no longer matches what the editor started from.
 * `label` and `display` are ready to show, since the offline sync banner has no
 * rating definitions or note sections to look them up in.
 */
export type EditConflict = { key: string; current: string; label: string; display: string };

export type EditBase = {
  notes: Record<number, string>;
  ratings: Record<number, string>;
};

export function snapshotEditBase(source: {
  notes: string | null;
  ratings: Array<{ definitionId: number; value: string }>;
}): EditBase {
  const notes: Record<number, string> = {};
  for (const [id, value] of Object.entries(parseNotes(source.notes))) notes[Number(id)] = value.trim();
  const ratings: Record<number, string> = {};
  for (const rating of source.ratings) ratings[rating.definitionId] = rating.value;
  return { notes, ratings };
}

/** The rating value a form would store for `submitted` entries, in a form safe to compare. */
export function normalizeSubmittedRating(
  definition: Pick<RatingDefinition, "type" | "options">,
  submitted: string[],
) {
  if (definition.type === "multi") {
    const selected = new Set(submitted.filter(Boolean));
    return serializeRatingValues(definition.options.filter((option) => selected.has(option)));
  }
  return submitted[submitted.length - 1] ?? "";
}

/** Whether two stored values for one rating mean the same thing. */
export function sameRatingValue(definition: Pick<RatingDefinition, "type" | "options">, a: string, b: string) {
  if (definition.type !== "multi") return a === b;
  const normalize = (value: string) =>
    serializeRatingValues(definition.options.filter((option) => new Set(parseRatingValues(definition, value)).has(option)));
  return normalize(a) === normalize(b);
}

export function sameNoteValue(a: string, b: string) {
  return a.trim() === b.trim();
}

const PLAIN_RATING: Pick<RatingDefinition, "type" | "options"> = { type: "choice", options: [] };

function formString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function fieldKeys(formData: FormData, prefix: "note:" | "rating:") {
  return [...new Set([...formData.keys()].filter((key) => key.startsWith(prefix)))];
}

function fieldIds(formData: FormData, prefix: "note:" | "rating:") {
  return fieldKeys(formData, prefix).map((key) => Number(key.slice(prefix.length))).filter(Number.isInteger);
}

/** The submitted notes, keyed by section id. */
export function submittedNotes(formData: FormData) {
  const notes: Record<number, string> = {};
  for (const id of fieldIds(formData, "note:")) notes[id] = formString(formData, noteField(id)).trim();
  return notes;
}

/** The ids of the ratings in this edit. */
export function submittedRatingIds(formData: FormData) {
  return fieldIds(formData, "rating:");
}

function submittedEntries(formData: FormData, definitionId: number) {
  return formData.getAll(ratingField(definitionId)).filter((entry): entry is string => typeof entry === "string");
}

/** The value to store for a submitted rating, or "" to clear it. Throws when the rating does not allow it. */
export function submittedRatingValue(definition: RatingDefinition, formData: FormData) {
  // A `multi` field posts one entry per ticked checkbox; every other type
  // posts a single entry (an empty one when the input is cleared).
  const submitted = submittedEntries(formData, definition.id);
  return validateRatingValue(definition, definition.type === "multi"
    ? serializeRatingValues(submitted.filter(Boolean))
    : submitted[submitted.length - 1] ?? "");
}

/** True when the stored note is neither what the editor started from nor what they are saving. Without a base it is not checked. */
export function noteConflicts(formData: FormData, sectionId: number, current: string) {
  const key = noteField(sectionId);
  return formData.has(baseField(key)) &&
    !sameNoteValue(current, formString(formData, baseField(key))) &&
    !sameNoteValue(current, formString(formData, key));
}

/** `noteConflicts` for a rating. */
export function ratingConflicts(formData: FormData, definition: RatingDefinition, current: string) {
  const baseKey = baseField(ratingField(definition.id));
  return formData.has(baseKey) &&
    !sameRatingValue(definition, current, formString(formData, baseKey)) &&
    !sameRatingValue(definition, current, normalizeSubmittedRating(definition, submittedEntries(formData, definition.id)));
}

/**
 * Drops every field that still has the value it started with, along with its
 * base entry, so a save only carries what the person actually changed. Fields
 * with no base entry are left alone. Returns the same FormData.
 */
export function pruneUnchangedFields(formData: FormData, definitions: RatingDefinition[]) {
  for (const key of fieldKeys(formData, "note:")) {
    const baseKey = BASE_PREFIX + key;
    if (!formData.has(baseKey)) continue;
    if (sameNoteValue(formString(formData, key), formString(formData, baseKey))) {
      formData.delete(key);
      formData.delete(baseKey);
    }
  }
  for (const key of fieldKeys(formData, "rating:")) {
    const baseKey = BASE_PREFIX + key;
    if (!formData.has(baseKey)) continue;
    // Without the definition the value can only be compared as plain text, which is still safe for choices and scales.
    const definition = definitions.find((candidate) => candidate.id === Number(key.slice("rating:".length))) ?? PLAIN_RATING;
    const submitted = normalizeSubmittedRating(
      definition,
      formData.getAll(key).filter((entry): entry is string => typeof entry === "string"),
    );
    if (sameRatingValue(definition, submitted, formString(formData, baseKey))) {
      formData.delete(key);
      formData.delete(baseKey);
    }
  }
  return formData;
}

/** True when a pruned save still carries any note or rating to write. */
export function hasEntryChanges(formData: FormData) {
  return fieldKeys(formData, "note:").length > 0 || fieldKeys(formData, "rating:").length > 0;
}

/** The rating values currently selected in the form, keyed by definition id. */
export function ratingValuesFromForm(formData: FormData, definitions: RatingDefinition[]) {
  const values: Record<number, string> = {};
  for (const key of fieldKeys(formData, "rating:")) {
    const definition = definitions.find((candidate) => candidate.id === Number(key.slice("rating:".length))) ?? PLAIN_RATING;
    values[Number(key.slice("rating:".length))] = normalizeSubmittedRating(
      definition,
      formData.getAll(key).filter((entry): entry is string => typeof entry === "string"),
    );
  }
  return values;
}

/** Plain-text label for a conflicting value, for the conflict message. */
export function describeConflictValue(definition: RatingDefinition | null, current: string) {
  if (!definition) return current.trim() || "empty";
  return ratingText(definition, current) || (definition.presetKey === "go_back" ? returnLabels.unrated : "empty");
}

/** Both editors advance the base. Only "Use their version" replaces draft values. */
export function resolveEditConflict(fields: EditConflict[], choice: "keep" | "discard") {
  const base: EditBase = { notes: {}, ratings: {} };
  const replacements: EditBase = { notes: {}, ratings: {} };
  for (const { key, current } of fields) {
    const [kind, rawId] = key.split(":");
    const id = Number(rawId);
    if (kind === "note") {
      base.notes[id] = current.trim();
      if (choice === "discard") replacements.notes[id] = current;
    } else if (kind === "rating") {
      base.ratings[id] = current;
      if (choice === "discard") replacements.ratings[id] = current;
    }
  }
  return { base, replacements };
}

/** A queued edit is already pruned. Omit accepted fields so a later change cannot overwrite them. */
export function resolveQueuedEdit(form: FormData, fields: EditConflict[], choice: "keep" | "discard") {
  const { base, replacements } = resolveEditConflict(fields, choice);
  for (const kind of ["note", "rating"] as const) {
    const section = kind === "note" ? "notes" : "ratings";
    for (const [id, value] of Object.entries(base[section])) {
      const key = kind + ":" + id;
      if (Object.hasOwn(replacements[section], id)) {
        form.delete(key);
        form.delete(BASE_PREFIX + key);
      } else {
        form.set(BASE_PREFIX + key, value);
      }
    }
  }
  return form;
}
