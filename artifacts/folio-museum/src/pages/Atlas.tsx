import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { MapContainer, TileLayer, CircleMarker, GeoJSON, Marker, useMap } from "react-leaflet";
import { divIcon, latLngBounds } from "leaflet";
import { ArrowUpRight, BookOpen, ChevronDown, Compass, ExternalLink, LocateFixed, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import {
  getGetAtlasAvailabilityQueryKey, getGetPublishedContentItemQueryKey, getListPublishedContentQueryKey, getSearchPlacesQueryKey,
  useGetAtlasAvailability, useGetPublishedContentItem, useListPublishedContent, useSearchPlaces,
} from "@workspace/api-client-react";
import type { AtlasAvailability, ContentItem, PlaceSearchResult } from "@workspace/api-client-react";
import "leaflet/dist/leaflet.css";
import "./atlas.css";
import "./atlas-enhancements.css";

type AtlasData = {
  category?: string; dateType?: string; datePrecision?: string; startYear?: number; endYear?: number;
  placeName?: string; placeType?: string; latitude?: number; longitude?: number; context?: string;
  sources?: { label?: string; url?: string }[]; relatedItems?: { id: string; relation?: string }[];
  historicalName?: string; territoryName?: string; geojsonPath?: string; source?: string; editorNote?: string;
  details?: Record<string, string | number | boolean>;
};
const categories = [
  ["all", "Всё"], ["event", "События"], ["literature", "Литература"], ["painting", "Живопись"],
  ["sculpture", "Скульптура"], ["architecture", "Архитектура"], ["music", "Музыка"],
  ["science", "Наука"], ["invention", "Изобретения"], ["person", "Личности"], ["other", "Другое"],
] as const;
const categoryNames: Record<string, string> = Object.fromEntries(categories.slice(1).map(([key, value]) => [key, value]));
const dateTypeNames: Record<string, string> = {
  creation: "создание", publication: "публикация", discovery: "открытие",
  event: "событие", construction: "строительство", period: "период", other: "дата",
};
const detailFieldNames: Record<string, string> = {
  participants: "Участники", causes: "Причины", consequences: "Последствия",
  author: "Автор", movement: "Направление", publicationYear: "Год публикации",
  artist: "Художник", technique: "Техника", style: "Стиль", collection: "Коллекция",
  material: "Материал", architect: "Архитектор", function: "Назначение",
  composer: "Композитор", genre: "Жанр", work: "Произведение",
  researcher: "Исследователь", field: "Область", significance: "Значение",
  inventor: "Изобретатель", role: "Роль / профессия", birthYear: "Год рождения",
  deathYear: "Год смерти", note: "Дополнительные сведения",
};
const categoryColors: Record<string, string> = {
  event: "#7b68b8", literature: "#9a7254", painting: "#b97858", sculpture: "#6c7f91",
  architecture: "#748b57", music: "#9b6c9d", science: "#558b91", invention: "#ac8b43",
  person: "#8a735e", other: "#7b8178",
};
const mapTileUrl = import.meta.env.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const yearText = (year?: number) => year === undefined ? "" : year <= 0 ? `${1 - year} до н. э.` : `${year}`;
const decadeBounds = (year: number): [number, number] => year > 0
  ? [Math.floor((year - 1) / 10) * 10 + 1, Math.floor((year - 1) / 10) * 10 + 10]
  : [Math.ceil(year / 10) * 10 - 9, Math.ceil(year / 10) * 10];
const centuryBounds = (year: number): [number, number] => year > 0
  ? [Math.floor((year - 1) / 100) * 100 + 1, Math.floor((year - 1) / 100) * 100 + 100]
  : [Math.ceil(year / 100) * 100 - 99, Math.ceil(year / 100) * 100];
const pathFor = (path: string) => path.startsWith("http") ? path : `/api/storage${path}`;
const isPosition = (value: unknown): value is number[] => Array.isArray(value)
  && value.length >= 2
  && value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
  && value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90;
const isLinearRing = (value: unknown): boolean => {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isPosition)) return false;
  const first = value[0] as number[], last = value[value.length - 1] as number[];
  return first.length === last.length && first.every((coordinate, index) => coordinate === last[index]);
};
const isPolygonCoordinates = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(isLinearRing);
const isMultiPolygonCoordinates = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(isPolygonCoordinates);
const isBoundaryGeoJSON = (value: unknown): value is GeoJSON.GeoJsonObject => {
  if (!value || typeof value !== "object") return false;
  const item = value as { type?: unknown; coordinates?: unknown; geometry?: unknown; features?: unknown; geometries?: unknown };
  if (item.type === "Polygon") return isPolygonCoordinates(item.coordinates);
  if (item.type === "MultiPolygon") return isMultiPolygonCoordinates(item.coordinates);
  if (item.type === "Feature") return isBoundaryGeoJSON(item.geometry);
  if (item.type === "FeatureCollection") {
    return Array.isArray(item.features) && item.features.length > 0 && item.features.length <= 1000
      && item.features.every((feature) => feature && typeof feature === "object" && isBoundaryGeoJSON((feature as { geometry?: unknown }).geometry));
  }
  if (item.type === "GeometryCollection") {
    return Array.isArray(item.geometries) && item.geometries.length > 0 && item.geometries.length <= 1000
      && item.geometries.every(isBoundaryGeoJSON);
  }
  return false;
};
const itemCoordinates = (item?: ContentItem | null): [number, number] | null => {
  if (!item || typeof item.data.latitude !== "number" || typeof item.data.longitude !== "number") return null;
  const { latitude, longitude } = item.data;
  return Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
    ? [latitude, longitude] : null;
};

