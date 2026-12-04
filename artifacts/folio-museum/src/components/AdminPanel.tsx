import { useEffect, useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity, ArrowLeft, ArrowRight, BookOpen, Check, Clock3, FileText,
  Image, LayoutDashboard, LockKeyhole, Plus, Search, Settings2, Shield,
  ShieldAlert, Trash2, Users, X, ClipboardList, UploadCloud, LoaderCircle,
  MapPin,
} from "lucide-react";
import {
  type AdminOverview, type AdminUserUpdateRole, type AdminUserUpdateStatus,
  type AdminAuditList, type AdminUserList, type ContentInput, type ContentItem, type ContentKind, type ContentUpdate,
  type SiteSettings, useCreateAdminContent, useDeleteAdminContent,
  useGetAdminOverview, useGetAdminSettings, useGetCurrentUser,
  useListAdminAudit, useListAdminContent, useListAdminUsers,
  useRequestUploadUrl, useUpdateAdminContent, useUpdateAdminSettings,
  useUpdateAdminUser, getGetAdminOverviewQueryKey, getGetAdminSettingsQueryKey,
  getListAdminAuditQueryKey, getListAdminContentQueryKey, getListAdminUsersQueryKey,
  getSearchPlacesQueryKey, useSearchPlaces,
} from "@workspace/api-client-react";
import { MapContainer, TileLayer, CircleMarker, GeoJSON, useMapEvents, useMap } from "react-leaflet";
import { geoJSON as createGeoJSON } from "leaflet";
import "leaflet/dist/leaflet.css";
import "./admin-atlas.css";

const mapTileUrl = import.meta.env.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const isGeoJSONPosition = (value: unknown): value is number[] => Array.isArray(value)
  && value.length >= 2
  && value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
  && value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90;
