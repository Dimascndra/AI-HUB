import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowsOutSimple,
  Crosshair,
  MapPin,
  MapTrifold,
  NavigationArrow,
  WarningCircle,
  WifiSlash,
} from '@phosphor-icons/react';
import { Button } from './Button';
import { Badge } from './Card';
import { FormField, TextInput } from './FormControls';

export type LocationStatus = 'online' | 'transit' | 'offline';
export type MapTileStyle = 'standard' | 'satellite' | 'topo' | 'street';

export interface MapLocationItem {
  id: string;
  name: string;
  city: string;
  address: string;
  category: string;
  lat: number;
  lng: number;
  status: LocationStatus;
  radiusMeters?: number;
  updatedAt: string;
}

const MAP_TILE_LAYERS: Record<
  MapTileStyle,
  { label: string; url: string; attribution: string; maxZoom: number }
> = {
  standard: {
    label: 'Standar',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satelit',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri World Imagery',
    maxZoom: 18,
  },
  topo: {
    label: 'Topografi',
    url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution:
      'Map data: &copy; OpenStreetMap | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
    maxZoom: 17,
  },
  street: {
    label: 'Jalan',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri World Street Map',
    maxZoom: 18,
  },
};

const MAP_TILE_OPTIONS: { id: MapTileStyle; label: string }[] = [
  { id: 'standard', label: 'Standar' },
  { id: 'satellite', label: 'Satelit' },
  { id: 'topo', label: 'Topografi' },
  { id: 'street', label: 'Jalan' },
];

const STATUS_META: Record<
  LocationStatus,
  { label: string; color: string; bg: string }
> = {
  online: { label: 'Aktif / Online', color: '#047857', bg: '#e6f6ef' },
  transit: { label: 'Dalam Perjalanan', color: '#b45309', bg: '#fef5e7' },
  offline: { label: 'Gangguan / Offline', color: '#b91c1c', bg: '#fdecec' },
};

