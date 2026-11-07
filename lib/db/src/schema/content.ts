import {
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { usersTable } from "./access";

export type ManagedContentKind =
  | "course"
  | "lesson"
  | "quiz"
  | "picture_of_day"
  | "card_of_day"
  | "atlas_item"
  | "atlas_era"
  | "atlas_boundary";

export const managedContentTable = pgTable("managed_content", {
  id: text("id").primaryKey(),
  kind: text("kind").$type<ManagedContentKind>().notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  body: text("body").notNull().default(""),
  imagePath: text("image_path").notNull().default(""),
  published: boolean("published").notNull().default(false),
  scheduledDate: date("scheduled_date", { mode: "string" }),
  sortOrder: integer("sort_order").notNull().default(0),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  createdBy: text("created_by").references(() => usersTable.id, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => usersTable.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
