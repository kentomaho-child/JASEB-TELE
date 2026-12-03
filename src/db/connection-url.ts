const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function resolveMysqlConnectionUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (
      LOOPBACK_HOSTS.has(parsed.hostname) &&
      !parsed.searchParams.has("allowPublicKeyRetrieval") &&
      !parsed.searchParams.has("ssl")
    ) {
      parsed.searchParams.set("allowPublicKeyRetrieval", "true");
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}
