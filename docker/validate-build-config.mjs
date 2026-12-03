function isPublicSupabaseKey(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;

  try {
    const payload = Buffer.from(key.split(".")[1], "base64url").toString(
      "utf8",
    );
    // Для проектов Supabase с ключами старого формата.
    return JSON.parse(payload)?.role === "anon";
  } catch {
    return false;
  }
}

const rawUrl = process.env.VITE_SUPABASE_URL?.trim() ?? "";
const url = URL.parse(rawUrl);
if (
  !url ||
  !/^https?:\/\/[^/]/.test(rawUrl) ||
  url.username ||
  url.password ||
  url.search ||
  url.hash
) {
  console.error(
    "VITE_SUPABASE_URL должен быть абсолютным HTTP(S) URL без учётных данных, query и fragment.",
  );
  process.exitCode = 1;
}

if (!isPublicSupabaseKey(process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "")) {
  console.error(
    "VITE_SUPABASE_PUBLISHABLE_KEY должен содержать publishable key или ключ с ролью anon.",
  );
  process.exitCode = 1;
}
