import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { authorize, connect, hostId } from "../desktop/auth.cjs";
import audio from "../desktop/router-audio.cjs";

const legacyHost = "f01a2c26-faad-48c2-9154-a318ec62dc77";
test("host IDs preserve existing UUIDs and remain stable after migration", () => {
  const fresh = hostId();
  assert.match(fresh, /^urn:uuid:[0-9a-f-]{14}4[0-9a-f-]{21}$/);
  assert.equal(hostId(fresh), fresh);
  assert.equal(hostId(legacyHost), "urn:uuid:" + legacyHost);
  assert.throws(() => hostId("invalid"));
});

test("ChatGPT browser callback binds state, issued client, nonce and PKCE", async () => {
  let params;
  const grant = await authorize(
    "OpenAI",
    async (href) => {
      const url = new URL(href);
      params = url.searchParams;
      assert.equal(url.hostname, "auth.openai.com");
      assert.equal(params.get("ext_agent_host_id"), "urn:uuid:" + legacyHost);
      const cb = new URL(params.get("redirect_uri"));
      assert.equal(cb.hostname, "127.0.0.1");
      cb.search = new URLSearchParams({
        code: "example",
        state: "bad",
        client_id: "issued",
      });
      assert.equal((await fetch(cb)).status, 403);
      cb.searchParams.set("state", params.get("state"));
      assert.equal((await fetch(cb)).status, 200);
    },
    legacyHost,
    null,
    AbortSignal.timeout(3000),
  );
  assert.equal(grant.client, "issued");
  assert.equal(grant.nonce, params.get("nonce"));
  assert.equal(
    params.get("code_challenge"),
    createHash("sha256").update(grant.code_verifier).digest("base64url"),
  );
});
test("browser denial never exchanges a code", async () => {
  await assert.rejects(
    authorize(
      "OpenAI",
      async (href) => {
        const q = new URL(href).searchParams;
        const cb = new URL(q.get("redirect_uri"));
        cb.search = new URLSearchParams({
          state: q.get("state"),
          error: "access_denied",
        });
        await fetch(cb);
      },
      hostId(),
      null,
      AbortSignal.timeout(3000),
    ),
    /Denied/,
  );
});
test("OpenRouter exchanges only the local browser code with the matching verifier", async (t) => {
  const local = fetch;
  let challenge;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://openrouter.ai/api/v1/auth/keys");
    const { code, code_verifier } = JSON.parse(opts.body);
    assert.equal(code, "stub");
    assert.equal(
      createHash("sha256").update(code_verifier).digest("base64url"),
      challenge,
    );
    return Response.json({ key: "test" });
  });
  const result = await connect(
    "OpenRouter",
    async (href) => {
      const q = new URL(href).searchParams;
      challenge = q.get("code_challenge");
      await local(q.get("callback_url") + "?code=stub");
    },
    legacyHost,
    null,
    AbortSignal.timeout(3000),
  );
  assert.equal(result.access_token, "test");
});
test("OpenRouter holds WAV until release and decodes streamed MP3 into PCM", async (t) => {
  const events = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const data = JSON.parse(opts.body);
    if (url.endsWith("/transcriptions")) {
      const wav = Buffer.from(data.input_audio.data, "base64");
      assert.equal(wav.toString("ascii", 0, 4), "RIFF");
      assert.equal(wav.readUInt32LE(40), 320);
      return Response.json({ text: "hello" });
    }
    assert.equal(data.input, "hello there");
    // Four silent MPEG-1 Layer III frames, split inside a frame.
    const frame = Buffer.alloc(417);
    frame.set([0xff, 0xfb, 0x90, 0xc0]);
    const mp3 = Buffer.concat([frame, frame, frame, frame]);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(mp3.subarray(0, 20));
          controller.enqueue(mp3.subarray(20));
          controller.close();
        },
      }),
    );
  });
  for (const lane of ["mic", "out"]) {
    const write = audio(
      { lane, fail: () => assert.fail() },
      "test",
      (kind, data, index, rate) => {
        if (kind === "pcm") {
          assert.equal(rate, 44100);
          assert.equal(data.length, 4608 * 2);
        }
        events.push(kind);
      },
      () => {},
    );
    await write({
      kind: "write",
      data: lane === "mic" ? new Uint8Array(320) : "hello ",
    });
    if (lane === "mic") assert.equal(events.length, 0);
    await write({ kind: "finish", data: lane === "out" ? "there" : null });
  }
  assert.deepEqual(events, ["final", "pcm", "done"]);
});
test("ChatGPT verifies signed identity, nonce, plan consent and visible model list", async (t) => {
  const { generateKeyPair, exportJWK, SignJWT } = await import("jose");
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  const local = fetch;
  let nonce, scenario;
  const issuer = "https://auth.openai.com";
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (String(url).endsWith("/token")) {
      if (scenario === "offline")
        throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
      const id_token = await new SignJWT({
        nonce: scenario === "wrongNonce" ? "bad" : nonce,
      })
        .setProtectedHeader({ alg: "RS256" })
        .setSubject("fixture")
        .setIssuer(issuer)
        .setAudience("issued")
        .setExpirationTime(scenario === "expired" ? "-1m" : "1m")
        .sign(privateKey);
      return Response.json({
        access_token: "stub",
        expires_in: 3600,
        id_token,
        scope:
          scenario === "identityOnly"
            ? "openid"
            : "openid chatgpt.tokens.use.direct",
      });
    }
    if (String(url).endsWith("openid-configuration"))
      return Response.json({ issuer, jwks_uri: issuer + "/test-keys" });
    if (String(url).endsWith("/test-keys"))
      return Response.json({ keys: [jwk] });
    assert.equal(url, "https://api.openai.com/v1/models");
    assert.equal(opts.headers.Authorization, "Bearer stub");
    if (scenario === "refused") return new Response("", { status: 403 });
    if (scenario === "noModels") return Response.json({ models: [] });
    return Response.json({
      models: [
        { visibility: "list", slug: "visible", display_name: "Model" },
        { visibility: "hide", slug: "hidden" },
      ],
    });
  });
  const login = () =>
    connect(
      "OpenAI",
      async (href) => {
        const q = new URL(href).searchParams;
        nonce = q.get("nonce");
        const cb = new URL(q.get("redirect_uri"));
        cb.search = new URLSearchParams({
          code: "test",
          client_id: "issued",
          state: q.get("state"),
        });
        await local(cb);
      },
      legacyHost,
      null,
      AbortSignal.timeout(3500),
    );
  const result = await login();
  assert.deepEqual(result.models, [{ name: "Model", slug: "visible" }]);
  // Each failure names its step, so a generic message never hides the cause.
  for (const [name, failed, code] of [
    ["wrongNonce", "service", "identity-nonce"],
    ["identityOnly", "plan", "scope"],
    ["expired", "clock", "identity-ERR_JWT_EXPIRED"],
    ["offline", "network", "token-ECONNRESET"],
    ["refused", "service", "models-403"],
    ["noModels", "models", "models-none"],
  ]) {
    scenario = name;
    await assert.rejects(login(), { failed, code });
  }
});
