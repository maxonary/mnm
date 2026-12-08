# Max Network Map 🌍

Every Max, one map. A spinning globe of all the Maxes in our WhatsApp group: where they are, what they're good at, and (crucially) whether they're bald.

**Live:** https://www.max-network-map.com

## How it works

- `index.html`: the whole frontend in one file (globe, hover cards, filters, sign-up sheet). No build step.
- `api/maxes.js`: `GET` lists every Max, `POST` updates your own pin, `DELETE` removes it.
- `api/login.js`: everything with an email link. Joining, "This is me" (claiming a pin from before email logins) and logging in all send a link; opening it lets that browser edit the pin. New pins only appear once the link is opened, so every new pin has a confirmed email.
- `api/admin.js`: Max-only (needs `ADMIN_SECRET`): list pins, undo a wrong claim.
- `api/_store.js`: storage and who-may-edit rules, shared by the functions above.
- Storage: [Vercel Blob](https://vercel.com/docs/storage/vercel-blob). `index.json` holds every pin; `maxes/<id>.json` is a per-pin backup.

In demo mode no emails go out: the page shows the link instead ("open the link"), and the server logs it. Max Demo (`max.demo@example.com`) and Max Example (`max.example@example.com`) already have emails, so you can try "Log in"; the other demo pins can be claimed.
- Pins are shifted by ~2 km so nobody's exact location is shown.

## Run it locally

You need Node 20+. No accounts, no keys.

```bash
git clone https://github.com/MaximilianSchleper/mnm.git
cd mnm
npm install
npm run dev
```

Open http://localhost:3000. Without a storage token the app runs in **demo mode**: a handful of made-up Maxes kept in memory. Sign up, edit and delete as much as you like; it resets when you restart.

## MCP access

The read-only tools are `list_maxes` and `search_maxes`. Search matches partial
names, cities, countries, and skills. Both tools return up to 25 profiles by default
and accept `offset` and `limit` (up to 100). Use `nextOffset` to fetch the next page.

### Connect from ChatGPT

1. Configure an OAuth provider. Register an API with the deployed HTTPS MCP URL
   as its identifier (for example, `https://www.max-network-map.com/api/mcp`).
   The provider must support authorization code with S256 PKCE, honor the OAuth
   `resource` parameter as the token audience, and issue RS256 access tokens.
   Define the `mnm:read` scope and grant it to approved group members.
2. Set `MNM_MCP_OAUTH_ISSUER` and `MNM_MCP_OAUTH_JWKS_URL` to the provider's
   exact `issuer` and `jwks_uri` values from its discovery document. Set
   `MNM_MCP_OAUTH_RESOURCE` to the deployed MCP URL from step 1. The endpoint
   advertises protected-resource metadata at
   `/.well-known/oauth-protected-resource/api/mcp`.
3. In ChatGPT on the web, choose **Plugins → + → Add custom MCP server**.
   Enter that same MCP URL, select **OAuth**, and sign in with an authorized
   account. Use CIMD, dynamic client registration, or a predefined client as
   supported by your provider. If registering a client manually, use the exact
   redirect URI shown by ChatGPT.

For Auth0, enable **Client ID Metadata Document Registration** and **Dynamic
CIMD Registration**, plus the **Resource Parameter Compatibility Profile**.
On the API, enable RBAC and assign `mnm:read` to approved users through a role.
Grant the ChatGPT client access to that API and use a login connection promoted
to the domain level for third-party clients. Enable offline access and refresh
tokens in the provider to keep ChatGPT linked after the first token expires.
[Auth0 CIMD guide](https://auth0.com/blog/registering-mcp-clients-with-cimd-in-auth0/)
· [ChatGPT OAuth requirements](https://developers.openai.com/plugins/build/auth)

### Connect with a shared token

Set `MNM_MCP_TOKEN` to a random secret of at least 32 characters. Use a
server-side MCP client that supports Streamable HTTP and set
`Authorization: Bearer <token>` in the client's secret configuration. Share the
token with authorized group members only. Rotate it to revoke access for holders
of the old token.

To try it with demo data, generate a token using `openssl rand -hex 32`. Set
`MNM_MCP_TOKEN` to that value when starting `npm run dev`, and use the same
token in your client at `http://localhost:3000/api/mcp`.

## Contributing

Yes please, especially if your name is Max. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy

This is a page for a private group, so it is kept out of search engines on purpose: every response carries `X-Robots-Tag: noindex` (see `vercel.json`) and the page has a `robots` meta tag. Please don't remove either. The only analytics is [Vercel Web Analytics](https://vercel.com/docs/analytics) (cookieless, no personal data, just page-view counts); don't add any other analytics or trackers.

Emails are private: they're stored next to the pins in a private Blob store, never sent to the page (it only learns whether a pin has an email), and only used to send login links. Email login refuses to run on a public Blob store.

The real sign-ups are never in this repo and never reach preview deployments. They live only in the production storage. If you find a way to break that, tell Max (the original one) before opening a public issue.

## License

[MIT](LICENSE)

Map borders in `geo/` come from [world-atlas](https://github.com/topojson/world-atlas) (ISC, see `geo/LICENSE-world-atlas.txt`), built from Natural Earth (public domain).
