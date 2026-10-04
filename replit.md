# Лист — книги и искусство

Адаптивное личное пространство, которое объединяет книжный трекер, дневник чтения и короткие уроки с мини-викторинами по искусству.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/folio-museum/` — основной React + Vite веб-сайт.
- `artifacts/folio-museum/src/pages/` — страницы приложения.
- `artifacts/folio-museum/src/components/` — навигация и повторно используемые блоки.
- `artifacts/folio-museum/src/lib/store.tsx` — demo-данные и сохранение пользовательского состояния в localStorage.

## Architecture decisions

- MVP хранит книги, прогресс, дневник, сессии чтения, цели, полки и прохождение уроков только в браузере; аккаунтов и облачной синхронизации нет.
- Внешний каталог книг, платный AI и сторонние API не подключать без отдельного запроса.
- Сохранять обе части продукта вместе: чтение и библиотеку, а также музей, обучение искусству и мини-игры.
- Считать достижения и streak результатом действий пользователя, а не постоянными декоративными числами.

## Product

Пользователь ведёт библиотеку с четырьмя статусами и собственными полками, отмечает прогресс, сохраняет таймер-сессии и записи дневника, изучает демонстрационный курс по Возрождению, проходит викторину и смотрит личную статистику. Демонстрационные данные можно заменить; обложки сжимаются и остаются в localStorage.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
