import { localDateTimeInputValue } from "@/lib/datetime";
import { editableRatings, submittedNotes, submittedRatingIds, submittedRatingValue } from "@/lib/entry-edit";
import { readLatitude, readLongitude } from "@/lib/coordinates";
import { buildNotes } from "@/lib/note-sections";
import type { SerializedFormData } from "@/lib/offline-db";
import type { AppState, Restaurant } from "@/lib/types";

const SUPPORTED_ACTIONS = new Set([
  "updateEntryAndRatings",
  "updateRestaurantMetadata",
  "attachRestaurantToList",
  "removeRestaurantFromList",
  "createCheckIn",
]);

export class UnsupportedOfflineMutationError extends Error {
  constructor(subject = "This change") {
    super(`${subject} needs a connection.`);
    this.name = "UnsupportedOfflineMutationError";
  }
}

export function supportsOfflineMutation(action: string) {
  return SUPPORTED_ACTIONS.has(action);
}

export function serializeMutationFormData(formData: FormData): SerializedFormData {
  const entries: SerializedFormData = [];
  for (const [key, value] of formData.entries()) {
    if (value instanceof File) throw new UnsupportedOfflineMutationError("Photo uploads");
    entries.push([key, value]);
  }
  return entries;
}

export function restoreMutationFormData(payload: SerializedFormData | Record<string, string>) {
  const formData = new FormData();
  const entries = Array.isArray(payload) ? payload : Object.entries(payload);
  for (const [key, value] of entries) formData.append(key, value);
  return formData;
}

function values(payload: SerializedFormData, key: string) {
  return payload.filter(([entryKey]) => entryKey === key).map(([, value]) => value);
}

function value(payload: SerializedFormData, key: string) {
  const matches = values(payload, key);
  return matches[matches.length - 1] ?? "";
}

function positiveId(payload: SerializedFormData, key: string) {
  const parsed = Number(value(payload, key));
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`Invalid ${key}.`);
  return parsed;
}

function replaceRestaurant(state: AppState, restaurant: Restaurant): AppState {
  const replace = (candidate: Restaurant) => candidate.id === restaurant.id ? restaurant : candidate;
  return {
    ...state,
    allRestaurants: state.allRestaurants.map(replace),
    restaurants: state.restaurants.map(replace),
  };
}

function updateNotesAndRatings(state: AppState, payload: SerializedFormData) {
  const restaurantId = positiveId(payload, "restaurantId");
  const restaurant = state.allRestaurants.find((entry) => entry.id === restaurantId);
  if (!restaurant) throw new Error("Restaurant not found in the offline cache.");

  const form = restoreMutationFormData(payload);
  const ratings = [...restaurant.ratings];
  for (const definitionId of submittedRatingIds(form)) {
    const definition = editableRatings(state).find((candidate) => candidate.id === definitionId);
    if (!definition) continue;
    const nextValue = submittedRatingValue(definition, form);
    const existingIndex = ratings.findIndex((rating) => rating.definitionId === definitionId);
    if (!nextValue) {
      if (existingIndex >= 0) ratings.splice(existingIndex, 1);
    } else if (existingIndex >= 0) {
      ratings[existingIndex] = { definitionId, value: nextValue };
    } else {
      ratings.push({ definitionId, value: nextValue });
    }
  }

  return replaceRestaurant(state, {
    ...restaurant,
    notes: buildNotes(restaurant.notes, submittedNotes(form)),
    ratings,
  });
}

function updateMetadata(state: AppState, payload: SerializedFormData) {
  const restaurantId = positiveId(payload, "restaurantId");
  const restaurant = state.allRestaurants.find((entry) => entry.id === restaurantId);
  if (!restaurant) throw new Error("Restaurant not found in the offline cache.");
  const name = value(payload, "name").trim();
  if (!name) throw new Error("Restaurant name is required.");
  const lat = readLatitude(value(payload, "lat"));
  const lon = readLongitude(value(payload, "lon"));
  return replaceRestaurant(state, {
    ...restaurant,
    name,
    address: value(payload, "address").trim() || null,
    lat,
    lon,
  });
}

function updateMembership(state: AppState, payload: SerializedFormData, attach: boolean) {
  const restaurantId = positiveId(payload, "restaurantId");
  const listId = positiveId(payload, "listId");
  const restaurant = state.allRestaurants.find((entry) => entry.id === restaurantId);
  const list = state.lists.find((entry) => entry.id === listId);
  if (!restaurant || !list) throw new Error("Restaurant or List not found in the offline cache.");

  const memberships = attach
    ? restaurant.memberships.some((membership) => membership.id === listId)
      ? restaurant.memberships
      : [...restaurant.memberships, { id: list.id, name: list.name }]
    : restaurant.memberships.filter((membership) => membership.id !== listId);
  const ratingGroups = attach
    ? restaurant.ratingGroups.some((group) => group.list.id === listId)
      ? restaurant.ratingGroups
      : [...restaurant.ratingGroups, {
          list: { id: list.id, name: list.name },
          definitions: state.allRatingDefinitions.filter((definition) => definition.listId === listId),
        }]
    : restaurant.ratingGroups.filter((group) => group.list.id !== listId);

  return replaceRestaurant(state, { ...restaurant, memberships, ratingGroups });
}

function temporaryCheckInId(mutationId: string) {
  let hash = 0;
  for (const character of mutationId) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return -(Math.abs(hash) + 1);
}

function createCheckIn(state: AppState, payload: SerializedFormData, mutationId: string) {
  const restaurantId = positiveId(payload, "restaurantId");
  const restaurant = state.allRestaurants.find((entry) => entry.id === restaurantId);
  if (!restaurant) throw new Error("Restaurant not found in the offline cache.");
  const id = temporaryCheckInId(mutationId);
  // The same change can be applied twice: snapshots saved by older versions already include it.
  if (restaurant.checkIns.some((candidate) => candidate.id === id)) return state;
  const checkIn = {
    id,
    authorName: state.user.name,
    visitedAt: value(payload, "visitedAt") || localDateTimeInputValue(),
    notes: null,
  };
  const checkIns = [checkIn, ...restaurant.checkIns]
    .sort((left, right) => right.visitedAt.localeCompare(left.visitedAt));
  return replaceRestaurant(state, {
    ...restaurant,
    checkIns,
    latestCheckIn: checkIns[0] ?? null,
    checkInCount: checkIns.length,
  });
}

export function applyOfflineMutation(
  state: AppState,
  action: string,
  payload: SerializedFormData,
  mutationId: string,
): AppState {
  if (!supportsOfflineMutation(action)) throw new UnsupportedOfflineMutationError();
  if (action === "updateEntryAndRatings") return updateNotesAndRatings(state, payload);
  if (action === "updateRestaurantMetadata") return updateMetadata(state, payload);
  if (action === "attachRestaurantToList") return updateMembership(state, payload, true);
  if (action === "removeRestaurantFromList") return updateMembership(state, payload, false);
  if (action === "createCheckIn") return createCheckIn(state, payload, mutationId);
  // A supported action without a branch here is a bug, not a Check-in.
  throw new UnsupportedOfflineMutationError();
}
