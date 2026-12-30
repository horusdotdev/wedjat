import { test, expect, cart } from "./fixtures";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("forwarded reviewer listener exchanges a grant and serves exact byte ranges and inert downloads", async ({
  review,
  home,
  page,
}) => {
  await writeFile(join(home, "sample.html"), "<button>Sample prototype</button>");
  const { items } = await review.publish([
    cart,
    {
      id: "prototype",
      title: "Prototype",
      kind: "proposal",
      variants: [{ id: "trial", title: "Trial", artifacts: ["sample.html"] }],
    },
  ]);
  const [png, html] = items.map((i) => "/api/assets/" + i.variants[0].artifacts[0].id);
  const origin = review.proxy.origin;
  expect(origin).not.toBe(review.origin);
  const client = page.request;
  expect((await client.get(origin + png)).status()).toBe(401);
  expect((await client.get(origin + "/control")).status()).toBe(404);
  const invite = new URLSearchParams(new URL(review.url).hash.slice(1)).get("invite");
  const session = await client.post(origin + "/api/session", {
    headers: { "X-Wedjat": "1" },
    data: { invite },
    maxRedirects: 0,
  });
  expect(session.status()).toBe(200);
  const bytes = await readFile(join(home, "before.png"));
  const range = await client.get(origin + png, { headers: { Range: "bytes=10-41" } });
  expect(range.status()).toBe(206);
  expect(range.headers()["content-range"]).toBe("bytes 10-41/" + bytes.length);
  expect(await range.body()).toEqual(bytes.subarray(10, 42));
  const invalid = await client.get(origin + png, {
    headers: { Range: "bytes=" + bytes.length + "-" },
  });
  expect(invalid.status()).toBe(416);
  const download = await client.get(origin + html);
  expect(download.status()).toBe(200);
  const headers = download.headers();
  expect(headers["content-type"]).toBe("application/octet-stream");
  expect(headers["content-disposition"]).toContain("attachment");
  expect(headers["content-security-policy"]).toContain("sandbox");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  await review.revoke(review.url);
  expect((await client.get(origin + html)).status()).toBe(401);
});