const isGeoJSONRing = (value: unknown): boolean => {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isGeoJSONPosition)) return false;
  const first = value[0] as number[], last = value[value.length - 1] as number[];
  return first.length === last.length && first.every((coordinate, index) => coordinate === last[index]);
};
const isGeoJSONPolygon = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(isGeoJSONRing);
const isGeoJSONMultiPolygon = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(isGeoJSONPolygon);
const isBoundaryGeoJSON = (value: unknown): value is GeoJSON.GeoJsonObject => {
  if (!value || typeof value !== "object") return false;
  const item = value as { type?: unknown; coordinates?: unknown; geometry?: unknown; features?: unknown; geometries?: unknown };
  if (item.type === "Polygon") return isGeoJSONPolygon(item.coordinates);
  if (item.type === "MultiPolygon") return isGeoJSONMultiPolygon(item.coordinates);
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
const atlasDetailFields: Record<string, Array<{ key: string; label: string }>> = {
  event: [{ key: "participants", label: "Участники" }, { key: "causes", label: "Причины" }, { key: "consequences", label: "Последствия" }],
  literature: [{ key: "author", label: "Автор" }, { key: "movement", label: "Литературное направление" }, { key: "publicationYear", label: "Год публикации" }],
  painting: [{ key: "artist", label: "Художник" }, { key: "technique", label: "Техника" }, { key: "style", label: "Стиль" }, { key: "collection", label: "Коллекция" }],
  sculpture: [{ key: "artist", label: "Автор" }, { key: "material", label: "Материал" }, { key: "style", label: "Стиль" }],
  architecture: [{ key: "architect", label: "Архитектор" }, { key: "style", label: "Стиль" }, { key: "function", label: "Назначение" }],
  music: [{ key: "composer", label: "Композитор" }, { key: "genre", label: "Жанр" }, { key: "work", label: "Произведение" }],
  science: [{ key: "researcher", label: "Исследователь" }, { key: "field", label: "Область" }, { key: "significance", label: "Значение" }],
  invention: [{ key: "inventor", label: "Изобретатель" }, { key: "field", label: "Область" }, { key: "significance", label: "Значение" }],
  person: [{ key: "role", label: "Роль / профессия" }, { key: "birthYear", label: "Год рождения" }, { key: "deathYear", label: "Год смерти" }],
  other: [{ key: "note", label: "Дополнительные сведения" }],
};

const pageSize = 12;
const sections = [
  { href: "/admin", label: "Обзор", icon: LayoutDashboard },
  { href: "/admin/users", label: "Пользователи", icon: Users },
  { href: "/admin/content", label: "Контент", icon: BookOpen },
  { href: "/admin/settings", label: "Настройки", icon: Settings2 },
  { href: "/admin/audit", label: "Журнал действий", icon: ClipboardList },
];
const kinds: { value: ContentKind | ""; label: string }[] = [
  { value: "", label: "Весь контент" },
  { value: "course", label: "Курсы" },
  { value: "lesson", label: "Уроки" },
  { value: "quiz", label: "Викторины" },
  { value: "picture_of_day", label: "Картина дня" },
  { value: "card_of_day", label: "Карточки дня" },
  { value: "atlas_item", label: "Атлас · материалы" },
  { value: "atlas_era", label: "Атлас · эпохи" },
  { value: "atlas_boundary", label: "Атлас · границы" },
];
const kindNames: Record<ContentKind, string> = {
  course: "Курс", lesson: "Урок", quiz: "Викторина",
  picture_of_day: "Картина дня", card_of_day: "Карточка дня",
  atlas_item: "Атлас · материал", atlas_era: "Атлас · эпоха", atlas_boundary: "Атлас · граница",
};
const roleNames: Record<string, string> = {
  user: "Читатель", editor: "Редактор", moderator: "Модератор", administrator: "Администратор",
};
const statusNames: Record<string, string> = { active: "Активен", suspended: "Приостановлен", blocked: "Заблокирован" };
const dateLabel = (value?: string | null) => value
  ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
  : "Не входил";
const countLabel = (value: number) => new Intl.NumberFormat("ru-RU").format(value);
const errorText = (error: unknown) => error instanceof Error ? error.message : "Не удалось выполнить запрос. Попробуйте ещё раз.";

type ContentDraft = {
  kind: ContentKind; title: string; description: string; body: string; imagePath: string;
  published: boolean; scheduledDate: string; sortOrder: string; data: string;
};
const blankDraft = (): ContentDraft => ({
  kind: "course", title: "", description: "", body: "", imagePath: "",
  published: false, scheduledDate: "", sortOrder: "0", data: "{}",
});

export default function AdminPanel() {
  const [location, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [contentKind, setContentKind] = useState<ContentKind | "">("");
  const [editing, setEditing] = useState<ContentItem | null>(null);
  const [contentDialogOpen, setContentDialogOpen] = useState(false);
  const [draft, setDraft] = useState<ContentDraft>(blankDraft);
  const [settingsDraft, setSettingsDraft] = useState<SiteSettings | null>(null);
  const [notice, setNotice] = useState("");
  const [uploading, setUploading] = useState(false);

  const currentUser = useGetCurrentUser();
  const overview = useGetAdminOverview();
  const userParams = useMemo(() => ({
    q: query.trim() || undefined, role: roleFilter || undefined,
    status: statusFilter || undefined, page: userPage, pageSize,
  }), [query, roleFilter, statusFilter, userPage]);
  const auditParams = useMemo(() => ({ page: auditPage }), [auditPage]);
  const contentParams = useMemo(() => ({ kind: contentKind || undefined }), [contentKind]);
  const users = useListAdminUsers(userParams, { query: { enabled: location === "/admin/users", queryKey: getListAdminUsersQueryKey(userParams) } });
  const audit = useListAdminAudit(auditParams, { query: { enabled: location === "/admin/audit", queryKey: getListAdminAuditQueryKey(auditParams) } });
  const content = useListAdminContent(contentParams, { query: { enabled: location === "/admin/content", queryKey: getListAdminContentQueryKey(contentParams) } });
  const settings = useGetAdminSettings({ query: { enabled: location === "/admin/settings", queryKey: getGetAdminSettingsQueryKey() } });

  const updateUser = useUpdateAdminUser();
  const createContent = useCreateAdminContent();
  const updateContent = useUpdateAdminContent();
  const deleteContent = useDeleteAdminContent();
  const updateSettings = useUpdateAdminSettings();
  const requestUpload = useRequestUploadUrl();

  const me = currentUser.data;
  const isAdministrator = me?.role === "administrator" || me?.role === "admin";
  const canManageUsers = isAdministrator || me?.role === "moderator";
  const canManageContent = isAdministrator || me?.role === "editor";
  const canManageSettings = isAdministrator;
  const canViewAudit = isAdministrator;
  const route = location === "/admin/users" || location === "/admin/content" || location === "/admin/settings" || location === "/admin/audit"
    ? location : "/admin";
  const restricted = (route === "/admin/users" && !canManageUsers)
    || (route === "/admin/content" && !canManageContent)
    || (route === "/admin/settings" && !canManageSettings)
    || (route === "/admin/audit" && !canViewAudit);

  useEffect(() => {
    if (settings.data && !settingsDraft) setSettingsDraft(settings.data);
  }, [settings.data, settingsDraft]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListAdminAuditQueryKey({ page: 1 }) });
  };
  const setSuccess = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3400);
  };

  const saveUserField = (userId: string, data: { role?: AdminUserUpdateRole; status?: AdminUserUpdateStatus }) => {
    updateUser.mutate({ userId, data }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListAdminUsersQueryKey(userParams) });
        invalidateAll();
        setSuccess("Изменения сохранены");
      },
      onError: (error) => setNotice(errorText(error)),
    });
  };

  const openNewContent = () => { setEditing(null); setDraft(blankDraft()); setContentDialogOpen(true); };
  const openEditContent = (item: ContentItem) => {
    setEditing(item);
    setContentDialogOpen(true);
    setDraft({
      kind: item.kind, title: item.title, description: item.description || "", body: item.body || "",
      imagePath: item.imagePath || "", published: item.published,
      scheduledDate: item.scheduledDate ? `${item.scheduledDate.slice(0, 10)}T00:00` : "", sortOrder: String(item.sortOrder ?? 0),
      data: JSON.stringify(item.data ?? {}, null, 2),
    });
  };
  const saveContent = (event: FormEvent) => {
    event.preventDefault();
    let data: Record<string, unknown>;
    try { data = JSON.parse(draft.data || "{}") as Record<string, unknown>; }
    catch { setNotice("Проверьте формат JSON в поле дополнительных данных"); return; }
    if (draft.kind === "atlas_boundary") {
      const start = data.startYear, end = data.endYear;
      if (draft.published && (typeof data.geojsonPath !== "string" || !data.geojsonPath)) { setNotice("Загрузите и проверьте GeoJSON для публикации исторической границы"); return; }
      if (typeof start === "number" && typeof end === "number" && start > end) { setNotice("Начальный год не может быть позже конечного"); return; }
    }
    if (draft.kind === "atlas_item") {
      const lat = data.latitude, lng = data.longitude;
      if ((lat !== undefined || lng !== undefined) && !(typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) {
        setNotice("Укажите обе координаты в допустимом диапазоне или оставьте обе пустыми"); return;
      }
    }
    const fields = {
      kind: draft.kind, title: draft.title.trim(), description: draft.description, body: draft.body,
      imagePath: draft.imagePath, published: draft.published,
      scheduledDate: draft.scheduledDate ? draft.scheduledDate.slice(0, 10) : null,
      sortOrder: Number(draft.sortOrder) || 0, data,
    };
    const onDone = () => {
      setEditing(null);
      setContentDialogOpen(false);
      void queryClient.invalidateQueries({ queryKey: getListAdminContentQueryKey(contentParams) });
      invalidateAll();
      setSuccess(editing ? "Материал обновлён" : "Материал создан");
    };
    if (editing) updateContent.mutate({ id: editing.id, data: fields as ContentUpdate }, { onSuccess: onDone, onError: (error) => setNotice(errorText(error)) });
    else createContent.mutate({ data: fields as ContentInput }, { onSuccess: onDone, onError: (error) => setNotice(errorText(error)) });
  };
  const removeContent = (item: ContentItem) => {
    if (!window.confirm(`Удалить «${item.title}»? Это действие нельзя отменить.`)) return;
    deleteContent.mutate({ id: item.id }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListAdminContentQueryKey(contentParams) });
        invalidateAll();
        setSuccess("Материал удалён");
      },
      onError: (error) => setNotice(errorText(error)),
    });
  };
  const uploadImage = async (file?: File) => {
    if (!file) return;
    const accepted = ["image/jpeg", "image/png", "image/webp"];
    if (!accepted.includes(file.type) || file.size > 8 * 1024 * 1024) {
      setNotice("Выберите JPG, PNG или WebP размером до 8 МБ"); return;
    }
    setUploading(true);
    try {
      const signed = await requestUpload.mutateAsync({
        data: { name: file.name, size: file.size, contentType: file.type as "image/jpeg" | "image/png" | "image/webp" },
      });
      const response = await fetch(signed.uploadURL, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!response.ok) throw new Error("Не удалось загрузить изображение");
      setDraft((current) => ({ ...current, imagePath: signed.objectPath }));
      setSuccess("Изображение загружено");
    } catch (error) { setNotice(errorText(error)); }
    finally { setUploading(false); }
  };
  const uploadBoundary = async (file?: File) => {
    if (!file) return null;
    const isGeoJson = file.name.toLowerCase().endsWith(".geojson") || file.name.toLowerCase().endsWith(".json");
    if (!isGeoJson || file.size > 8 * 1024 * 1024) {
      setNotice("Выберите файл .geojson или .json размером до 8 МБ"); return null;
    }
    let geojson: unknown;
    try {
      geojson = JSON.parse(await file.text());
      if (!isBoundaryGeoJSON(geojson)) {
        throw new Error("Файл должен содержать корректные GeoJSON-полигоны с координатами WGS84");
      }
      createGeoJSON(geojson as GeoJSON.GeoJsonObject);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось прочитать GeoJSON"); return null; }
    setUploading(true);
    try {
      const contentType = file.name.toLowerCase().endsWith(".geojson") ? "application/geo+json" : "application/json";
      const signed = await requestUpload.mutateAsync({ data: { name: file.name, size: file.size, contentType } });
      const response = await fetch(signed.uploadURL, { method: "PUT", headers: { "Content-Type": contentType }, body: file });
      if (!response.ok) throw new Error("Не удалось загрузить границу");
      setSuccess("GeoJSON загружен; итоговая проверка пройдёт при публикации");
      return { path: signed.objectPath, geojson };
    } catch (error) { setNotice(errorText(error)); return null; }
    finally { setUploading(false); }
  };

  const saveSettings = (event: FormEvent) => {
    event.preventDefault();
    if (!settingsDraft) return;
    updateSettings.mutate({ data: { ...settingsDraft, defaultYearlyGoal: Number(settingsDraft.defaultYearlyGoal) } }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getGetAdminSettingsQueryKey() });
        invalidateAll();
        setSuccess("Настройки сайта обновлены");
      },
      onError: (error) => setNotice(errorText(error)),
    });
  };

  const pageTitle = route === "/admin/users" ? "Пользователи"
    : route === "/admin/content" ? "Контент"
    : route === "/admin/settings" ? "Настройки сайта"
    : route === "/admin/audit" ? "Журнал действий" : "Обзор";

  if (currentUser.isLoading) return <div className="admin-loading"><div className="admin-skeleton admin-skeleton-title" /><div className="admin-skeleton-grid">{[1, 2, 3].map((item) => <div className="admin-skeleton" key={item} />)}</div><div className="admin-skeleton admin-skeleton-wide" /></div>;
  if (currentUser.isError) return <AdminError message="Не удалось проверить права доступа." retry={() => void currentUser.refetch()} />;
  if (!me || me.status !== "active") return <AdminDenied />;

  return (
    <main className="admin-frame">
      <aside className="admin-rail">
        <div className="admin-brand-lockup">
          <span className="admin-brand-mark">Л</span>
          <div><strong>Лист</strong><small>пространство чтения</small></div>
        </div>
        <div className="admin-rail-caption">Управление</div>
        <nav className="admin-nav" aria-label="Разделы администрирования">
          {sections.map(({ href, label, icon: Icon }) => {
            const blocked = (href === "/admin/users" && !canManageUsers) || (href === "/admin/content" && !canManageContent)
              || (href === "/admin/settings" && !canManageSettings) || (href === "/admin/audit" && !canViewAudit);
            return <button key={href} className={`admin-nav-item ${route === href ? "is-active" : ""} ${blocked ? "is-locked" : ""}`}
              onClick={() => !blocked && setLocation(href)} data-testid={`nav-admin-${href.split("/").pop() || "overview"}`}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>{blocked && <LockKeyhole size={13} />}
            </button>;
          })}
        </nav>
        <div className="admin-rail-bottom">
          <div className="admin-signed-in"><span className="admin-initial">{(me.name || me.email).slice(0, 1).toLocaleUpperCase("ru-RU")}</span><span><b>{me.name || "Администратор"}</b><small>{roleNames[me.role] || me.role}</small></span></div>
          <a className="admin-back-link" href="/"><ArrowLeft size={15} /> Вернуться в Лист</a>
        </div>
      </aside>
      <section className="admin-main">
        <header className="admin-topline">
          <span className="admin-breadcrumb">Лист <span>/</span> Администрирование <span>/</span> <b>{pageTitle}</b></span>
          <span className="admin-secure"><Shield size={14} /> Защищённый раздел</span>
        </header>
        <div className="admin-content-area">
          <div className="admin-heading-row">
            <div><div className="admin-eyebrow">Панель управления</div><h1>{pageTitle}</h1>
              <p className="admin-lede">{route === "/admin" ? "Спокойный обзор того, что происходит в сообществе." : route === "/admin/users" ? "Участники и доступ к пространству Листа." : route === "/admin/content" ? "Обучающие материалы и ежедневные подборки." : route === "/admin/settings" ? "Правила и ориентиры для всего сообщества." : "История действий с привилегированным доступом."}</p>
            </div>
            <span className="admin-today">{new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" }).format(new Date())}</span>
          </div>

          {restricted ? <section className="admin-card admin-restricted"><span className="admin-icon-disc"><LockKeyhole size={20} /></span><h2>Недостаточно прав</h2><p>Эта часть панели недоступна для вашей роли. Если доступ необходим, обратитесь к администратору.</p></section>
            : route === "/admin" ? <OverviewPanel query={overview} />
            : route === "/admin/users" ? <UsersPanel query={users} page={userPage} setPage={setUserPage} params={userParams} search={query} setSearch={(value) => { setQuery(value); setUserPage(1); }} roleFilter={roleFilter} setRoleFilter={(value) => { setRoleFilter(value); setUserPage(1); }} statusFilter={statusFilter} setStatusFilter={(value) => { setStatusFilter(value); setUserPage(1); }} updateUser={updateUser} saveUserField={saveUserField} />
            : route === "/admin/content" ? <ContentPanel query={content} kind={contentKind} setKind={setContentKind} openNew={openNewContent} openEdit={openEditContent} remove={removeContent} pending={createContent.isPending || updateContent.isPending || deleteContent.isPending} />
            : route === "/admin/settings" ? <SettingsPanel query={settings} draft={settingsDraft} setDraft={setSettingsDraft} save={saveSettings} pending={updateSettings.isPending} />
            : <AuditPanel query={audit} page={auditPage} setPage={setAuditPage} />}
        </div>
      </section>
      {notice && <div className={`admin-toast ${notice.includes("не удалось") || notice.includes("Проверьте") ? "is-error" : ""}`} role="status">{notice}<button onClick={() => setNotice("")} aria-label="Закрыть сообщение"><X size={15} /></button></div>}
      {route === "/admin/content" && canManageContent && contentDialogOpen && (
        <ContentDialog draft={draft} setDraft={setDraft} editing={editing} onClose={() => { setEditing(null); setDraft(blankDraft()); setContentDialogOpen(false); }} onSubmit={saveContent} pending={createContent.isPending || updateContent.isPending} uploading={uploading} onUpload={uploadImage} onBoundaryUpload={uploadBoundary} />
      )}
      {route === "/admin/content" && canManageContent && <button className="admin-floating-create" onClick={openNewContent} aria-label="Добавить материал"><Plus size={18} /><span>Добавить материал</span></button>}
    </main>
  );
}

