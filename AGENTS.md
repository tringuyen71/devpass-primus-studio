# [App Name]

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

[Brief description of what the app does and its primary use case]

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc Testnet (Chain ID: 5042002, imported from `viem/chains`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Testnet)
- Toasts: Sonner

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```

## DevPass (devpass/)
Separate Next.js 15 project in `devpass/` (own package.json). The Arc starter in `src/` is untouched. The preview port 5173 is served by `cd devpass && bun run dev` (Next.js), not Vite. Demo mode needs no env. See `devpass/README.md`.
DevPass Primus project: "DevPass", projectId 2135749818297880576, public Application ID 0xaccbf041648940935c0b68487fe1477f225d7cf9 (built-in default for PRIMUS_APP_ID). The Secret Key is never stored in code: it is the server-only env PRIMUS_APP_SECRET. Still missing for Live: PRIMUS_APP_SECRET, PRIMUS_GITHUB_TEMPLATE_ID, DVC endpoint/program, verifier endpoint.
DevPass Live attestation is now BACKEND-first: @primuslabs/zktls-core-sdk (PrimusCoreTLS) attests GET https://api.github.com/users/{login} on the server; needs only PRIMUS_APP_ID (default built in) + PRIMUS_APP_SECRET. The browser-extension path (PRIMUS_GITHUB_TEMPLATE_ID) is an optional, currently GitHub-blocked fallback. Secrets: add PRIMUS_APP_SECRET to the workspace .env via the Code file tree (DevPass reads it live); never in chat or code.
DevPass Netlify packaging: devpass/netlify.toml (Next.js runtime plugin, Node 22). Clean export of devpass/ only (git repo with one commit) is in exports/ (tar.gz + git bundle). Live attestation runs inline on serverless hosts (60 s Netlify sync limit, 50 s budget). No GitHub auth in the sandbox, so nothing was pushed.
