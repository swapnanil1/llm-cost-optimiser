import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { cookies } from "next/headers";

// Cookie-scoped client. Privileged report writes use src/lib/db/server.ts.
export function createClient(store: Awaited<ReturnType<typeof cookies>>) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll(values) {
          try {
            for (const { name, value, options } of values) {
              store.set(name, value, options);
            }
          } catch {
            // Server Components have read-only cookies. Proxy handles refresh.
          }
        },
      },
    },
  );
}