function AdminError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="admin-state-card"><ShieldAlert size={25} /><h2>Не получилось открыть панель</h2><p>{message}</p><button className="admin-button admin-button-primary" onClick={retry}>Повторить</button></div>;
}
function AdminDenied() {
  return <div className="admin-state-card"><LockKeyhole size={25} /><h2>Доступ закрыт</h2><p>Для входа в административный раздел нужна активная учётная запись с соответствующими правами.</p><a className="admin-button" href="/">Вернуться в Лист</a></div>;
}
function QueryError({ retry }: { retry: () => void }) {
  return <div className="admin-inline-error"><span>Не удалось загрузить данные.</span><button onClick={retry}>Повторить</button></div>;
}
function OverviewPanel({ query }: { query: ReturnType<typeof useGetAdminOverview> }) {
  if (query.isLoading) return <LoadingBlocks />;
  if (query.isError || !query.data) return <QueryError retry={() => void query.refetch()} />;
  const data = query.data as AdminOverview;
  const metrics = [
    { label: "Участники", value: data.totalUsers, note: `${countLabel(data.activeUsers)} активны`, icon: Users, tint: "sage" },
    { label: "Книги в дневниках", value: data.totalBooks, note: "всего добавлено", icon: BookOpen, tint: "lavender" },
    { label: "Время чтения", value: data.totalReadingMinutes, note: "минут сообща", icon: Clock3, tint: "ochre" },
    { label: "Попытки викторин", value: data.quizAttempts, note: "всего прохождений", icon: FileText, tint: "blue" },
  ];
  return <div className="admin-overview">
    <div className="admin-metrics">{metrics.map(({ label, value, note, icon: Icon, tint }, index) => <article className={`admin-metric admin-${tint}`} key={label} style={{ animationDelay: `${index * 70}ms` }} data-testid={`metric-${label}`}><div className="admin-metric-top"><span>{label}</span><Icon size={18} /></div><strong>{countLabel(value)}</strong><small>{note}</small></article>)}</div>
    <div className="admin-overview-lower">
      <section className="admin-card admin-published-card"><div className="admin-card-heading"><div><div className="admin-eyebrow">Редакция</div><h2>Опубликовано</h2></div><span className="admin-round-icon"><Image size={18} /></span></div><strong className="admin-published-count">{countLabel(data.publishedContent)}</strong><p>материалов доступны читателям</p><a className="admin-text-link" href="/admin/content">К управлению контентом <ArrowRight size={14} /></a></section>
      <section className="admin-card admin-activity-card"><div className="admin-card-heading"><div><div className="admin-eyebrow">Сейчас в Листе</div><h2>Недавняя активность</h2></div><Activity size={18} className="admin-muted-icon" /></div>
        {data.recentActivity.length ? <div className="admin-activity-list">{data.recentActivity.slice(0, 6).map((item) => <div className="admin-activity-row" key={item.id}><span className="admin-activity-dot" /><div><b>{item.event}</b><small>{dateLabel(item.createdAt)}</small></div></div>)}</div> : <EmptyState title="Пока тихо" text="Когда участники начнут пользоваться Листом, события появятся здесь." icon={Activity} />}
      </section>
    </div>
  </div>;
}

