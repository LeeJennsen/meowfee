# Email forwarding for automatic transactions

Lets people forward bank and card alert emails to `<their token>@<domain>` (Money → Accounts →
Automatic transactions shows the address). Uses Cloudflare Email Routing, which is free.

1. Cloudflare dashboard → your domain → **Email → Email Routing** → enable it. Use the
   domain itself if it gets no other email, otherwise add a subdomain such as `in.meowfee.com`
   (Email Routing → Settings → Subdomains). Cloudflare adds the MX records.
2. **Workers & Pages → Create → Worker**, paste `worker.js`, deploy. Under Settings →
   Variables add `MEOWFEE_URL` = `https://meowfee.com` and a secret `HOOK_SECRET` = a long
   random string (`openssl rand -hex 24`).
3. Email Routing → **Routing rules → Catch-all address** → action *Send to a Worker* → the
   worker from step 2 → enable.
4. On the server, add to `.env` and restart:

   ```
   MEOWFEE_EMAIL_CAPTURE_DOMAIN=in.meowfee.com
   MEOWFEE_EMAIL_HOOK_SECRET=<the same random string>
   ```

When someone sets up forwarding in Gmail, Gmail first emails a confirmation code to the
address; Meowfee shows that code in the app and as a notification, so they can finish.
