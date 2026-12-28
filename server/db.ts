import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../shared/schema.js";
import { SQL_TABELA_CONVERSAS } from "./conversasCadastro.js";
import { SQL_TABELA_MAPAS_RESERVA } from "./mapaReservas.js";
import { SQL_RESERVA_AUTOMATICA } from "./reservaAutomatica.js";
const { Pool } = pg;

const rawDbUrl = process.env.DATABASE_URL;
const isPgUrl = !!rawDbUrl && (rawDbUrl.startsWith("postgres://") || rawDbUrl.startsWith("postgresql://"));

export let isDbAvailable = false;

export const pool = new Pool({
  connectionString: isPgUrl ? rawDbUrl : undefined,
  ssl: process.env.NODE_ENV === "production" && isPgUrl && !rawDbUrl.includes("localhost")
    ? { rejectUnauthorized: false }
    : false,
  connectionTimeoutMillis: 2000,
  idleTimeoutMillis: 10000,
});

pool.on("error", () => {
  isDbAvailable = false;
});

export const db = drizzle(pool, { schema });

export async function initDatabaseTables() {
  if (!isPgUrl) {
    console.log("[DB] No valid PostgreSQL DATABASE_URL configured. Running with Supabase and file storage.");
    isDbAvailable = false;
    return;
  }
  try {
    const client = await pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS "local_users" (
          "id" text PRIMARY KEY,
          "email" text NOT NULL UNIQUE,
          "password_hash" text NOT NULL,
          "is_admin" boolean NOT NULL DEFAULT false,
          "permissions" jsonb DEFAULT '{}',
          "profile" jsonb DEFAULT '{}',
          "created_at" timestamp DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS "empreendimentos" (
          "id" text PRIMARY KEY,
          "user_id" text NOT NULL,
          "data" jsonb NOT NULL,
          "created_at" timestamp DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS "clientes" (
          "id" text PRIMARY KEY,
          "user_id" text NOT NULL,
          "data" jsonb NOT NULL,
          "created_at" timestamp DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS "vendas" (
          "id" text PRIMARY KEY,
          "user_id" text NOT NULL,
          "data" jsonb NOT NULL,
          "created_at" timestamp DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS "app_config" (
          "user_id" text PRIMARY KEY,
          "data" jsonb NOT NULL DEFAULT '{"theme":"standard"}',
          "created_at" timestamp DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS "sessions" (
          "sid" varchar PRIMARY KEY,
          "sess" jsonb NOT NULL,
          "expire" timestamp NOT NULL
        );

        CREATE TABLE IF NOT EXISTS "users" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
          "email" varchar UNIQUE,
          "first_name" varchar,
          "last_name" varchar,
          "profile_image_url" varchar,
          "created_at" timestamp DEFAULT now(),
          "updated_at" timestamp DEFAULT now()
        );
      `);
      isDbAvailable = true;
      // Tabela do histórico de conversas: falha aqui não derruba o resto.
      await client.query(SQL_TABELA_CONVERSAS).catch((e: any) =>
        console.error("[DB] conversas_cadastro:", e?.message || e)
      );
      await client.query(SQL_TABELA_MAPAS_RESERVA).catch((e: any) =>
        console.error("[DB] mapas_reserva:", e?.message || e)
      );
      await client.query(SQL_RESERVA_AUTOMATICA).catch((e: any) =>
        console.error("[DB] reservas_site automatico:", e?.message || e)
      );
      console.log("[DB] PostgreSQL tables ready.");
    } finally {
      client.release();
    }
  } catch (err: any) {
    isDbAvailable = false;
    console.log("[DB] PostgreSQL unavailable, running in in-memory mode.");
  }
}
