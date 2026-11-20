// Cloudflare Email Worker: bank alerts forwarded to <token>@<your domain> are passed
// to Meowfee, which adds them as transactions (see deploy/email-worker/README.md).
// Variables: MEOWFEE_URL (https://meowfee.com) and HOOK_SECRET (= MEOWFEE_EMAIL_HOOK_SECRET).
export default {
  async email(message, env) {
    if (message.rawSize > 2_000_000) return message.setReject("Message too large");
    const raw = await new Response(message.raw).arrayBuffer();
    const r = await fetch(`${env.MEOWFEE_URL.replace(/\/$/, "")}/hooks/email`, {
      method: "POST",
      headers: { "content-type": "message/rfc822", "x-meowfee-hook": env.HOOK_SECRET, "x-meowfee-to": message.to },
      body: raw,
    });
    if (r.status === 404) message.setReject("Unknown address");
    else if (!r.ok) throw new Error(`Meowfee answered ${r.status}`);   // Cloudflare retries later
  },
};