function UsersPanel(props: {
  query: ReturnType<typeof useListAdminUsers>; page: number; setPage: (page: number) => void;
  params: { q?: string; role?: string; status?: string; page: number; pageSize: number };
  search: string; setSearch: (value: string) => void; roleFilter: string; setRoleFilter: (value: string) => void;
  statusFilter: string; setStatusFilter: (value: string) => void;
  updateUser: ReturnType<typeof useUpdateAdminUser>;
  saveUserField: (id: string, data: { role?: AdminUserUpdateRole; status?: AdminUserUpdateStatus }) => void;
}) {
  const { query, page, setPage, search, setSearch, roleFilter, setRoleFilter, statusFilter, setStatusFilter, updateUser } = props;
  if (query.isLoading) return <LoadingBlocks />;
  if (query.isError || !query.data) return <QueryError retry={() => void query.refetch()} />;
  const data = query.data as AdminUserList;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return <section className="admin-card admin-users-card">
    <div className="admin-toolbar"><div className="admin-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Имя или электронная почта" aria-label="Поиск пользователей" data-testid="input-user-search" />{search && <button onClick={() => setSearch("")} aria-label="Очистить поиск"><X size={14} /></button>}</div>
      <select className="admin-filter" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} aria-label="Фильтр по роли" data-testid="filter-user-role"><option value="">Все роли</option>{Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <select className="admin-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Фильтр по статусу" data-testid="filter-user-status"><option value="">Все статусы</option>{Object.entries(statusNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
    </div>
    {data.users.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Участник</th><th>Роль</th><th>Статус</th><th>Создан</th><th>Последний вход</th></tr></thead><tbody>
      {data.users.map((user) => <tr key={user.id} data-testid={`row-user-${user.id}`}><td><div className="admin-person"><span className="admin-avatar">{(user.name || user.email).slice(0, 1).toLocaleUpperCase("ru-RU")}</span><span><b>{user.name || "Без имени"}</b><small>{user.email}</small></span></div></td>
        <td><select className="admin-cell-select" value={user.role} disabled={updateUser.isPending} onChange={(event) => props.saveUserField(user.id, { role: event.target.value as AdminUserUpdateRole })} aria-label={`Роль пользователя ${user.name}`} data-testid={`select-role-${user.id}`}>{Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
        <td><select className={`admin-cell-select admin-status-${user.status}`} value={user.status} disabled={updateUser.isPending} onChange={(event) => props.saveUserField(user.id, { status: event.target.value as AdminUserUpdateStatus })} aria-label={`Статус пользователя ${user.name}`} data-testid={`select-status-${user.id}`}>{Object.entries(statusNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
        <td className="admin-table-date">{dateLabel(user.createdAt)}</td><td className="admin-table-date">{dateLabel(user.lastLoginAt)}</td></tr>)}
    </tbody></table></div> : <EmptyState title="Пользователи не найдены" text="Измените поисковый запрос или сбросьте фильтры." icon={Users} />}
    <Pagination page={page} pages={pages} total={data.total} pageSize={data.pageSize} setPage={setPage} />
  </section>;
}

function ContentPanel({ query, kind, setKind, openNew, openEdit, remove, pending }: {
  query: ReturnType<typeof useListAdminContent>; kind: ContentKind | ""; setKind: (kind: ContentKind | "") => void;
  openNew: () => void; openEdit: (item: ContentItem) => void; remove: (item: ContentItem) => void; pending: boolean;
}) {
  if (query.isLoading) return <LoadingBlocks />;
  if (query.isError || !query.data) return <QueryError retry={() => void query.refetch()} />;
  const items = query.data as ContentItem[];
  return <section className="admin-content-panel">
    <div className="admin-content-toolbar"><div className="admin-filter-tabs">{kinds.map((option) => <button className={kind === option.value ? "is-active" : ""} key={option.value || "all"} onClick={() => setKind(option.value)} data-testid={`filter-content-${option.value || "all"}`}>{option.label}</button>)}</div>
      <button className="admin-button admin-button-primary admin-desktop-add" onClick={openNew}><Plus size={16} /> Новый материал</button></div>
    {items.length ? <div className="admin-content-list">{items.map((item) => <article className="admin-content-row" key={item.id} data-testid={`content-item-${item.id}`}>
      <div className={`admin-content-art admin-art-${item.kind}`}>{item.imagePath ? <img src={item.imagePath.startsWith("/") ? `/api/storage${item.imagePath}` : item.imagePath} alt="" /> : <span>{item.kind === "picture_of_day" ? <Image /> : item.kind === "quiz" ? <FileText /> : <BookOpen />}</span>}</div>
      <div className="admin-content-copy"><div className="admin-content-meta"><span className="admin-kind-pill">{kindNames[item.kind]}</span><span className={`admin-publish-state ${item.published ? "is-published" : ""}`}><i />{item.published ? "Опубликовано" : "Черновик"}</span></div><h3>{item.title}</h3><p>{item.description || "Описание не добавлено"}</p><small>Обновлено {dateLabel(item.updatedAt)}</small></div>
      <div className="admin-row-actions"><button className="admin-icon-button" onClick={() => openEdit(item)} aria-label={`Редактировать: ${item.title}`} data-testid={`edit-content-${item.id}`}><Settings2 size={16} /></button><button className="admin-icon-button is-danger" onClick={() => remove(item)} disabled={pending} aria-label={`Удалить: ${item.title}`} data-testid={`delete-content-${item.id}`}><Trash2 size={16} /></button></div>
    </article>)}</div> : <div className="admin-card"><EmptyState title="Материалов пока нет" text="Создайте первый элемент — курс, урок, викторину или ежедневную подборку." icon={BookOpen} /><div className="admin-empty-action"><button className="admin-button admin-button-primary" onClick={openNew}><Plus size={15} /> Добавить материал</button></div></div>}
  </section>;
}

function ContentDialog({ draft, setDraft, editing, onClose, onSubmit, pending, uploading, onUpload, onBoundaryUpload }: {
  draft: ContentDraft; setDraft: (update: (current: ContentDraft) => ContentDraft) => void;
  editing: ContentItem | null; onClose: () => void; onSubmit: (event: FormEvent) => void;
  pending: boolean; uploading: boolean; onUpload: (file?: File) => void;
  onBoundaryUpload: (file?: File) => Promise<{ path: string; geojson: unknown } | null>;
}) {
  const update = (key: keyof ContentDraft, value: string | boolean) => setDraft((current) => ({ ...current, [key]: value }));
  return <div className="admin-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="content-dialog-title">
      <header><div><div className="admin-eyebrow">{editing ? "Редактирование" : "Новая запись"}</div><h2 id="content-dialog-title">{editing ? "Изменить материал" : "Добавить материал"}</h2></div><button className="admin-icon-button" onClick={onClose} aria-label="Закрыть"><X size={18} /></button></header>
      <form onSubmit={onSubmit}>
        <div className="admin-form-grid">
          <label className="admin-field"><span>Тип материала</span><select value={draft.kind} onChange={(event) => update("kind", event.target.value as ContentKind)}>{kinds.filter((item) => item.value).map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></label>
          <label className="admin-field"><span>Порядок сортировки</span><input type="number" value={draft.sortOrder} onChange={(event) => update("sortOrder", event.target.value)} /></label>
          <label className="admin-field admin-span-two"><span>Название</span><input required maxLength={200} value={draft.title} onChange={(event) => update("title", event.target.value)} placeholder="Например, «Искусство видеть»" /></label>
          <label className="admin-field admin-span-two"><span>Краткое описание</span><textarea maxLength={2000} rows={2} value={draft.description} onChange={(event) => update("description", event.target.value)} placeholder="О чём этот материал" /></label>
          <label className="admin-field admin-span-two"><span>Основной текст</span><textarea maxLength={50000} rows={5} value={draft.body} onChange={(event) => update("body", event.target.value)} placeholder="Текст, содержание или подробности" /></label>
          <div className="admin-field admin-span-two"><span>Изображение</span><div className="admin-image-control"><input value={draft.imagePath} onChange={(event) => update("imagePath", event.target.value)} placeholder="Путь к изображению" /><label className={`admin-upload-button ${uploading ? "is-loading" : ""}`}><input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(event) => { onUpload(event.target.files?.[0]); event.currentTarget.value = ""; }} />{uploading ? <LoaderCircle size={15} className="admin-spin" /> : <UploadCloud size={15} />}{uploading ? "Загрузка" : "Загрузить"}</label></div></div>
          {draft.kind.startsWith("atlas_") && <AtlasEditorFields draft={draft} setDraft={setDraft} uploading={uploading} onBoundaryUpload={onBoundaryUpload} editingId={editing?.id} />}
          <label className="admin-field"><span>Дата публикации</span><input type="datetime-local" value={draft.scheduledDate} onChange={(event) => update("scheduledDate", event.target.value)} /></label>
          <label className="admin-publish-toggle"><input type="checkbox" checked={draft.published} onChange={(event) => update("published", event.target.checked)} /><span><b>Опубликовать</b><small>Материал будет виден читателям</small></span></label>
          <label className="admin-field admin-span-two"><span>Дополнительные данные · JSON</span><textarea className="admin-json-input" rows={4} value={draft.data} onChange={(event) => update("data", event.target.value)} spellCheck={false} /></label>
        </div>
        <footer><button type="button" className="admin-button" onClick={onClose}>Отмена</button><button className="admin-button admin-button-primary" type="submit" disabled={pending || uploading}>{pending ? "Сохранение…" : <><Check size={15} /> Сохранить</>}</button></footer>
      </form>
    </section>
  </div>;
}

function AtlasMapClick({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (event) => onPick(event.latlng.lat, event.latlng.lng) });
  return null;
}
function GeoJsonPreviewFit({ data }: { data: unknown }) {
  const map = useMap();
  useEffect(() => {
    try {
      const bounds = createGeoJSON(data as GeoJSON.GeoJsonObject).getBounds();
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [18, 18], maxZoom: 7 });
    } catch { /* invalid preview is already prevented before upload */ }
  }, [data, map]);
  return null;
}
function AtlasEditorFields({ draft, setDraft, uploading, onBoundaryUpload, editingId }: {
  draft: ContentDraft; setDraft: (update: (current: ContentDraft) => ContentDraft) => void;
  uploading: boolean; onBoundaryUpload: (file?: File) => Promise<{ path: string; geojson: unknown } | null>;
  editingId?: string;
}) {
  const initialData = (() => { try { return JSON.parse(draft.data || "{}") as Record<string, unknown>; } catch { return {}; } })();
  const detailData = initialData.details && typeof initialData.details === "object" && !Array.isArray(initialData.details)
    ? initialData.details as Record<string, unknown> : {};
  const [placeQuery, setPlaceQuery] = useState("");
  const [submittedPlaceQuery, setSubmittedPlaceQuery] = useState("");
  const [geojsonPreview, setGeojsonPreview] = useState<unknown>(null);
  const placeParams = { q: submittedPlaceQuery.trim().length >= 2 ? submittedPlaceQuery.trim() : "__" };
  const placeResults = useSearchPlaces(placeParams, { query: { queryKey: getSearchPlacesQueryKey(placeParams), enabled: submittedPlaceQuery.trim().length >= 2 } });
  const change = (field: string, value: unknown) => setDraft((current) => {
    let data: Record<string, unknown> = {};
    try { data = JSON.parse(current.data || "{}") as Record<string, unknown>; } catch { /* repair malformed data while editing */ }
    const next = { ...data };
    if (value === undefined || value === null || value === "") delete next[field];
    else next[field] = value;
    return { ...current, data: JSON.stringify(next, null, 2) };
  });
  const pickPlace = (place: { name: string; latitude: number; longitude: number }) => {
    setDraft((current) => {
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(current.data || "{}") as Record<string, unknown>; } catch { /* repair malformed data while editing */ }
      return { ...current, data: JSON.stringify({ ...data, placeName: place.name, latitude: place.latitude, longitude: place.longitude }, null, 2) };
    });
    setPlaceQuery("");
    setSubmittedPlaceQuery("");
  };
  const field = (name: string, label: string, type: string = "text") => <label className="admin-field"><span>{label}</span><input type={type} value={initialData[name] == null ? "" : String(initialData[name])} onChange={(event) => change(name, type === "number" ? (event.target.value === "" ? undefined : Number(event.target.value)) : event.target.value)} /></label>;
  if (draft.kind === "atlas_item") return <>
    <div className="admin-atlas-fields admin-span-two"><div className="admin-atlas-title"><MapPin size={15} /><b>Атлас · материал</b><span>Поля для редакционной карты</span></div>
      <label className="admin-field"><span>Категория</span><select value={String(initialData.category || "event")} onChange={(event) => change("category", event.target.value)}>{["event","literature","painting","sculpture","architecture","music","science","invention","person","other"].map((value) => <option key={value} value={value}>{({event:"Событие",literature:"Литература",painting:"Живопись",sculpture:"Скульптура",architecture:"Архитектура",music:"Музыка",science:"Наука",invention:"Изобретение",person:"Личность",other:"Другое"} as Record<string,string>)[value]}</option>)}</select></label>
      <label className="admin-field"><span>Тип даты</span><select value={String(initialData.dateType || "")} onChange={(event) => change("dateType", event.target.value)}><option value="">Не указан</option><option value="creation">Создание</option><option value="publication">Публикация</option><option value="discovery">Открытие</option><option value="event">Событие</option><option value="construction">Строительство</option><option value="period">Период</option><option value="other">Другое</option></select></label>
      <label className="admin-field"><span>Точность даты</span><select value={String(initialData.datePrecision || "")} onChange={(event) => change("datePrecision", event.target.value)}><option value="">Не указана</option><option value="exact">Точная</option><option value="approximate">Приблизительная</option><option value="decade">Десятилетие</option><option value="century">Век / период</option><option value="range">Диапазон</option></select></label>
      {field("startYear","Начальный год","number")}{field("endYear","Конечный год","number")}
      {field("placeName","Название места")}{field("placeType","Тип места")}
      {field("latitude","Широта","number")}{field("longitude","Долгота","number")}
      <label className="admin-field admin-span-two"><span>Найти место</span><div className="admin-atlas-place-search"><Search size={14} /><input value={placeQuery} onChange={(event) => { setPlaceQuery(event.target.value); setSubmittedPlaceQuery(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (placeQuery.trim().length >= 2) setSubmittedPlaceQuery(placeQuery.trim()); } }} placeholder="Название города или места" autoComplete="off" data-testid="input-admin-atlas-place" /><button type="button" className="admin-atlas-search-btn" onClick={() => { if (placeQuery.trim().length >= 2) setSubmittedPlaceQuery(placeQuery.trim()); }} data-testid="button-admin-atlas-place-search">Найти</button></div>
        {submittedPlaceQuery.trim().length >= 2 && <div className="admin-atlas-place-results">{placeResults.isLoading ? <span>Ищем…</span> : placeResults.isError ? <span>Поиск мест недоступен. <button type="button" onClick={() => void placeResults.refetch()}>Повторить</button></span> : placeResults.data?.length ? placeResults.data.map((place, index) => <button type="button" key={`${place.name}-${index}`} onClick={() => pickPlace(place)}><MapPin size={13} />{place.name}<small>{place.latitude.toFixed(4)}, {place.longitude.toFixed(4)}</small></button>) : <span>Места не найдены</span>}</div>}
      </label>
      <div className="admin-atlas-map-wrap admin-span-two"><div className="admin-atlas-map-label">Кликните по карте, чтобы поставить координаты</div><MapContainer center={[Number(initialData.latitude) || 20, Number(initialData.longitude) || 0]} zoom={Number.isFinite(Number(initialData.latitude)) ? 5 : 1} scrollWheelZoom className="admin-atlas-map">
        <TileLayer attribution='&copy; OpenStreetMap contributors' url={mapTileUrl} />
        <AtlasMapClick onPick={(lat, lng) => pickPlace({ name: String(initialData.placeName || ""), latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) })} />
        {Number.isFinite(Number(initialData.latitude)) && Number.isFinite(Number(initialData.longitude)) && <CircleMarker center={[Number(initialData.latitude), Number(initialData.longitude)]} radius={7} pathOptions={{ color:"#6e8658", fillColor:"#a3d95d", fillOpacity:.9 }} />}
      </MapContainer></div>
      <label className="admin-field admin-span-two"><span>Контекст</span><textarea rows={3} value={String(initialData.context || "")} onChange={(event) => change("context", event.target.value)} placeholder="Редакционная справка о материале" /></label>
      {(atlasDetailFields[String(initialData.category || "event")] || []).map(({ key, label }) => <label className="admin-field" key={key}><span>{label}</span><input type={["publicationYear","birthYear","deathYear"].includes(key) ? "number" : "text"} value={detailData[key] == null ? "" : String(detailData[key])} onChange={(event) => change("details", { ...detailData, [key]: ["publicationYear","birthYear","deathYear"].includes(key) ? (event.target.value === "" ? undefined : Number(event.target.value)) : event.target.value })} /></label>)}
      <div className="admin-span-two"><AtlasSourceFields value={initialData.sources} onChange={(sources) => change("sources", sources)} /></div>
      <div className="admin-span-two"><AtlasRelatedFields value={initialData.relatedItems} onChange={(items) => change("relatedItems", items)} excludeId={editingId} /></div>
      <p className="admin-atlas-help admin-span-two">Без координат материал останется доступен в редакционной выдаче атласа, но не появится маркером на карте. Точную и приблизительную датировку задавайте отдельно.</p>
    </div>
  </>;
  if (draft.kind === "atlas_era") return <div className="admin-atlas-fields admin-span-two">
    <div className="admin-atlas-title"><MapPin size={15} /><b>Атлас · эпоха</b><span>Период, доступный в фильтре времени</span></div>
    {field("startYear","Начальный год","number")}{field("endYear","Конечный год","number")}{field("geographicArea","Географическая область")}
    <div className="admin-span-two"><AtlasSourceFields value={initialData.sources} onChange={(sources) => change("sources", sources)} /></div>
  </div>;
  return <BoundaryEditorFields initialData={initialData} change={change} uploading={uploading} onBoundaryUpload={onBoundaryUpload} setGeojsonPreview={setGeojsonPreview} geojsonPreview={geojsonPreview} field={field} />;
}
function AtlasSourceFields({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const sources = Array.isArray(value)
    ? value.filter((source) => !!source && typeof source === "object" && !Array.isArray(source)).map((source) => {
        const record = source as Record<string, unknown>;
        return {
          label: typeof record.label === "string" ? record.label : "",
          url: typeof record.url === "string" ? record.url : "",
        };
      })
    : [];
  const update = (index: number, field: "label" | "url", nextValue: string) => {
    onChange(sources.map((source, i) => i === index ? { ...source, [field]: nextValue } : source));
  };
  return <div className="admin-atlas-sources">
    <div className="admin-atlas-sources-heading"><b>Источники</b><button type="button" className="admin-button" onClick={() => onChange([...sources, { label: "", url: "" }])}><Plus size={14} /> Добавить источник</button></div>
    {sources.length === 0 && <p className="admin-atlas-help">Добавьте название источника и ссылку. Для публикации нужен хотя бы один заполненный источник.</p>}
    {sources.map((source, index) => <div className="admin-atlas-source-row" key={index}>
      <label className="admin-field"><span>Название источника</span><input value={source.label || ""} onChange={(event) => update(index, "label", event.target.value)} placeholder="Например, музейный каталог" /></label>
      <label className="admin-field"><span>Ссылка на источник</span><input type="url" value={source.url || ""} onChange={(event) => update(index, "url", event.target.value)} placeholder="https://" /></label>
      <button type="button" className="admin-icon-button" aria-label="Удалить источник" title="Удалить источник" onClick={() => onChange(sources.filter((_, i) => i !== index))}><X size={15} /></button>
    </div>)}
  </div>;
}

function AtlasRelatedFields({ value, onChange, excludeId }: {
  value: unknown; onChange: (value: unknown) => void; excludeId?: string;
}) {
  const [searchText, setSearchText] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const params = { kind: "atlas_item" as const, q: submittedSearch, page: 1, pageSize: 8 };
  const results = useListAdminContent(params, {
    query: {
      queryKey: getListAdminContentQueryKey(params),
      enabled: submittedSearch.trim().length >= 2,
    },
  });
  const relations = Array.isArray(value)
    ? value.filter((item): item is { id: string; relation: string } =>
        !!item && typeof item === "object" &&
        typeof (item as { id?: unknown }).id === "string" &&
        typeof (item as { relation?: unknown }).relation === "string",
      )
    : [];
  const candidates = (results.data ?? []).filter(
    (item) => item.id !== excludeId && !relations.some((entry) => entry.id === item.id),
  );
  const add = (item: ContentItem) => {
    if (item.id === excludeId || relations.some((entry) => entry.id === item.id)) return;
    onChange([...relations, { id: item.id, relation: "связанный материал" }]);
  };
  return <div className="admin-atlas-related">
    <div className="admin-atlas-sources-heading"><b>Связанные материалы</b></div>
    <div className="admin-atlas-related-search">
      <input value={searchText} onChange={(event) => { setSearchText(event.target.value); setSubmittedSearch(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (searchText.trim().length >= 2) setSubmittedSearch(searchText.trim()); } }} placeholder="Найти запись Атласа по названию" aria-label="Найти связанную запись" />
      <button type="button" className="admin-button" data-testid="button-atlas-related-search" onClick={() => { if (searchText.trim().length >= 2) setSubmittedSearch(searchText.trim()); }}>Искать</button>
    </div>
    {submittedSearch.length >= 2 && <div className="admin-atlas-related-results">
      {results.isLoading ? <span>Ищем записи…</span> : results.isError ? <span>Не удалось выполнить поиск. <button type="button" onClick={() => void results.refetch()}>Повторить</button></span> : candidates.length === 0 ? <span>Совпадений не найдено.</span> : candidates.map((item) => <button type="button" key={item.id} onClick={() => add(item)}><Plus size={13} /><span>{item.title}</span><small>{item.published ? "Опубликован" : "Черновик"}</small></button>)}
    </div>}
    {relations.map((entry, index) => <div className="admin-atlas-related-row" key={`${entry.id}-${index}`}>
      <span className="admin-atlas-related-id">{entry.id}</span>
      <label className="admin-field"><span>Тип связи</span><input value={entry.relation} onChange={(event) => onChange(relations.map((current, i) => i === index ? { ...current, relation: event.target.value } : current))} /></label>
      <button type="button" className="admin-icon-button" aria-label="Удалить связь" title="Удалить связь" onClick={() => onChange(relations.filter((_, i) => i !== index))}><X size={15} /></button>
    </div>)}
  </div>;
}

function BoundaryEditorFields({ initialData, change, uploading, onBoundaryUpload, setGeojsonPreview, geojsonPreview, field }: {
  initialData: Record<string, unknown>; change: (field: string, value: unknown) => void; uploading: boolean;
  onBoundaryUpload: (file?: File) => Promise<{ path: string; geojson: unknown } | null>;
  setGeojsonPreview: (value: unknown) => void; geojsonPreview: unknown;
  field: (name: string, label: string, type?: string) => ReactElement;
}) {
  const boundaryPath = typeof initialData.geojsonPath === "string" ? initialData.geojsonPath : "";
  const [previewPath, setPreviewPath] = useState("");
  const [previewError, setPreviewError] = useState("");
  useEffect(() => {
    if (!boundaryPath) {
      setPreviewPath("");
      setPreviewError("");
      setGeojsonPreview(null);
      return;
    }
    if (boundaryPath === previewPath) return;
    let active = true;
    setPreviewPath(boundaryPath);
    setPreviewError("");
    setGeojsonPreview(null);
    const url = boundaryPath.startsWith("http") ? boundaryPath : `/api/storage${boundaryPath}`;
    void fetch(url).then((response) => {
      if (!response.ok) throw new Error("boundary preview unavailable");
      return response.json();
    }).then((json) => {
      if (active) {
        try {
          if (!isBoundaryGeoJSON(json)) throw new Error("Файл не содержит корректной границы");
          createGeoJSON(json);
          setGeojsonPreview(json);
        } catch (error) {
          setPreviewError(error instanceof Error ? error.message : "Не удалось проверить GeoJSON");
        }
      }
    }).catch(() => { if (active) setPreviewError("Не удалось загрузить GeoJSON для предпросмотра"); });
    return () => { active = false; };
  }, [boundaryPath, previewPath, setGeojsonPreview]);
  return <div className="admin-atlas-fields admin-span-two"><div className="admin-atlas-title"><MapPin size={15} /><b>Атлас · историческая граница</b><span>GeoJSON и временной диапазон</span></div>
    {field("historicalName","Историческое название")}{field("territoryName","Название территории")}{field("startYear","Начальный год","number")}{field("endYear","Конечный год","number")}
    <label className="admin-field admin-span-two"><span>GeoJSON · .geojson или .json, до 8 МБ</span><label className="admin-atlas-upload"><input type="file" accept=".geojson,.json,application/geo+json,application/json" disabled={uploading} onChange={async (event) => { const result = await onBoundaryUpload(event.target.files?.[0]); if (result) { change("geojsonPath", result.path); setGeojsonPreview(result.geojson); } event.currentTarget.value = ""; }} />{uploading ? <LoaderCircle size={15} /> : <UploadCloud size={15} />}{uploading ? "Загрузка…" : initialData.geojsonPath ? "Загрузить новую границу" : "Выбрать файл GeoJSON"}</label></label>
    {Boolean(initialData.geojsonPath) && <p className="admin-atlas-path admin-span-two">Файл: {String(initialData.geojsonPath)}</p>}
    {previewError && <p className="admin-atlas-help admin-span-two" role="alert">{previewError}</p>}
    {Boolean(geojsonPreview) && <div className="admin-atlas-map-wrap admin-span-two"><div className="admin-atlas-map-label">Предпросмотр загруженной границы</div><MapContainer center={[25, 8]} zoom={2} className="admin-atlas-map"><TileLayer attribution='&copy; OpenStreetMap contributors' url={mapTileUrl} /><GeoJSON data={geojsonPreview as GeoJSON.GeoJsonObject} style={{ color:"#8068c8", weight:2, fillColor:"#a995e6", fillOpacity:.22 }} /><GeoJsonPreviewFit data={geojsonPreview} /></MapContainer></div>}
    <div className="admin-span-two"><AtlasSourceFields value={initialData.sources} onChange={(sources) => change("sources", sources)} /></div>
    <label className="admin-field admin-span-two"><span>Примечание редактора</span><textarea rows={2} value={String(initialData.editorNote || "")} onChange={(event) => change("editorNote", event.target.value)} /></label>
  </div>;
}

function SettingsPanel({ query, draft, setDraft, save, pending }: {
  query: ReturnType<typeof useGetAdminSettings>; draft: SiteSettings | null;
  setDraft: (value: SiteSettings | null) => void; save: (event: FormEvent) => void; pending: boolean;
}) {
  if (query.isLoading || !draft) return query.isError ? <QueryError retry={() => void query.refetch()} /> : <LoadingBlocks />;
  return <form className="admin-settings-layout" onSubmit={save}>
    <section className="admin-card admin-settings-card"><div className="admin-card-heading"><div><div className="admin-eyebrow">Основное</div><h2>Настройки пространства</h2><p>Эти параметры задают общие правила для читателей.</p></div><span className="admin-round-icon"><Settings2 size={18} /></span></div>
      <label className="admin-field admin-settings-title"><span>Название сайта</span><input maxLength={120} value={draft.siteTitle} onChange={(event) => setDraft({ ...draft, siteTitle: event.target.value })} required data-testid="input-site-title" /></label>
      <label className="admin-field admin-goal-field"><span>Цель чтения по умолчанию · книг в год</span><input type="number" min={0} max={10000} value={draft.defaultYearlyGoal} onChange={(event) => setDraft({ ...draft, defaultYearlyGoal: Number(event.target.value) })} required data-testid="input-yearly-goal" /></label>
      <div className="admin-settings-divider" />
      <div className="admin-setting-switch"><div><b>Регистрация участников</b><small>Разрешить новым читателям создавать аккаунты</small></div><button type="button" role="switch" aria-checked={draft.registrationEnabled} className={`admin-switch ${draft.registrationEnabled ? "is-on" : ""}`} onClick={() => setDraft({ ...draft, registrationEnabled: !draft.registrationEnabled })} data-testid="toggle-registration"><span /></button></div>
      <div className="admin-setting-switch"><div><b>Режим обслуживания</b><small>Временно ограничить доступ к пространству</small></div><button type="button" role="switch" aria-checked={draft.maintenanceMode} className={`admin-switch ${draft.maintenanceMode ? "is-on is-warning" : ""}`} onClick={() => setDraft({ ...draft, maintenanceMode: !draft.maintenanceMode })} data-testid="toggle-maintenance"><span /></button></div>
      {draft.maintenanceMode && <div className="admin-maintenance-note"><ShieldAlert size={16} /> Режим обслуживания включён. Проверьте доступность сайта перед сохранением.</div>}
    </section>
    <aside className="admin-settings-aside"><div className="admin-settings-aside-mark"><Shield size={19} /></div><div className="admin-eyebrow">Перед сохранением</div><h3>Изменения применятся ко всему Листу</h3><p>Регистрация и режим обслуживания влияют на всех посетителей. Обновите эти параметры только при необходимости.</p><div className="admin-setting-note"><span className="admin-note-dot" />Настройки сохраняются на сервере</div></aside>
    <div className="admin-settings-actions"><span>Последние параметры загружены с сервера</span><button className="admin-button admin-button-primary" type="submit" disabled={pending}>{pending ? "Сохранение…" : <><Check size={15} /> Сохранить настройки</>}</button></div>
  </form>;
}

function AuditPanel({ query, page, setPage }: { query: ReturnType<typeof useListAdminAudit>; page: number; setPage: (page: number) => void }) {
  if (query.isLoading) return <LoadingBlocks />;
  if (query.isError || !query.data) return <QueryError retry={() => void query.refetch()} />;
  const data = query.data as AdminAuditList;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return <section className="admin-card admin-audit-card"><div className="admin-audit-intro"><span className="admin-round-icon"><Shield size={18} /></span><div><b>Прозрачность административных действий</b><small>Записи доступны для просмотра и не могут быть изменены из панели.</small></div></div>
    {data.items.length ? <div className="admin-audit-list">{data.items.map((item) => <article className="admin-audit-row" key={item.id} data-testid={`audit-entry-${item.id}`}><span className="admin-audit-icon"><Activity size={16} /></span><div className="admin-audit-main"><div><b>{item.action}</b><span className="admin-audit-target">{item.targetType}{item.targetId ? ` · ${item.targetId}` : ""}</span></div><p>{item.details || "Дополнительные сведения не указаны"}</p><small>Участник {item.actorId}</small></div><time>{dateLabel(item.createdAt)}</time></article>)}</div> : <EmptyState title="Записей пока нет" text="Привилегированные действия появятся здесь." icon={ClipboardList} />}
    <Pagination page={page} pages={pages} total={data.total} pageSize={data.pageSize} setPage={setPage} />
  </section>;
}
function Pagination({ page, pages, total, pageSize: size, setPage }: { page: number; pages: number; total: number; pageSize: number; setPage: (page: number) => void }) {
  if (total === 0) return null;
  return <footer className="admin-pagination"><span>Показано {Math.min((page - 1) * size + 1, total)}–{Math.min(page * size, total)} из {countLabel(total)}</span><div><button onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1} aria-label="Предыдущая страница" data-testid="pagination-previous"><ArrowLeft size={15} /></button><span>Страница <b>{page}</b> из {pages}</span><button onClick={() => setPage(Math.min(pages, page + 1))} disabled={page >= pages} aria-label="Следующая страница" data-testid="pagination-next"><ArrowRight size={15} /></button></div></footer>;
}
function EmptyState({ title, text, icon: Icon }: { title: string; text: string; icon: typeof Activity }) {
  return <div className="admin-empty-state"><span><Icon size={21} /></span><h3>{title}</h3><p>{text}</p></div>;
}
function LoadingBlocks() {
  return <div className="admin-loading-blocks" aria-label="Загрузка"><div className="admin-skeleton-grid">{[1, 2, 3].map((item) => <div className="admin-skeleton" key={item} />)}</div><div className="admin-skeleton admin-skeleton-wide" /><div className="admin-skeleton admin-skeleton-wide" /></div>;
}
