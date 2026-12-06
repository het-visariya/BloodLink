import React, { Suspense, useState } from "react";
import ErrorState from "@/components/ui/ErrorState";

/**
 * MapView wrapper. Props: pins, selectedId, onPinClick, height.
 * Implemented with Leaflet + OpenStreetMap tiles. If it fails to load, we show
 * an ErrorState; the parent screen keeps the list usable.
 *
 * Easy to swap for Google Maps later: just replace this component's render.
 */

const PIN_COLORS = {
  teal: "#3F8A8C",
  amber: "#E0A030",
  rose: "#C95F74",
};

function Inner({ pins, selectedId, onPinClick, height = 320 }) {
  const { MapContainer, TileLayer, CircleMarker, Tooltip } = require("react-leaflet");

  const first = pins?.[0];
  const center = first ? [first.lat, first.lng] : [19.076, 72.8777];

  return (
    <div style={{ height }} className="rounded-[12px] overflow-hidden border border-[var(--bl-border)]">
      <MapContainer
        center={center}
        zoom={12}
        scrollWheelZoom={false}
        style={{ height: "100%", width: "100%" }}
        attributionControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {(pins || []).map((p) => {
          const color = PIN_COLORS[p.color] || PIN_COLORS.teal;
          const isSelected = p.id === selectedId;
          return (
            <CircleMarker
              key={p.id}
              center={[p.lat, p.lng]}
              radius={isSelected ? 12 : 9}
              pathOptions={{
                color,
                fillColor: color,
                fillOpacity: isSelected ? 0.95 : 0.8,
                weight: isSelected ? 3 : 2,
              }}
              eventHandlers={{
                click: () => onPinClick?.(p.id),
              }}
            >
              <Tooltip direction="top" offset={[0, -6]} opacity={1}>
                {p.rankNumber ? `#${p.rankNumber} ` : ""}
                {p.label}
              </Tooltip>
            </CircleMarker>
          );
        })}
      </MapContainer>
    </div>
  );
}

export default function MapView(props) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <ErrorState message="We could not load the map." onRetry={() => setFailed(false)} />;
  }

  try {
    return (
      <div>
        <ErrorBoundary onFail={() => setFailed(true)}>
          <Suspense fallback={<div style={{ height: props.height || 320 }} className="bl-skeleton rounded-[12px]" />}>
            <Inner {...props} />
          </Suspense>
        </ErrorBoundary>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px] text-[var(--bl-text-secondary)]">
          <LegendDot color="#3F8A8C" label="Healthy stock" />
          <LegendDot color="#E0A030" label="Low or expiring" />
          <LegendDot color="#C95F74" label="Shortage" />
        </div>
      </div>
    );
  } catch (e) {
    return <ErrorState message="We could not load the map." onRetry={() => setFailed(false)} />;
  }
}

function LegendDot({ color, label }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="h-2.5 w-2.5 rounded-full inline-block"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onFail?.();
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}
