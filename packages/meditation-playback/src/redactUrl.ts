/**
 * Redact a URL for logging and telemetry: strips the query string and fragment, so a signed
 * download URL's access token never reaches device logs, reporter breadcrumbs, or error extras.
 * Returns just origin + path.
 */
export function redactUrl(url: string | undefined | null): string | undefined {
  if (url == null) return undefined;
  const stripped = url.split(/[?#]/, 1)[0] ?? '';
  return stripped || '[redacted]';
}