function MapActions({ onPick }: { onPick?: (lat: number, lng: number) => void }) {
  const map = useMap();
  useEffect(() => { map.invalidateSize(); }, [map]);
  return <div className="atlas-map-float">
    <button type="button" aria-label="Показать весь мир" title="Показать весь мир" onClick={() => map.fitWorld({ padding: [24, 24] })}><Compass size={16} /></button>
    {onPick && <span className="atlas-pick-hint">Нажмите на карту, чтобы выбрать место</span>}
  </div>;
}
function MapViewport({ selected, searchPoint }: { selected?: ContentItem | null; searchPoint: PlaceSearchResult | null }) {
  const map = useMap();
  useEffect(() => {
    const point = searchPoint
      ? [searchPoint.latitude, searchPoint.longitude] as [number, number]
      : itemCoordinates(selected);
    if (point) map.flyTo(point, Math.max(map.getZoom(), 6), { duration: .55 });
  }, [map, selected, searchPoint]);
  return searchPoint ? <CircleMarker center={[searchPoint.latitude, searchPoint.longitude]} radius={7} pathOptions={{ color: "#6a4db8", fillColor: "#9579e2", fillOpacity: .95, weight: 2 }} /> : null;
}
function Boundaries({ items, onError, onLoading }: {
  items: ContentItem[]; onError: (failed: boolean) => void; onLoading: (loading: boolean) => void;
}) {
  const [features, setFeatures] = useState<{ id: string; data: GeoJSON.GeoJsonObject }[]>([]);
  useEffect(() => {
    let live = true;
    const boundaries = items.filter((item) => item.kind === "atlas_boundary" && typeof item.data.geojsonPath === "string");
    setFeatures([]);
    onError(false);
    onLoading(boundaries.length > 0);
    let failed = false;
    Promise.all(boundaries.map(async (item) => {
      try {
        const response = await fetch(pathFor(item.data.geojsonPath as string));
        if (!response.ok) { failed = true; return null; }
        const json = await response.json();
        if (!isBoundaryGeoJSON(json)) { failed = true; return null; }
        return { id: item.id, data: json };
      } catch { failed = true; return null; }
    })).then((results) => {
      if (!live) return;
      setFeatures(results.filter((item): item is { id: string; data: GeoJSON.GeoJsonObject } => !!item));
      onError(failed);
      onLoading(false);
    });
    return () => { live = false; };
  }, [items, onError, onLoading]);
  return <>{features.map((feature) => <GeoJSON key={feature.id} data={feature.data} style={{ color: "#8068c8", weight: 2, fillColor: "#a995e6", fillOpacity: 0.18 }} />)}</>;
}
function AtlasMarkers({ items, selectedId, onSelect }: { items: ContentItem[]; selectedId?: string; onSelect: (item: ContentItem) => void }) {
  const map = useMap();
  const [groups, setGroups] = useState<Array<{ id: string; center: [number, number]; items: ContentItem[] }>>([]);
  useEffect(() => {
    const recalculate = () => {
      const zoom = map.getZoom();
      const clustered = new Map<string, ContentItem[]>();
      for (const item of items) {
        const point = itemCoordinates(item);
        if (!point) continue;
        const projected = map.project(point, zoom);
        const key = zoom >= 9 ? `item:${item.id}` : `${Math.floor(projected.x / 64)}:${Math.floor(projected.y / 64)}`;
        const group = clustered.get(key) ?? [];
        group.push(item);
        clustered.set(key, group);
      }
      setGroups([...clustered.entries()].map(([id, members]) => ({
        id,
        items: members,
        center: [
          members.reduce((sum, item) => sum + Number(item.data.latitude), 0) / members.length,
          members.reduce((sum, item) => sum + Number(item.data.longitude), 0) / members.length,
        ],
      })));
    };
    recalculate();
    map.on("moveend zoomend resize", recalculate);
    return () => { map.off("moveend zoomend resize", recalculate); };
  }, [items, map]);

  return <>{groups.map((group) => {
    if (group.items.length > 1) {
      const icon = divIcon({
        className: "atlas-cluster-icon",
        html: `<span>${group.items.length}</span>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      });
      return <Marker key={group.id} position={group.center} icon={icon} eventHandlers={{
        click: () => map.fitBounds(latLngBounds(group.items.map((item) => itemCoordinates(item)!)), { padding: [30, 30], maxZoom: Math.min(17, map.getZoom() + 3) }),
      }} />;
    }
    const item = group.items[0];
    const color = categoryColors[String(item.data.category || "other")] || categoryColors.other;
    return <CircleMarker key={item.id} center={group.center} radius={selectedId === item.id ? 9 : 6} pathOptions={{ color: selectedId === item.id ? "#6a4db8" : color, fillColor: selectedId === item.id ? "#9579e2" : color, fillOpacity: .92, weight: 2 }} eventHandlers={{ click: () => onSelect(item) }} />;
  })}</>;
}
function AtlasMap({ items, selectedId, selected, searchPoint, onSelect, onBoundaryError, onBoundaryLoading }: {
  items: ContentItem[]; selectedId?: string; selected: ContentItem | null; searchPoint: PlaceSearchResult | null;
  onSelect: (item: ContentItem) => void; onBoundaryError: (failed: boolean) => void; onBoundaryLoading: (loading: boolean) => void;
}) {
  return <div className="atlas-map-shell">
    <MapContainer className="atlas-map" center={[25, 8]} zoom={2} minZoom={2} maxZoom={17} scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url={mapTileUrl} />
      <MapActions />
      <MapViewport selected={selected} searchPoint={searchPoint} />
      <Boundaries items={items} onError={onBoundaryError} onLoading={onBoundaryLoading} />
      <AtlasMarkers items={items.filter((item) => item.kind === "atlas_item" && itemCoordinates(item))} selectedId={selectedId} onSelect={onSelect} />
    </MapContainer>
  </div>;
}

export default function Atlas() {
  const [location, setLocation] = useLocation();
  const [category, setCategory] = useState("all");
  const [selected, setSelected] = useState<ContentItem | null>(null);
  const [relatedId, setRelatedId] = useState(() => new URLSearchParams(window.location.search).get("item") || "");
  const [placeText, setPlaceText] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  const [searchPoint, setSearchPoint] = useState<PlaceSearchResult | null>(null);
  const [boundaryLoadError, setBoundaryLoadError] = useState(false);
  const [boundaryLoading, setBoundaryLoading] = useState(false);
  const [timeScale, setTimeScale] = useState<"year" | "decade" | "century" | "era">("year");
  const [yearInput, setYearInput] = useState("");
  const [yearError, setYearError] = useState("");
  const [fromYear, setFromYear] = useState<number | undefined>();
  const [toYear, setToYear] = useState<number | undefined>();
  const [selectedEraId, setSelectedEraId] = useState("");
  const availability = useGetAtlasAvailability({ query: { queryKey: getGetAtlasAvailabilityQueryKey() } });
  const timeline = availability.data as AtlasAvailability | undefined;
  const sortedYears = useMemo(() => [...(timeline?.years ?? [])].sort((a, b) => a - b), [timeline?.years]);
  const eraOptions = timeline?.eras ?? [];
  const decadeOptions = useMemo(() => {
    const unique = new Map<string, { start: number; end: number }>();
    sortedYears.forEach((year) => { const [start, end] = decadeBounds(year); unique.set(`${start}:${end}`, { start, end }); });
    return [...unique.values()].sort((a, b) => a.start - b.start);
  }, [sortedYears]);
  const centuryOptions = useMemo(() => {
    const unique = new Map<string, { start: number; end: number }>();
    sortedYears.forEach((year) => { const [start, end] = centuryBounds(year); unique.set(`${start}:${end}`, { start, end }); });
    return [...unique.values()].sort((a, b) => a.start - b.start);
  }, [sortedYears]);
  useEffect(() => {
    if (sortedYears.length && fromYear === undefined && toYear === undefined) {
      const latest = sortedYears[sortedYears.length - 1];
      setFromYear(latest);
      setToYear(latest);
      setYearInput(String(latest));
    }
  }, [sortedYears, fromYear, toYear]);
  const hasPeriod = fromYear !== undefined && toYear !== undefined;
  const periodParams = hasPeriod
    ? { atlasFromYear: Math.min(fromYear!, toYear!), atlasToYear: Math.max(fromYear!, toYear!) }
    : {};
  const itemParams = useMemo(() => ({ kind: "atlas_item" as const, ...periodParams }), [fromYear, toYear]);
  const itemQuery = useListPublishedContent(itemParams, { query: { queryKey: getListPublishedContentQueryKey(itemParams), enabled: !availability.isLoading && !availability.isError } });
  const boundaryParams = useMemo(() => ({ kind: "atlas_boundary" as const, ...periodParams }), [fromYear, toYear]);
  const boundaryQuery = useListPublishedContent(boundaryParams, { query: { queryKey: getListPublishedContentQueryKey(boundaryParams), enabled: hasPeriod && !availability.isLoading && !availability.isError } });
  const placeParams = { q: placeQuery.trim().length >= 2 ? placeQuery.trim() : "__" };
  const places = useSearchPlaces(placeParams, { query: { queryKey: getSearchPlacesQueryKey(placeParams), enabled: placeQuery.trim().length >= 2 } });
  const resultItems = useMemo(() => (itemQuery.data ?? []).filter((item) => category === "all" || item.data.category === category), [itemQuery.data, category]);
  const shownOnMap = useMemo(() => resultItems.filter((item) => itemCoordinates(item)), [resultItems]);
  const mapItems = useMemo(() => [...shownOnMap, ...(boundaryQuery.data ?? [])], [shownOnMap, boundaryQuery.data]);
  const selectedDetail = useGetPublishedContentItem(relatedId, { query: { queryKey: getGetPublishedContentItemQueryKey(relatedId), enabled: !!relatedId } });
  const detail = selectedDetail.data ?? selected;
  const noYears = !availability.isLoading && !availability.isError && sortedYears.length === 0;

  useEffect(() => {
    if (!relatedId || !selectedDetail.data) return;
    const target = selectedDetail.data;
    setSelected(target);
    const data = target.data as AtlasData;
    if (typeof data.startYear === "number") {
      const end = typeof data.endYear === "number" ? data.endYear : data.startYear;
      setFromYear(data.startYear);
      setToYear(end);
      setYearInput(String(data.startYear));
    }
    setRelatedId("");
    setLocation("/atlas");
  }, [relatedId, selectedDetail.data, setLocation]);
  useEffect(() => {
    if (!selected || relatedId || itemQuery.isLoading || itemQuery.isFetching) return;
    if (!resultItems.some((item) => item.id === selected.id)) setSelected(null);
  }, [resultItems, selected, relatedId, itemQuery.isLoading, itemQuery.isFetching]);

  const applyYear = () => {
    const year = Number(yearInput.trim());
    if (!yearInput.trim() || !Number.isInteger(year) || year < -100000 || year > 10000) {
      setYearError("Введите целый год от −100000 до 10000.");
      return;
    }
    setYearError("");
    setTimeScale("year");
    setFromYear(year);
    setToYear(year);
  };
  const choosePlace = (place: PlaceSearchResult) => { setSearchPoint(place); setPlaceText(place.name); setPlaceQuery(""); };
  const selectItem = (item: ContentItem) => { setSelected(item); setRelatedId(""); if (location.includes("?item=")) setLocation("/atlas"); };
  const selectRange = (start: number, end: number, scale: "year" | "decade" | "century" | "era") => {
    setTimeScale(scale);
    setFromYear(start);
    setToYear(end);
    setYearInput(String(start));
    setYearError("");
  };
  const submitPlaceSearch = () => {
    const query = placeText.trim();
    if (query.length >= 2) {
      setPlaceQuery(query);
      setSearchPoint(null);
    }
  };

  return <main className="atlas-page">
    <header className="atlas-header">
      <div className="atlas-kicker"><span className="atlas-kicker-mark"><Compass size={16} /></span> Folio Museum <span className="atlas-kicker-divider">/</span> Atlas</div>
      <div className="atlas-intro">
        <div><p className="eyebrow">Культурная карта мира</p><h1>Места помнят.</h1><p className="atlas-lede">Проверенные редакцией истории искусства, открытий и людей — привязанные ко времени и месту.</p></div>
        <div className="atlas-editorial-note"><span>01 — 02</span><p>Исследуйте культурную историю<br />через географию и время.</p></div>
      </div>
      <section className="atlas-controls" aria-label="Фильтры карты">
        <div className="atlas-place-search">
          <Search size={17} />
          <input value={placeText} onChange={(e) => { setPlaceText(e.target.value); setPlaceQuery(""); setSearchPoint(null); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitPlaceSearch(); } }} placeholder="Найти место" aria-label="Найти место" autoComplete="off" data-testid="input-atlas-place" />
          <button type="button" onClick={submitPlaceSearch} aria-label="Искать место" data-testid="button-atlas-search">Найти</button>
          {placeText && <button type="button" onClick={() => { setPlaceText(""); setPlaceQuery(""); setSearchPoint(null); }} aria-label="Очистить поиск"><X size={15} /></button>}
          {placeQuery.length >= 2 && <div className="atlas-place-results">{places.isLoading ? <span>Ищем места…</span> : places.isError ? <span>Не удалось найти места. <button type="button" onClick={() => void places.refetch()}>Повторить</button></span> : places.data?.length ? places.data.map((place, i) => <button type="button" key={`${place.name}-${i}`} onClick={() => choosePlace(place)}><MapPin size={14} /><span>{place.name}</span>{place.category && <small>{place.category}</small>}</button>) : <span>Места не найдены</span>}</div>}
        </div>
        <div className="atlas-year-control">
          <span className="atlas-control-label">Период</span>
          {availability.isLoading ? <span className="atlas-control-loading">Загружаем доступность…</span> : availability.isError ? <button className="atlas-inline-retry" onClick={() => void availability.refetch()}>Не удалось загрузить годы · Повторить</button> : <>
            <select aria-label="Масштаб времени" value={timeScale} onChange={(e) => setTimeScale(e.target.value as typeof timeScale)} data-testid="select-atlas-timescale">
              <option value="year">Год</option><option value="decade">Десятилетие</option><option value="century">Столетие</option><option value="era">Эпоха</option>
            </select>
            {timeScale === "year" && <div className="atlas-period-entry">
              <input aria-label="Год" type="number" min={-100000} max={10000} value={yearInput} onChange={(e) => { setYearInput(e.target.value); setYearError(""); }} onKeyDown={(e) => { if (e.key === "Enter") applyYear(); }} placeholder={noYears ? "Год" : "Выберите год"} data-testid="input-atlas-year" />
              <button type="button" onClick={applyYear} data-testid="button-atlas-year">Показать</button>
            </div>}
            {timeScale === "decade" && <select aria-label="Десятилетие" value={decadeOptions.find((option) => option.start === fromYear && option.end === toYear)?.start ?? ""} onChange={(e) => { const value = decadeOptions.find((option) => option.start === Number(e.target.value)); if (value) selectRange(value.start, value.end, "decade"); }} data-testid="select-atlas-decade">
              <option value="">Выберите опубликованное десятилетие</option>{decadeOptions.map((option) => <option key={`${option.start}:${option.end}`} value={option.start}>{yearText(option.start)} — {yearText(option.end)}</option>)}
            </select>}
            {timeScale === "century" && <select aria-label="Столетие" value={centuryOptions.find((option) => option.start === fromYear && option.end === toYear)?.start ?? ""} onChange={(e) => { const value = centuryOptions.find((option) => option.start === Number(e.target.value)); if (value) selectRange(value.start, value.end, "century"); }} data-testid="select-atlas-century">
              <option value="">Выберите опубликованное столетие</option>{centuryOptions.map((option) => <option key={`${option.start}:${option.end}`} value={option.start}>{yearText(option.start)} — {yearText(option.end)}</option>)}
            </select>}
            {timeScale === "era" && <select aria-label="Историческая эпоха" value={selectedEraId} onChange={(e) => { const era = eraOptions.find((item) => item.id === e.target.value); setSelectedEraId(e.target.value); if (era) selectRange(era.startYear, era.endYear, "era"); }} data-testid="select-atlas-era">
              <option value="">Выберите опубликованную эпоху</option>{eraOptions.map((era) => <option key={era.id} value={era.id}>{era.title} · {yearText(era.startYear)} — {yearText(era.endYear)}</option>)}
            </select>}
            {yearError && <span className="atlas-year-error" role="alert">{yearError}</span>}
            <small className="atlas-year-hint">Доступные интервалы основаны на опубликованных материалах. Для дат до н. э. вводите отрицательный год; 0 = 1 год до н. э.</small>
          </>}
        </div>
        <span className="atlas-filter-icon"><SlidersHorizontal size={15} /> Фильтры</span>
      </section>
      {sortedYears.length > 0 && <div className="atlas-timeline" aria-label="Годы опубликованных материалов">
        <span>Опубликованные годы</span>{sortedYears.map((year) => <button type="button" key={year} className={fromYear === year && toYear === year ? "is-active" : ""} onClick={() => selectRange(year, year, "year")} data-testid={`atlas-year-${year}`}>{yearText(year)}</button>)}
      </div>}
      {!!eraOptions.length && <div className="atlas-era-shortcuts" aria-label="Опубликованные эпохи">
        <span>Эпохи</span>{eraOptions.map((era) => <button type="button" key={era.id} onClick={() => { setSelectedEraId(era.id); selectRange(era.startYear, era.endYear, "era"); }} data-testid={`atlas-era-${era.id}`}>{era.title}</button>)}
      </div>}
    </header>
    <section className="atlas-layout">
      <div className="atlas-map-card">
        <div className="atlas-map-heading"><div><span className="atlas-live-dot" /> Редакционная карта <small>2D · OpenStreetMap</small></div><span>{shownOnMap.length} {shownOnMap.length === 1 ? "место" : "мест"}</span></div>
        <AtlasMap items={mapItems} selectedId={detail?.id} selected={detail} searchPoint={searchPoint} onSelect={selectItem} onBoundaryError={setBoundaryLoadError} onBoundaryLoading={setBoundaryLoading} />
        {boundaryLoading && <div className="atlas-boundary-error" role="status">Загружаем исторические границы…</div>}
        {boundaryLoadError && <div className="atlas-boundary-error" role="alert">Некоторые GeoJSON-границы не удалось загрузить или проверить.</div>}
        {searchPoint && <div className="atlas-search-pin"><MapPin size={14} />{searchPoint.name}</div>}
        <div className="atlas-map-credit">Карта © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · Поиск мест — OpenStreetMap Nominatim · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Сообщить об ошибке карты</a></div>
        {!!boundaryQuery.data?.length && <div className="atlas-boundary-legend" aria-label="Опубликованные исторические границы">
          <strong>Исторические границы в выбранном периоде</strong>
          {boundaryQuery.data.map((boundary) => {
            const data = boundary.data as AtlasData;
            const sourceLinks = (data.sources || []).filter((source) => source.url);
            return <div className="atlas-boundary-row" key={boundary.id} data-testid={`atlas-boundary-${boundary.id}`}>
              <span><b>{data.historicalName || data.territoryName || boundary.title}</b><small>{data.territoryName && data.territoryName !== data.historicalName ? data.territoryName : ""}{typeof data.startYear === "number" ? ` · ${yearText(data.startYear)}${typeof data.endYear === "number" ? ` — ${yearText(data.endYear)}` : " · окончание не указано"}` : ""}</small></span>
              {sourceLinks.map((source, index) => <a key={`${source.url}-${index}`} href={source.url} target="_blank" rel="noreferrer" aria-label={`Источник: ${source.label || source.url}`}><ExternalLink size={13} /></a>)}
            </div>;
          })}
        </div>}
      </div>
      <aside className="atlas-side">
        <div className="atlas-side-top"><div><p className="eyebrow">Архив по месту и времени</p><h2>На карте</h2></div><span className="atlas-count">{resultItems.length}</span></div>
        <div className="atlas-categories" aria-label="Категории">{categories.map(([key, label]) => <button key={key} className={category === key ? "is-active" : ""} onClick={() => setCategory(key)} data-testid={`filter-atlas-${key}`}>{label}</button>)}</div>
        <div className="atlas-list-meta"><span>{resultItems.length} материала</span><span>только опубликованное</span></div>
        {availability.isError || itemQuery.isError || boundaryQuery.isError
          ? <div className="atlas-state atlas-error"><h3>Не удалось загрузить атлас</h3><p>Проверьте соединение и попробуйте снова.</p><button onClick={() => { void itemQuery.refetch(); void boundaryQuery.refetch(); void availability.refetch(); }}>Повторить загрузку</button></div>
          : itemQuery.isLoading || boundaryQuery.isLoading ? <div className="atlas-list-skeleton">{[0,1,2].map((n) => <div key={n}><i /><span /><small /></div>)}</div>
          : resultItems.length ? <div className="atlas-item-list">{resultItems.map((item) => {
            const data = item.data as AtlasData;
            return <button className={`atlas-item-row ${selected?.id === item.id || relatedId === item.id ? "is-selected" : ""}`} key={item.id} onClick={() => selectItem(item)} data-testid={`atlas-item-${item.id}`}>
              <span className="atlas-item-marker" style={{ color: categoryColors[data.category || "other"] || categoryColors.other }}><MapPin size={15} /></span><span className="atlas-item-copy"><small>{categoryNames[data.category || ""] || "Материал"}{data.placeName ? ` · ${data.placeName}` : ""}</small><b>{item.title}</b><span>{data.startYear !== undefined ? `${yearText(data.startYear)}${data.endYear !== undefined && data.endYear !== data.startYear ? ` — ${yearText(data.endYear)}` : ""}` : "Дата не указана"}{data.datePrecision && data.datePrecision !== "exact" ? ` · ${data.datePrecision === "approximate" ? "приблизительно" : data.datePrecision === "century" ? "век / период" : data.datePrecision === "decade" ? "десятилетие" : "диапазон"}` : ""}</span></span><ArrowUpRight size={16} /></button>;
          })}</div> : <div className="atlas-state"><span className="atlas-state-icon"><Compass size={21} /></span><h3>{noYears ? "Атлас пополняется" : "Здесь пока тихо"}</h3><p>{noYears ? "Опубликованные редакцией временные периоды появятся здесь. Можно ввести год вручную." : "В этой категории и выбранном периоде пока нет опубликованных материалов."}</p></div>}
        {relatedId && selectedDetail.isError && <div className="atlas-state atlas-error"><p>Связанный материал не опубликован или недоступен.</p><button type="button" onClick={() => { setRelatedId(""); setLocation("/atlas"); }}>Закрыть</button></div>}
        {detail && <article className="atlas-detail">
          <button className="atlas-detail-close" onClick={() => { setSelected(null); setRelatedId(""); if (location.includes("?item=")) setLocation("/atlas"); }} aria-label="Закрыть детали"><X size={16} /></button>
          <p className="eyebrow">Выбранный материал</p><h3>{detail.title}</h3>
          {detail.imagePath && <img className="atlas-detail-image" src={pathFor(detail.imagePath)} alt="" loading="lazy" />}
          {detail.description && <p className="atlas-detail-summary">{detail.description}</p>}
          {(detail.data as AtlasData).context && <p className="atlas-detail-context">{(detail.data as AtlasData).context}</p>}
          {((detail.data as AtlasData).placeName || (detail.data as AtlasData).startYear !== undefined) && <div className="atlas-detail-facts">{(detail.data as AtlasData).placeName && <span><MapPin size={13} />{(detail.data as AtlasData).placeName}</span>}{(detail.data as AtlasData).startYear !== undefined && <span>{yearText((detail.data as AtlasData).startYear)}{(detail.data as AtlasData).endYear !== undefined && (detail.data as AtlasData).endYear !== (detail.data as AtlasData).startYear ? ` — ${yearText((detail.data as AtlasData).endYear)}` : ""}{(detail.data as AtlasData).dateType ? ` · ${dateTypeNames[(detail.data as AtlasData).dateType || ""] || (detail.data as AtlasData).dateType}` : ""}{(detail.data as AtlasData).datePrecision && (detail.data as AtlasData).datePrecision !== "exact" ? ` · ${(detail.data as AtlasData).datePrecision === "approximate" ? "приблизительно" : (detail.data as AtlasData).datePrecision === "century" ? "век / период" : (detail.data as AtlasData).datePrecision === "decade" ? "десятилетие" : "диапазон"}` : ""}</span>}</div>}
          {!!Object.keys((detail.data as AtlasData).details || {}).length && <dl className="atlas-detail-data">{Object.entries((detail.data as AtlasData).details || {}).filter(([, value]) => String(value).trim()).map(([key, value]) => <div key={key}><dt>{detailFieldNames[key] || key}</dt><dd>{String(value)}</dd></div>)}</dl>}
          {!!(detail.data as AtlasData).sources?.length && <div className="atlas-detail-links"><strong>Источники</strong>{(detail.data as AtlasData).sources?.map((source, i) => source.url ? <a key={`${source.url}-${i}`} href={source.url} target="_blank" rel="noreferrer">{source.label || source.url}<ExternalLink size={12} /></a> : source.label && <span key={i}>{source.label}</span>)}</div>}
          {!!(detail.data as AtlasData).relatedItems?.length && <div className="atlas-detail-links"><strong>Связанные материалы</strong>{(detail.data as AtlasData).relatedItems?.map((related) => <RelatedItem key={related.id} id={related.id} relation={related.relation} onOpen={() => { setRelatedId(related.id); setSelected(null); setLocation(`/atlas?item=${encodeURIComponent(related.id)}`); }} />)}</div>}
        </article>}
        {!!eraOptions.length && <div className="atlas-era-note"><BookOpen size={16} /><span><b>Эпохи в атласе</b><small>{eraOptions.length} опубликованных временных диапазона</small></span><ChevronDown size={14} /></div>}
      </aside>
    </section>
  </main>;
}
function RelatedItem({ id, relation, onOpen }: { id: string; relation?: string; onOpen: () => void }) {
  const related = useGetPublishedContentItem(id, { query: { queryKey: getGetPublishedContentItemQueryKey(id) } });
  if (!related.data) return null;
  return <Link href={`/atlas?item=${encodeURIComponent(id)}`} className="atlas-related-link" onClick={onOpen}>{related.data.title}{relation ? ` · ${relation}` : ""}<ArrowUpRight size={12} /></Link>;
}
