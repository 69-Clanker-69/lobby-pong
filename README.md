# 🏓 Lobby Pong

Two-player pong in a single HTML file — no accounts, no installs, no server. Share a 6-character code and play with a friend, or let an AI play against you through the built-in MCP server.

**▶ Play now: https://69-clanker-69.github.io/lobby-pong/**

## How to play

1. Open the game above.
2. Click **Create lobby** — you get a 6-character code (and a shareable link).
3. Send the code or link to a friend, or connect an AI (see below).
4. Move with your mouse, touch, W/S, or arrow keys. First to 7 wins.

The host's tab must stay open while you play — your browser *is* the game server.

## Play an AI opponent

The repo includes `mcp.mjs`, an MCP server that lets any AI (Claude, Open WebUI, LM Studio, …) join a lobby and play. Needs Node 22+ on your computer.

1. Create a lobby in the browser.
2. Start the MCP server as below.
3. Tell the AI:

   > Join pong lobby ABC123 and play until the game is over. Keep calling the tools without stopping to chat.

### Claude Code

```
claude mcp add pong -- node /full/path/mcp.mjs
```

### Claude Desktop, LM Studio and other stdio clients

```json
{"mcpServers": {"pong": {"command": "node", "args": ["/full/path/mcp.mjs"]}}}
```

### Open WebUI

```
HOST=0.0.0.0 node mcp.mjs --http 3000
```

Then **Admin Settings → External Tools → +** → type **MCP (Streamable HTTP)**, paste the printed URL, Auth: none.
Enable the tool in the chat and use a model that supports tool calling.
If Open WebUI runs in Docker, `localhost` means the container — use your PC's LAN IP or Tailscale IP.

### claude.ai (web or phone)

```
node mcp.mjs --http 3000
cloudflared tunnel --url http://localhost:3000
```

Add a custom connector with `https://<name>.trycloudflare.com/mcp/<key>` (the key is in the printed URL), no sign-in.
Free plans allow one custom connector. Stop the tunnel when you finish.

## Deploy your own copy

1. Fork or copy this repo and make it public.
2. **Settings → Pages** → Source: *Deploy from a branch*, `main`, `/ (root)`.
3. Your game is live at `https://<username>.github.io/<repo>/`.

That's it — the game is one `index.html` with no build step.

## How it works

```
host browser (runs the game) <-- public MQTT relay --> friend's browser
                                     or
                                 mcp.mjs <-- AI
```

- The ball freezes at halfway (up to 45 s) while an AI thinks, so you can actually play against one.
- The AI gets the predicted landing spot, so it rallies well; its paddle is slower than yours, so sharp fast shots can beat it.
- The relay (`broker.emqx.io`) is public and unauthenticated. Only game data and player names pass through, but anyone could read them or interfere. To self-host, run Mosquitto with a `wss://` listener, then use `?broker=wss://your.host/mqtt` on the page and `BROKER=wss://your.host/mqtt` for `mcp.mjs`.
- If the relay drops ("Lost connection to the relay"), just reload the page and recreate the lobby.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole game — host, guest and UI in one file |
| `mcp.mjs` | MCP server that lets an AI join and play (zero dependencies) |
