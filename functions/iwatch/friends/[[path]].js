const routes = /^\/iwatch\/friends\/(?:invite|card)\/[0-9a-f]{32}$/;
const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Open this link in iWatch</title>
<style>:root{color-scheme:light dark;font:1rem/1.6 system-ui}main{max-width:36rem;margin:4rem auto;padding:0 1.25rem}h1{line-height:1.2}</style></head>
<body><main><h1>Open this link in iWatch</h1>
<p>If iWatch is installed, tap the original link from Messages or Mail. If it still opens here, make sure iWatch is up to date.</p>
<p>If you don’t have iWatch, install it first, then return to the original link. This page does not open or verify the link.</p>
<p><a href="/iwatch/">Learn more about iWatch</a></p>
</main></body></html>`;

export function onRequest({ request }) {
  const valid = routes.test(new URL(request.url).pathname);
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  return new Response(request.method === "HEAD" ? null : valid ? page : "Not found", {
    status: valid ? 200 : 404, headers,
  });
}
