import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./unem-config";

const url64 = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

// When a site does not hold the database service key, authenticate its server
// with the site's existing Web Push signing identity. Only Supabase can consume
// a receipt and the browser never sees the signature, destinations or keys.
export async function signedVoiceDelivery(
  receipt: string,
  test: boolean,
  publicKey: string,
  privateKey: string,
  moderators = false,
) {
  const point = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
  if (point.length !== 65 || point[0] !== 4) throw Error("invalid configuration");
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: url64(point.slice(1, 33)),
      y: url64(point.slice(33)),
      d: privateKey.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""),
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const body = JSON.stringify({
    aud: "UNEM-ISCAE-T/voice-delivery/v1",
    at: Date.now(),
    receipt,
    test,
    moderators,
  });
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(body),
  );
  return fetch(SUPABASE_URL + "/functions/v1/voice-delivery", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8500),
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: "Bearer " + SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
      "x-voice-signature": url64(new Uint8Array(signature)),
    },
    body,
  });
}
