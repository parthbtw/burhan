import "server-only";
// The server's Supabase client. It uses the secret key, which bypasses Row Level Security,
// so it must never be imported by browser code ("server-only" makes the build fail if it is).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const CLIENT_KEY = Symbol.for("burhan.supabase.server");
type GlobalWithClient = typeof globalThis & {
  [CLIENT_KEY]?: { url: string; key: string; client: SupabaseClient };
};

export function serverClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set.",
    );
  }
  const holder = globalThis as GlobalWithClient;
  const cached = holder[CLIENT_KEY];
  if (cached && cached.url === url && cached.key === key) return cached.client;
  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { headers: { "x-client-info": "burhan-web-server" } },
  });
  holder[CLIENT_KEY] = { url, key, client };
  return client;
}

// Calls a database function and returns its JSON result, or throws with a short message.
// The error never carries row content.
export async function rpc<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await serverClient().rpc(name, args);
  if (error) {
    const failure = new Error(
      `Database call ${name} failed: ${error.code ?? "unknown"}`,
    );
    failure.name = "DatabaseError";
    throw failure;
  }
  return data as T;
}
