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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isYear(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= -100000 && Number(value) <= 10000;
}

function validSources(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.every(
    (source) =>
      isRecord(source) &&
      typeof source.label === "string" &&
      source.label.trim().length > 0 &&
      typeof source.url === "string" &&
      /^https?:\/\//i.test(source.url),
  );
}

function validPeriod(data: Record<string, unknown>): string | null {
  if (!isYear(data.startYear)) return "Укажите год начала периода.";
  if (data.endYear !== undefined && data.endYear !== null) {
    if (!isYear(data.endYear)) return "Год окончания должен быть целым числом.";
    if (data.endYear < data.startYear) {
      return "Год окончания не может быть раньше года начала.";
    }
  }
  return null;
}

export function validateAtlasContent(
  kind: string,
  value: unknown,
  published: boolean,
): string | null {
  if (!kind.startsWith("atlas_")) return null;
  if (!isRecord(value)) return "Дополнительные данные Атласа должны быть объектом.";

  const periodIssue = validPeriod(value);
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
    if (value.sources !== undefined && !validSources(value.sources)) {
      return "Источники должны содержать подпись и ссылку http(s).";
    }
    if (published && (!Array.isArray(value.sources) || value.sources.length === 0)) {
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
    if (!isYear(value.endYear)) return "Для эпохи укажите год окончания.";
    if (value.endYear < Number(value.startYear)) {
      return "Год окончания эпохи не может быть раньше начала.";
    }
    if (value.sources !== undefined && !validSources(value.sources)) {
      return "Источники должны содержать подпись и ссылку http(s).";
    }
    if (published && (!Array.isArray(value.sources) || value.sources.length === 0)) {
      return "Для публикации эпохи добавьте хотя бы один источник.";
    }
    return null;
  }

  if (kind === "atlas_boundary") {
    if (
      typeof value.geojsonPath !== "string" ||
      !/^\/objects\/uploads\/[A-Za-z0-9_-]+$/.test(value.geojsonPath)
    ) {
      if (published) return "Для публикации границ загрузите GeoJSON-файл.";
    }
    if (value.sources !== undefined && !validSources(value.sources)) {
      return "Источники должны содержать подпись и ссылку http(s).";
    }
    if (published && (!Array.isArray(value.sources) || value.sources.length === 0)) {
      return "Для публикации границ добавьте источник данных.";
    }
    return null;
  }

  return "Неизвестный тип материала Атласа.";
}
