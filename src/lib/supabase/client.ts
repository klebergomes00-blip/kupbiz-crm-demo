"use client";
import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./config";
export function createClient() {
  const config = getSupabaseConfig();
  if (!config)
    throw new Error("Configure o Supabase antes de conectar o sistema.");
  return createBrowserClient(config.url, config.key);
}
