import { ObjectStorageService } from "./objectStorage";

const itemCategories = new Set([
  "event",
  "literature",
  "painting",
  "sculpture",
  "architecture",
  "music",
  "science",
  "invention",
  "person",
  "other",
]);

const dateTypes = new Set([
  "creation",
  "publication",
  "discovery",
  "event",
  "construction",
  "period",
  "other",
]);

const datePrecisions = new Set([
  "exact",
  "approximate",
  "decade",
  "century",
  "range",
]);
const maxGeoJSONBytes = 8 * 1024 * 1024;
const objectStorageService = new ObjectStorageService();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isYear(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= -100000 && Number(value) <= 10000;
}

function validSourceDrafts(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.every(
    (source) =>
      isRecord(source) &&
      (source.label === undefined || typeof source.label === "string") &&
      (source.url === undefined || typeof source.url === "string"),
  );
}

function hasValidPublishedSources(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (source) =>
        isRecord(source) &&
        typeof source.label === "string" &&
        source.label.trim().length > 0 &&
        typeof source.url === "string" &&
        /^https?:\/\//i.test(source.url),
    )
  );
}

function validPeriod(data: Record<string, unknown>, published: boolean): string | null {
  const hasStartYear = data.startYear !== undefined && data.startYear !== null;
  if (!hasStartYear) {
    if (published) return "Укажите год начала периода.";
    if (data.endYear !== undefined && data.endYear !== null && !isYear(data.endYear)) {
      return "Год окончания должен быть целым числом.";
    }
    return null;
  }
  if (!isYear(data.startYear)) return "Год начала должен быть целым числом.";
  if (data.endYear !== undefined && data.endYear !== null) {
    if (!isYear(data.endYear)) return "Год окончания должен быть целым числом.";
    if (data.endYear < data.startYear) {
      return "Год окончания не может быть раньше года начала.";
    }
  }
  return null;
}

function isPosition(value: unknown): value is number[] {
  return Array.isArray(value) &&
    value.length >= 2 &&
    value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate)) &&
    value[0] >= -180 &&
    value[0] <= 180 &&
    value[1] >= -90 &&
    value[1] <= 90;
}

function isLinearRing(value: unknown): boolean {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isPosition)) return false;
  const first = value[0] as number[];
  const last = value[value.length - 1] as number[];
  return first.length === last.length && first.every((coordinate, index) => coordinate === last[index]);
}

function isPolygonCoordinates(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.every(isLinearRing);
}

function isMultiPolygonCoordinates(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.every(isPolygonCoordinates);
}

function isBoundaryGeoJSON(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.type === "Polygon" || value.type === "MultiPolygon") {
    return value.type === "Polygon"
      ? isPolygonCoordinates(value.coordinates)
      : isMultiPolygonCoordinates(value.coordinates);
  }
  if (value.type === "Feature") return isBoundaryGeoJSON(value.geometry);
  if (value.type === "FeatureCollection") {
    return Array.isArray(value.features) &&
      value.features.length > 0 &&
      value.features.length <= 1000 &&
      value.features.every(isBoundaryGeoJSON);
  }
  if (value.type === "GeometryCollection") {
    return Array.isArray(value.geometries) &&
      value.geometries.length > 0 &&
      value.geometries.length <= 1000 &&
      value.geometries.every(isBoundaryGeoJSON);
  }
  return false;
}

export async function validateAtlasBoundaryFile(
  path: string,
): Promise<string | null> {
  try {
    const file = await objectStorageService.getObjectEntityFile(path);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    if (!Number.isFinite(size) || size <= 0 || size > maxGeoJSONBytes) {
      return "GeoJSON должен занимать от 1 байта до 8 МБ.";
    }
    if (!["application/json", "application/geo+json"].includes(String(metadata.contentType))) {
      return "Файл должен иметь тип JSON или GeoJSON.";
    }
    const [buffer] = await file.download();
    if (buffer.byteLength > maxGeoJSONBytes) {
      return "GeoJSON превышает допустимый размер 8 МБ.";
    }
    let geometry: unknown;
    try {
      geometry = JSON.parse(buffer.toString("utf8"));
    } catch {
      return "Файл содержит некорректный JSON.";
    }
    if (!isBoundaryGeoJSON(geometry)) {
      return "Файл должен содержать корректные GeoJSON-полигоны в координатах WGS84.";
    }
    return null;
  } catch {
    return "Не удалось открыть GeoJSON в хранилище.";
  }
}