function createPinIcon(color: string, active = false): L.DivIcon {
  const size = active ? 32 : 26;
  const ring = active
    ? `<span style="position:absolute;inset:-6px;border-radius:9999px;background:${color};opacity:0.22;"></span>`
    : '';
  return L.divIcon({
    className: 'kit-leaflet-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2 + 4)],
    html: `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
      ${ring}
      <div style="width:${size - 6}px;height:${size - 6}px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;box-shadow:0 4px 12px rgba(15,23,42,0.32);"></div>
    </div>`,
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

interface LocationMonitoringMapProps {
  locations: MapLocationItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  showGeofence?: boolean;
  heightClass?: string;
}

export function LocationMonitoringMap({
  locations,
  selectedId,
  onSelect,
  showGeofence = true,
  heightClass = 'h-[480px]',
}: LocationMonitoringMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [mapType, setMapType] = useState<MapTileStyle>('standard');
  const [tileFailed, setTileFailed] = useState(false);

  const selectedLocation =
    locations.find((item) => item.id === selectedId) ?? locations[0] ?? null;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [-6.8361, 108.2278],
      zoom: 9,
      zoomControl: true,
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerGroupRef.current = null;
      markersRef.current.clear();
    };
  }, []);

  // Swap tile layer whenever mapType changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    setTileFailed(false);

    const cfg = MAP_TILE_LAYERS[mapType];
    const tile = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    });
    tile.on('tileerror', () => setTileFailed(true));
    tile.on('load', () => setTileFailed(false));
    tile.addTo(map);
    tileRef.current = tile;
  }, [mapType]);

  // Render markers and geofence circles
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;

    group.clearLayers();
    markersRef.current.clear();

    for (const loc of locations) {
      const meta = STATUS_META[loc.status];
      const isSelected = loc.id === selectedId;
      const marker = L.marker([loc.lat, loc.lng], {
        icon: createPinIcon(meta.color, isSelected),
      });

      const gmapsUrl = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
      const popupHtml = `
        <div style="min-width:210px;font-family:'Plus Jakarta Sans',sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <strong style="font-size:13px;line-height:1.3;">${escapeHtml(loc.name)}</strong>
          </div>
          <span style="display:inline-block;padding:2px 8px;border-radius:9999px;font-size:10px;font-weight:600;background:${meta.bg};color:${meta.color};margin-bottom:6px;">
            ${meta.label}
          </span>
          <p style="margin:0 0 6px;font-size:11.5px;opacity:0.8;line-height:1.4;">${escapeHtml(loc.address)}</p>
          <div style="font-family:'IBM Plex Mono',monospace;font-size:10.5px;opacity:0.75;margin-bottom:8px;">
            ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}${loc.radiusMeters ? ` | Radius ${loc.radiusMeters} m` : ''}
          </div>
          <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:600;color:var(--accent-ink);text-decoration:none;">
            Buka di Google Maps &rarr;
          </a>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('click', () => onSelect(loc.id));
      marker.addTo(group);
      markersRef.current.set(loc.id, marker);

      if (showGeofence && loc.radiusMeters && loc.radiusMeters > 0) {
        L.circle([loc.lat, loc.lng], {
          radius: loc.radiusMeters,
          color: meta.color,
          weight: isSelected ? 2 : 1,
          fillColor: meta.color,
          fillOpacity: isSelected ? 0.16 : 0.08,
        }).addTo(group);
      }
    }
  }, [locations, selectedId, showGeofence, onSelect]);

  // Fly to selected marker and open popup
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const loc = locations.find((item) => item.id === selectedId);
    if (!loc) return;

    map.flyTo([loc.lat, loc.lng], 13, { duration: 0.7 });
    const marker = markersRef.current.get(loc.id);
    if (marker) {
      window.setTimeout(() => {
        marker.openPopup();
      }, 320);
    }
  }, [selectedId, locations]);

  const handleResetZoom = () => {
    const map = mapRef.current;
    if (!map || locations.length === 0) return;
    const bounds = L.latLngBounds(locations.map((l) => [l.lat, l.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 12 });
  };

  return (
    <div
      className="kit-map-shell relative overflow-hidden"
      data-map-type={mapType}
      style={{ borderRadius: 'var(--radius-md)' }}
    >
      <div ref={containerRef} className={`z-0 w-full ${heightClass}`} />

      {/* Floating Map Type Switcher & Reset Zoom */}
      <div className="pointer-events-none absolute top-3 right-3 z-[400] flex flex-wrap items-center justify-end gap-2">
        <div
          className="pointer-events-auto inline-flex items-center gap-0.5 p-1"
          role="group"
          aria-label="Pilih tipe peta"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-surface)',
            boxShadow: 'var(--card-shadow)',
          }}
        >
          {MAP_TILE_OPTIONS.map((opt) => {
            const active = mapType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapType(opt.id)}
                className="min-h-7 px-2.5 text-[11px] font-semibold transition-colors"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleResetZoom}
          className="pointer-events-auto flex min-h-9 items-center gap-1.5 px-3 text-xs font-semibold transition-colors"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--ink-primary)',
            boxShadow: 'var(--card-shadow)',
          }}
        >
          <ArrowsOutSimple size={14} weight="regular" />
          <span>Reset Zoom</span>
        </button>
      </div>

      {/* Offline / Tile Error Graceful Fallback Overlay */}
      {tileFailed && selectedLocation && (
        <div
          className="absolute right-3 bottom-3 left-3 z-[400] flex flex-wrap items-center justify-between gap-3 p-3.5"
          style={{
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-surface)',
            boxShadow: 'var(--shadow-overlay)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <WifiSlash size={18} weight="regular" style={{ color: 'var(--status-warn)' }} />
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                Tile peta gagal dimuat (mode offline / jaringan terbatas)
              </p>
              <p className="font-mono-num mt-0.5 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                {selectedLocation.name}: {selectedLocation.lat.toFixed(4)}, {selectedLocation.lng.toFixed(4)}
              </p>
            </div>
          </div>
          <a
            href={`https://www.google.com/maps?q=${selectedLocation.lat},${selectedLocation.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold underline"
            style={{ color: 'var(--accent-ink)' }}
          >
            Buka di Google Maps
          </a>
        </div>
      )}
    </div>
  );
}

interface LocationPickerProps {
  lat: number;
  lng: number;
  radiusMeters?: number;
  onChange: (coords: { lat: number; lng: number; address?: string }) => void;
}

