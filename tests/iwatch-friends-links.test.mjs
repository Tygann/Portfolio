import assert from "node:assert/strict";
import { test } from "node:test";
import { onRequest } from "../functions/iwatch/friends/[[path]].js";

const token = "ab0123456789cdff".repeat(2);
const call = (path, method = "GET") => onRequest({
  request: new Request("https://tylerkeegan.com/iwatch/friends/" + path, { method }),
});

test("Friends fallback is generic and private", async () => {
  const invite = call("invite/" + token + "?ignored=" + token);
  const card = call("card/" + token);
  for (const response of [invite, card]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
    assert.match(response.headers.get("X-Robots-Tag"), /noindex/);
    assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
  }
  const html = await invite.text();
  assert.equal(await card.text(), html);
  assert.ok(!html.includes(token));
  assert.doesNotMatch(html, /<script|<img|https?:\/\//i);
});

test("Friends fallback restricts paths and methods", async () => {
  for (const path of [
    "invite/" + token.slice(1), "invite/" + token + "b", "card/" + token.toUpperCase(),
    "other/" + token, "card/" + token + "/", "card/" + token + "/x", "card/%61" + token.slice(1),
  ]) assert.equal(call(path).status, 404, path);
  const head = call("card/" + token, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(call("card/" + token, "POST").status, 405);
});