export function validateAtlasContent(
  kind: string,
  value: unknown,
  published: boolean,
): string | null {
  if (!kind.startsWith("atlas_")) return null;
  if (!isRecord(value)) return "Дополнительные данные Атласа должны быть объектом.";

  const periodIssue = validPeriod(value, published);
  if (periodIssue) return periodIssue;

  if (kind === "atlas_item") {
    if (typeof value.category !== "string" || !itemCategories.has(value.category)) {
      return "Выберите допустимую категорию материала Атласа.";
    }
    if (value.dateType !== undefined && !dateTypes.has(String(value.dateType))) {
      return "Выберите допустимый тип даты.";
    }
    if (value.datePrecision !== undefined && !datePrecisions.has(String(value.datePrecision))) {
      return "Выберите допустимую точность даты.";
    }
    if (
      published &&
      ["decade", "century", "range"].includes(String(value.datePrecision)) &&
      !isYear(value.endYear)
    ) {
      return "Для диапазона, десятилетия или века укажите оба года.";
    }
    const hasLatitude = value.latitude !== undefined && value.latitude !== null;
    const hasLongitude = value.longitude !== undefined && value.longitude !== null;
    if (hasLatitude !== hasLongitude) {
      return "Для точки нужно указать и широту, и долготу.";
    }
    if (
      hasLatitude &&
      (typeof value.latitude !== "number" ||
        !Number.isFinite(value.latitude) ||
        value.latitude < -90 ||
        value.latitude > 90 ||
        typeof value.longitude !== "number" ||
        !Number.isFinite(value.longitude) ||
        value.longitude < -180 ||
        value.longitude > 180)
    ) {
      return "Координаты должны быть в диапазоне WGS84.";
    }
    if (value.sources !== undefined && !validSourceDrafts(value.sources)) {
      return "Проверьте формат списка источников.";
    }
    if (published && !hasValidPublishedSources(value.sources)) {
      return "Для публикации добавьте хотя бы один источник.";
    }
    if (value.relatedItems !== undefined) {
      if (
        !Array.isArray(value.relatedItems) ||
        !value.relatedItems.every(
          (related) =>
            isRecord(related) &&
            typeof related.id === "string" &&
            related.id.trim().length > 0 &&
            typeof related.relation === "string" &&
            related.relation.trim().length > 0,
        )
      ) {
        return "Связанные материалы должны содержать идентификатор и тип связи.";
      }
    }
    return null;
  }

  if (kind === "atlas_era") {
    if (published && !isYear(value.endYear)) return "Для эпохи укажите год окончания.";
    if (value.endYear !== undefined && value.endYear !== null && !isYear(value.endYear)) {
      return "Год окончания эпохи должен быть целым числом.";
    }
    if (isYear(value.startYear) && isYear(value.endYear) && value.endYear < value.startYear) {
      return "Год окончания эпохи не может быть раньше начала.";
    }
    if (value.sources !== undefined && !validSourceDrafts(value.sources)) {
      return "Проверьте формат списка источников.";
    }
    if (published && !hasValidPublishedSources(value.sources)) {
      return "Для публикации эпохи добавьте хотя бы один источник.";
    }
    return null;
  }

  if (kind === "atlas_boundary") {
    if (
      published &&
      (typeof value.historicalName !== "string" ||
        !value.historicalName.trim() ||
        typeof value.territoryName !== "string" ||
        !value.territoryName.trim())
    ) {
      return "Для публикации укажите историческое название и название территории.";
    }
    if (
      typeof value.geojsonPath !== "string" ||
      !/^\/objects\/uploads\/[A-Za-z0-9_-]+$/.test(value.geojsonPath)
    ) {
      if (published) return "Для публикации границ загрузите GeoJSON-файл.";
    }
    if (value.sources !== undefined && !validSourceDrafts(value.sources)) {
      return "Проверьте формат списка источников.";
    }
    if (published && !hasValidPublishedSources(value.sources)) {
      return "Для публикации границ добавьте источник данных.";
    }
    return null;
  }

  return "Неизвестный тип материала Атласа.";
}