export function LocationPicker({
  lat,
  lng,
  radiusMeters = 250,
  onChange,
}: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);

  const [mapType, setMapType] = useState<MapTileStyle>('standard');
  const [latInput, setLatInput] = useState(lat.toFixed(6));
  const [lngInput, setLngInput] = useState(lng.toFixed(6));
  const [address, setAddress] = useState<string>('');
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [tileFailed, setTileFailed] = useState(false);

  const reverseGeocode = async (nextLat: number, nextLng: number) => {
    setGeocoding(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${nextLat}&lon=${nextLng}&accept-language=id`
      );
      if (!res.ok) throw new Error('Gagal mengambil alamat');
      const data = (await res.json()) as { display_name?: string };
      const resolved = data.display_name ?? '';
      setAddress(resolved);
      onChange({ lat: nextLat, lng: nextLng, address: resolved });
    } catch {
      setAddress('');
      onChange({ lat: nextLat, lng: nextLng });
    } finally {
      setGeocoding(false);
    }
  };

  // Keep input text synchronized with props
  useEffect(() => {
    setLatInput(lat.toFixed(6));
    setLngInput(lng.toFixed(6));
  }, [lat, lng]);

  // Initialize Picker Map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 14,
      zoomControl: true,
    });

    const marker = L.marker([lat, lng], {
      draggable: true,
      icon: createPinIcon('#1d4ed8', true),
    }).addTo(map);

    const circle = L.circle([lat, lng], {
      radius: radiusMeters,
      color: '#1d4ed8',
      weight: 1.5,
      fillColor: '#1d4ed8',
      fillOpacity: 0.14,
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      setGeoError(null);
      onChange({ lat: pos.lat, lng: pos.lng });
      void reverseGeocode(pos.lat, pos.lng);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      setGeoError(null);
      onChange({ lat: e.latlng.lat, lng: e.latlng.lng });
      void reverseGeocode(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap picker tile layer whenever mapType changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    setTileFailed(false);

    const cfg = MAP_TILE_LAYERS[mapType];
    const tile = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    });
    tile.on('tileerror', () => setTileFailed(true));
    tile.on('load', () => setTileFailed(false));
    tile.addTo(map);
    tileRef.current = tile;
  }, [mapType]);

  // Update marker, circle, and pan when coords or radius change
  useEffect(() => {
    markerRef.current?.setLatLng([lat, lng]);
    circleRef.current?.setLatLng([lat, lng]);
    circleRef.current?.setRadius(radiusMeters);
    mapRef.current?.panTo([lat, lng], { animate: true });
  }, [lat, lng, radiusMeters]);

  const handleUseMyLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError('Browser Anda tidak mendukung Geolocation API. Silakan klik atau geser pin secara manual pada peta.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const nextLat = position.coords.latitude;
        const nextLng = position.coords.longitude;
        setAccuracy(Math.round(position.coords.accuracy));
        onChange({ lat: nextLat, lng: nextLng });
        mapRef.current?.flyTo([nextLat, nextLng], 15, { duration: 0.7 });
        void reverseGeocode(nextLat, nextLng);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            'Izin akses lokasi ditolak oleh browser. Aktifkan izin Lokasi melalui ikon gembok di bilah alamat browser, atau klik langsung pada peta untuk memilih titik secara manual.'
          );
        } else if (err.code === err.TIMEOUT) {
          setGeoError(
            'Permintaan GPS melebihi batas waktu. Coba lagi di area dengan sinyal lebih baik atau pilih titik secara manual di peta.'
          );
        } else {
          setGeoError(
            'Lokasi perangkat tidak tersedia saat ini. Anda tetap dapat mengklik atau menggeser pin pada peta secara manual.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const applyManualCoords = () => {
    const parsedLat = Number.parseFloat(latInput);
    const parsedLng = Number.parseFloat(lngInput);
    if (
      Number.isNaN(parsedLat) ||
      Number.isNaN(parsedLng) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      setGeoError('Koordinat tidak valid. Latitude harus antara -90 s.d. 90 dan Longitude antara -180 s.d. 180.');
      return;
    }
    setGeoError(null);
    onChange({ lat: parsedLat, lng: parsedLng });
    mapRef.current?.flyTo([parsedLat, parsedLng], 15, { duration: 0.6 });
    void reverseGeocode(parsedLat, parsedLng);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            loading={locating}
            onClick={handleUseMyLocation}
          >
            <Crosshair size={15} weight="regular" />
            <span>Gunakan Lokasi Saya</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            loading={geocoding}
            onClick={() => void reverseGeocode(lat, lng)}
          >
            <NavigationArrow size={15} weight="regular" />
            <span>Reverse Geocode</span>
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {accuracy !== null && (
            <Badge tone="success">Akurasi GPS ±{accuracy} m</Badge>
          )}
          <a
            href={`https://www.google.com/maps?q=${lat},${lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold underline"
            style={{ color: 'var(--accent-ink)' }}
          >
            Buka di Google Maps
          </a>
        </div>
      </div>

      {geoError && (
        <div
          className="flex items-start gap-2.5 p-3.5 text-xs"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--status-warn-soft)',
            color: 'var(--status-warn)',
          }}
        >
          <WarningCircle size={18} weight="regular" className="mt-0.5 shrink-0" />
          <p className="leading-relaxed">{geoError}</p>
        </div>
      )}

      <div
        className="kit-map-shell relative overflow-hidden"
        data-map-type={mapType}
        style={{ borderRadius: 'var(--radius-md)' }}
      >
        <div ref={containerRef} className="z-0 h-[320px] w-full" />

        {/* Map Type Switcher on Picker */}
        <div className="pointer-events-none absolute top-3 right-3 z-[400]">
          <div
            className="pointer-events-auto inline-flex items-center gap-0.5 p-1"
            role="group"
            aria-label="Pilih tipe peta"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--bg-surface)',
              boxShadow: 'var(--card-shadow)',
            }}
          >
            {MAP_TILE_OPTIONS.map((opt) => {
              const active = mapType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMapType(opt.id)}
                  className="min-h-7 px-2.5 text-[11px] font-semibold transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
        {tileFailed && (
          <div
            className="absolute right-3 bottom-3 left-3 z-[400] flex items-center justify-between gap-3 p-3 text-xs"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--bg-surface)',
              boxShadow: 'var(--shadow-overlay)',
            }}
          >
            <span className="flex items-center gap-2" style={{ color: 'var(--ink-primary)' }}>
              <WifiSlash size={16} weight="regular" style={{ color: 'var(--status-warn)' }} />
              Mode offline: <code className="font-mono-num">{lat.toFixed(5)}, {lng.toFixed(5)}</code>
            </span>
            <a
              href={`https://www.google.com/maps?q=${lat},${lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline"
              style={{ color: 'var(--accent-ink)' }}
            >
              Google Maps
            </a>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FormField label="Latitude" id="geo-lat">
          <TextInput
            id="geo-lat"
            value={latInput}
            onChange={(e) => setLatInput(e.target.value)}
            onBlur={applyManualCoords}
            placeholder="-6.836100"
          />
        </FormField>
        <FormField label="Longitude" id="geo-lng">
          <TextInput
            id="geo-lng"
            value={lngInput}
            onChange={(e) => setLngInput(e.target.value)}
            onBlur={applyManualCoords}
            placeholder="108.227800"
          />
        </FormField>
        <div className="flex items-end">
          <Button variant="outline" className="w-full" onClick={applyManualCoords}>
            <MapPin size={15} weight="regular" />
            <span>Terapkan Koordinat</span>
          </Button>
        </div>
      </div>

      <div
        className="flex items-start gap-2.5 p-3.5 text-xs"
        style={{
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'var(--bg-subtle)',
          color: 'var(--ink-secondary)',
        }}
      >
        <MapTrifold size={16} weight="regular" className="mt-0.5 shrink-0" style={{ color: 'var(--accent-ink)' }} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold" style={{ color: 'var(--ink-primary)' }}>
            Hasil Reverse Geocoding (OpenStreetMap Nominatim)
          </p>
          <p className="mt-0.5 leading-relaxed">
            {geocoding
              ? 'Mencari nama jalan, kecamatan, dan kota...'
              : address || 'Klik peta, geser pin, atau tekan Reverse Geocode untuk menampilkan alamat otomatis.'}
          </p>
        </div>
      </div>
    </div>
  );
}
