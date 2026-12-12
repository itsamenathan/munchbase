"use client";

import "leaflet/dist/leaflet.css";
import { useToast } from "@/hooks/use-toast";
import { returnLabels, returnRating } from "@/lib/return-rating";
import L from "leaflet";
import Link from "next/link";
import { tabHref } from "@/lib/routes";
import { useEffect, useRef, useState } from "react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import { Crosshair, Star, DollarSign } from "lucide-react";
import { formatShortDateTime } from "@/lib/datetime";
import { readCachedLocation, writeCachedLocation } from "@/lib/location-cache";
import type { RatingDefinition, Restaurant } from "@/lib/types";

const ICON_OPTIONS = { iconSize: [28, 28] as [number, number], iconAnchor: [14, 28] as [number, number], popupAnchor: [0, -26] as [number, number] };
const PIN_HTML = '<span aria-hidden="true"></span>';

const plainIcon = L.divIcon({ ...ICON_OPTIONS, className: "restaurant-marker", html: PIN_HTML });
const goBackIcon = L.divIcon({ ...ICON_OPTIONS, className: "restaurant-marker go-back", html: PIN_HTML });
const noGoIcon = L.divIcon({ ...ICON_OPTIONS, className: "restaurant-marker no-go", html: PIN_HTML });
const locationIcon = L.divIcon({ ...ICON_OPTIONS, className: "location-marker", html: '<span aria-hidden="true"></span>', iconAnchor: [14, 14] });

// Survives tab switches (unmount/remount) within the same session.
let savedMapState: { center: [number, number]; zoom: number } | null = null;

function markerIcon(goBackDefinitionId: number | null, ratings: Restaurant["ratings"]): L.DivIcon {
  if (goBackDefinitionId === null) return plainIcon;
  const value = ratings.find((r) => r.definitionId === goBackDefinitionId)?.value;
  return { true: goBackIcon, false: noGoIcon, unrated: plainIcon }[returnRating(value)];
}

// Keep viewport updates local. Re-rendering every marker on moveend can
// reposition an open popup, which pans the map and fires moveend again.
function MapResults({ map, points, showLegend, hasRestaurants, activeListId, onClearFilters }: {
  map: L.Map;
  points: L.LatLngTuple[];
  showLegend: boolean;
  hasRestaurants: boolean;
  activeListId: number | null;
  onClearFilters?: () => void;
}) {
  const [bounds, setBounds] = useState(() => map.getBounds());
  useEffect(() => {
    const save = () => {
      const c = map.getCenter();
      savedMapState = { center: [c.lat, c.lng], zoom: map.getZoom() };
      setBounds(map.getBounds());
    };
    map.on("moveend", save);
    return () => { map.off("moveend", save); };
  }, [map]);

  if (points.some((point) => bounds.contains(point))) {
    return showLegend ? (
      <ul className="map-legend" aria-label="Pin colors">
        <li><span className="map-legend-dot go-back" aria-hidden="true" />{returnLabels.true}</li>
        <li><span className="map-legend-dot no-go" aria-hidden="true" />{returnLabels.false}</li>
        <li><span className="map-legend-dot" aria-hidden="true" />{returnLabels.unrated}</li>
      </ul>
    ) : null;
  }

  return (
    <div className="map-result-status" role="status">
      {points.length ? (
        <>
          No pins in view
          <button type="button" onClick={() => map.fitBounds(points, { padding: [32, 64], maxZoom: 16 })}>
            Show results
          </button>
        </>
      ) : !hasRestaurants && onClearFilters ? (
        <>
          No matches
          <button type="button" onClick={onClearFilters}>Clear filters</button>
        </>
      ) : (
        <>
          {hasRestaurants ? "No saved locations" : "No restaurants yet"}
          <Link href={tabHref("explore", activeListId)}>Explore</Link>
        </>
      )}
    </div>
  );
}

function MapLocation() {
  const map = useMap();
  const { show } = useToast();
  const [locating, setLocating] = useState(false);

  const [position, setPosition] = useState<[number, number] | null>(null);
  // A permission prompt or the Retry toast can outlive this Map.
  const mounted = useRef(false);
  const recenter = () => {
    if (!mounted.current) return;
    const cached = readCachedLocation();
    if (cached) {
      setPosition([cached.lat, cached.lon]);
      map.setView([cached.lat, cached.lon], Math.max(map.getZoom(), 14));
      return;
    }
    if (!navigator.geolocation) {
      show({ tone: "error", message: "Location is unavailable. Search for a restaurant instead." });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!mounted.current) return;
        const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        writeCachedLocation(coords[0], coords[1]);
        setPosition(coords);
        map.setView(coords, 14);
        setLocating(false);
      },
      (error) => {
        if (!mounted.current) return;
        setLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          show({ tone: "error", durationMs: 7000, message: "Location is off. Enable it in site settings or search for a restaurant." });
        } else {
          show({ tone: "error", message: "Couldn’t find your location.", actionLabel: "Retry", onAction: recenter });
        }
      },
      { maximumAge: 5 * 60 * 1000, timeout: 15000 },
    );
  };

  useEffect(() => {
    mounted.current = true;
    // Show cached position immediately — no GPS wait on repeat visits. This has to
    // run in an effect rather than a lazy useState initializer: localStorage is
    // unavailable during SSR, so seeding at render would mismatch on hydration.
    const cached = readCachedLocation();
    if (cached) {
      const pos: [number, number] = [cached.lat, cached.lon];
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPosition(pos);
      if (!savedMapState) map.setView(pos, 14);
    }

    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        if (!mounted.current) return;
        const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        writeCachedLocation(coords[0], coords[1]);
        setPosition(coords);
        // Fly only if the map hasn't been manually panned and there was no cache
        // to fly to already; otherwise just update the dot in place.
        if (!savedMapState && !cached) map.setView(coords, 14);
      },
      () => {},
      { maximumAge: 5 * 60 * 1000, timeout: 15000 },
    );
    return () => { mounted.current = false; };
  }, [map]);

  return (
    <>
      {position && (
        <Marker position={position} icon={locationIcon}>
          <Popup>You are here</Popup>
        </Marker>
      )}
      <button type="button" className="map-locate-button" onClick={recenter} aria-label="Center map on my location" disabled={locating}>
        <Crosshair size={16} />
        <span>{locating ? "Locating…" : "My location"}</span>
      </button>
    </>
  );
}

