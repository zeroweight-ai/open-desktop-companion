const http = require("node:http");
const { createHash, randomBytes, randomUUID } = require("node:crypto");

// OpenAI accepts UUIDv4 host IDs as URNs. Early installs stored only the UUID.
function hostId(value = randomUUID()) {
  const uuid = value.replace(/^urn:uuid:/, "");
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      uuid,
    )
  )
    throw new Error("Invalid local host ID");
  return "urn:uuid:" + uuid;
}

const random = () => randomBytes(32).toString("base64url");
const issuer = "https://auth.openai.com",
  resource = "https://api.openai.com/v1";
const direct = "chatgpt.tokens.use.direct";
async function json(url, opts = {}) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    ...opts,
  });
  if (!response.ok) throw Error("Provider request failed");
  return response.json();
}
const token = (params) =>
  json(issuer + "/api/accounts/oauth/token", {
    method: "POST",
    body: new URLSearchParams({ ...params, resource }),
  });
function authorize(provider, open, host, previous, signal) {
  const state = random(),
    nonce = random(),
    verifier = random();
  const router = provider === "OpenRouter";
  if (!router) host = hostId(host);
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    function finish(error, result) {
      server.close();
      server.closeIdleConnections();
      signal.removeEventListener("abort", cancel);
      if (error) reject(error);
      else resolve(result);
    }
    const cancel = () => finish(Error("Canceled"));
    if (signal.aborted) return reject(Error("Canceled"));
    signal.addEventListener("abort", cancel, { once: true });
    server.once("error", finish);
    server.listen(0, "127.0.0.1", () => {
      if (signal.aborted) {
        server.close();
        return;
      }
      const authority = "127.0.0.1:" + server.address().port;
      const path = "/auth/callback" + (router ? "/" + state : "");
      const redirect_uri = "http://" + authority + path;
      const pkce = {
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        code_challenge_method: "S256",
      };
      const auth = new URL(
        router
          ? "https://openrouter.ai/auth"
          : issuer + "/api/accounts/authorize",
      );
      auth.search = new URLSearchParams(
        router
          ? { ...pkce, callback_url: redirect_uri, key_label: "ZeroWeight AI" }
          : {
              ...pkce,
              redirect_uri,
              resource,
              state,
              nonce,
              response_type: "code",
              ext_agent_host_id: host,
              scope:
                "openid profile email offline_access resource.invoke " + direct,
              ...(previous
                ? {
                    client_id: previous.client,
                    id_token_hint: previous.id_token,
                  }
                : {
                    client_id: "dynamic_agent_client",
                    agent_name_hint: "ZeroWeight AI",
                  }),
            },
      );
      server.on("request", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Connection", "close");
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        let url;
        try {
          url = new URL(req.url, redirect_uri);
        } catch {
          return res.writeHead(400).end();
        }
        const q = url.searchParams;
        if (
          req.method !== "GET" ||
          req.headers.host !== authority ||
          url.host !== authority ||
          url.pathname !== path ||
          (!router && q.get("state") !== state)
        )
          return res.writeHead(403).end();
        const client = q.get("client_id") || previous?.client;
        if (
          !q.get("code") ||
          q.has("error") ||
          (!router &&
            (!client ||
              client === "dynamic_agent_client" ||
              (previous && client !== previous.client)))
        ) {
          res.end("Sign-in declined. Return to ZeroWeight AI.");
          return finish(Error("Denied"));
        }
        res.end(
          "Return to ZeroWeight AI to finish connecting. You can close this tab.",
        );
        finish(null, {
          client,
          nonce,
          code: q.get("code"),
          redirect_uri,
          code_verifier: verifier,
        });
      });
      open(auth.href).catch(finish);
    });
  });
}
async function connect(provider, open, host, previous, signal) {
  const { client, nonce, ...grant } = await authorize(
    provider,
    open,
    host,
    previous,
    signal,
  );
  signal.throwIfAborted();
  if (provider === "OpenRouter") {
    const { key } = await json("https://openrouter.ai/api/v1/auth/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: grant.code,
        code_verifier: grant.code_verifier,
        code_challenge_method: "S256",
      }),
    });
    if (!key) throw Error();
    return { access_token: key };
  }
  const t = await token({
    ...grant,
    client_id: client,
    grant_type: "authorization_code",
  });
  const { jwtVerify, createRemoteJWKSet } = await import("jose");
  const discovery = await json(issuer + "/.well-known/openid-configuration");
  if (
    discovery.issuer !== issuer ||
    new URL(discovery.jwks_uri).protocol !== "https:"
  )
    throw Error();
  const { payload } = await jwtVerify(
    t.id_token,
    createRemoteJWKSet(new URL(discovery.jwks_uri)),
    { issuer, audience: client, requiredClaims: ["exp", "sub"] },
  );
  if (
    payload.nonce !== nonce ||
    (previous && previous.sub !== payload.sub) ||
    !t.access_token ||
    !t.scope?.split(" ").includes(direct)
  )
    throw Error();
  const catalog = await json(resource + "/models", {
    headers: { Authorization: "Bearer " + t.access_token },
  });
  const models = catalog.models
    .filter((m) => m.visibility === "list")
    .map((m) => ({ name: m.display_name, slug: m.slug }));
  if (!models.length) throw Error();
  return {
    ...t,
    client,
    sub: payload.sub,
    models,
    expires: Date.now() + 1000 * t.expires_in,
  };
}
async function refresh(record) {
  if (record.expires > Date.now() + 60000) return record;
  const t = await token({
    grant_type: "refresh_token",
    client_id: record.client,
    refresh_token: record.refresh_token,
  });
  if (!t.access_token || (t.scope && !t.scope.split(" ").includes(direct)))
    throw Error();
  return { ...record, ...t, expires: Date.now() + 1000 * t.expires_in };
}
async function revoke(record) {
  if (!record?.refresh_token) return;
  const { revocation_endpoint } = await json(
    issuer + "/.well-known/openid-configuration",
  );
  if (new URL(revocation_endpoint).protocol !== "https:") throw Error();
  const res = await fetch(revocation_endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    body: new URLSearchParams({
      token: record.refresh_token,
      client_id: record.client,
      token_type_hint: "refresh_token",
    }),
  });
  if (!res.ok) throw Error();
}
module.exports = { hostId, authorize, connect, refresh, revoke };
