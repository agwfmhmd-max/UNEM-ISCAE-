// Private bridge for the test deployment. Pin the public signing key, never a service secret.
// When rotating Web Push credentials, redeploy this function with the new *public* key.
const publicKey =
  "BDfXdUR_hw7FOwudBn9pqBnzKRj6h8qDVEYUTCXU8B6VaYJPEwscOv-iAU5Y3x9uWRpxVsQ8rxawDWSXgUynJ08";
const decode = (str: string) =>
  Uint8Array.from(atob(str.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const verifier = crypto.subtle.importKey(
  "raw",
  decode(publicKey),
  { name: "ECDSA", namedCurve: "P-256" },
  false,
  ["verify"],
);
const headers = { "Cache-Control": "private, no-store", "Content-Type": "application/json" };
const deny = () => new Response("{}", { status: 403, headers });
Deno.serve(async (req: Request) => {
  if (req.method !== "POST" || Number(req.headers.get("Content-Length")) > 512) return deny();
  try {
    const signature = req.headers.get("x-voice-signature") || "";
    if (!/^[a-zA-Z0-9_-]{86}$/.test(signature)) return deny();
    const body = await req.text();
    if (body.length > 512) return deny();
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      await verifier,
      decode(signature),
      new TextEncoder().encode(body),
    );
    if (!valid) return deny();
    const { aud, at, receipt, test, moderators = false } = JSON.parse(body);
    if (
      aud !== "UNEM-ISCAE-T/voice-delivery/v1" ||
      !Number.isSafeInteger(at) ||
      Math.abs(Date.now() - at) > 30000 ||
      typeof test !== "boolean" ||
      typeof moderators !== "boolean" ||
      (test && moderators) ||
      typeof receipt !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(receipt)
    )
      return deny();

    // A one-time database receipt fixes the recipient. Never accept student IDs or push targets.
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const url = Deno.env.get("SUPABASE_URL");
    if (!key || !url) throw Error();
    const routine = moderators
      ? "voice_moderator_delivery"
      : test
        ? "voice_test_delivery"
        : "voice_delivery";
    const result = await fetch(url + "/rest/v1/rpc/" + routine, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6500),
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_receipt: receipt }),
    });
    if (!result.ok) throw Error();
    const targets = await result.json();
    if (!Array.isArray(targets)) throw Error();
    return Response.json(targets, { headers });
  } catch {
    return new Response("{}", { status: 503, headers });
  }
});