function RestaurantPopup({
  restaurant,
  globalRatingDefinitions,
  onSelect,
}: {
  restaurant: Restaurant;
  globalRatingDefinitions: RatingDefinition[];
  onSelect: () => void;
}) {
  const ratings = globalRatingDefinitions
    .filter((d) => d.active && d.presetKey !== "go_back")
    .flatMap((d) => {
      const value = restaurant.ratings.find((r) => r.definitionId === d.id)?.value;
      return value ? [{ definition: d, value }] : [];
    });

  return (
    <div className="map-popup">
      <button type="button" className="map-popup-title" onClick={onSelect}>
        {restaurant.name}
      </button>
      {ratings.length > 0 && (
        <div className="map-popup-ratings">
          {ratings.map(({ definition, value }) => {
            if (definition.presetKey === "stars") {
              const num = Number(value);
              return (
                <span key={definition.id} className="map-popup-stars" aria-label={`${num} stars`}>
                  {Array.from({ length: num }, (_, i) => (
                    <Star key={i} size={13} fill="currentColor" strokeWidth={1.5} />
                  ))}
                </span>
              );
            }
            if (definition.presetKey === "price") {
              return (
                <span key={definition.id} className="map-popup-badge" aria-label={`Price: ${value}`}>
                  {Array.from({ length: value.length }, (_, i) => <DollarSign key={i} size={12} strokeWidth={2} />)}
                </span>
              );
            }
            const displayValue = value === "true" ? "Yes" : value === "false" ? "No" : value;
            return (
              <span key={definition.id} className="map-popup-badge">{definition.name}: {displayValue}</span>
            );
          })}
        </div>
      )}
      <div className="map-popup-footer">
        <span>{restaurant.latestCheckIn ? formatShortDateTime(restaurant.latestCheckIn.visitedAt) : "No visits yet"}</span>
        <a href={googleMapsUrl(restaurant)} target="_blank" rel="noreferrer">Maps ↗</a>
      </div>
    </div>
  );
}

export default function MapView({
  restaurants,
  activeListId,
  onClearFilters,
  globalRatingDefinitions,
  goBackDefinitionId,
  onSelectRestaurant,
}: {
  restaurants: Restaurant[];
  activeListId: number | null;
  onClearFilters?: () => void;
  globalRatingDefinitions: RatingDefinition[];
  goBackDefinitionId: number | null;
  onSelectRestaurant: (id: number) => void;
}) {
  const withCoords = restaurants.filter((r) => r.lat !== null && r.lon !== null);
  const [map, setMap] = useState<L.Map | null>(null);
  const defaultCenter: [number, number] = withCoords[0] ? [withCoords[0].lat!, withCoords[0].lon!] : [39.5, -98.35];
  const defaultZoom = withCoords[0] ? 12 : 4;

  const initialCenter = savedMapState?.center ?? defaultCenter;
  const initialZoom = savedMapState?.zoom ?? defaultZoom;

  return (
    <div className="map-shell">
      {map && (
        <MapResults
          map={map}
          points={withCoords.map((r) => [r.lat!, r.lon!])}
          showLegend={goBackDefinitionId !== null}
          hasRestaurants={restaurants.length > 0}
          activeListId={activeListId}
          onClearFilters={onClearFilters}
        />
      )}
      <MapContainer ref={setMap} center={initialCenter} zoom={initialZoom} className="map">
        <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url={process.env.NEXT_PUBLIC_TILE_URL ?? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"}
      />
        <MapLocation />
        {withCoords.map((restaurant) => (
        <Marker
          key={restaurant.id}
          position={[restaurant.lat!, restaurant.lon!]}
          icon={markerIcon(goBackDefinitionId, restaurant.ratings)}
        >
          <Popup>
            <RestaurantPopup
              restaurant={restaurant}
              globalRatingDefinitions={globalRatingDefinitions}
              onSelect={() => onSelectRestaurant(restaurant.id)}
            />
          </Popup>
        </Marker>
        ))}
      </MapContainer>
    </div>
  );
}

function googleMapsUrl(restaurant: Restaurant) {
  const query = [restaurant.name, restaurant.address].filter(Boolean).join(" ");
  return restaurant.googleMapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
