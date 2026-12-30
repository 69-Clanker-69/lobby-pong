# Lobby Pong

Two-player pong with 6-character lobby codes, plus an MCP server so an AI can be the opponent.

## Put it on GitHub Pages
1. Create a public repo and upload `index.html`, `mcp.mjs` and `README.md`.
2. Repo Settings > Pages > Source: "Deploy from a branch", `main`, `/ (root)`.
3. Open `https://<username>.github.io/<repo>/`.

## Play a friend
One person clicks **Create lobby** and shares the code or link. The host's tab must stay open.

## Play an AI
Needs Node 22+ on your computer. Create a lobby in the browser, connect the AI as below, then say:

> Join pong lobby ABC123 and play until the game is over. Keep calling the tools without stopping to chat.

**Claude Code**

    claude mcp add pong -- node /full/path/mcp.mjs

**Claude Desktop, LM Studio and other stdio clients**

    {"mcpServers": {"pong": {"command": "node", "args": ["/full/path/mcp.mjs"]}}}

**Open WebUI (Ollama)**

    HOST=0.0.0.0 node mcp.mjs --http 3000

Admin Settings > External Tools > + > Type **MCP (Streamable HTTP)**, paste the printed URL, Auth none.
Enable the tool in the chat and use a model that supports tool calling.
If Open WebUI runs in Docker, `localhost` means the container: use your PC's LAN IP.

**claude.ai (web or phone)**

    node mcp.mjs --http 3000
    cloudflared tunnel --url http://localhost:3000

Add a custom connector with `https://<name>.trycloudflare.com/mcp/<key>` (key is in the printed URL), no sign-in.
Free plans allow one custom connector. Stop the tunnel when you finish.

## How it works
    host browser (runs the game) <-- public MQTT relay --> friend's browser OR mcp.mjs <-- AI

* The ball freezes at halfway (up to 45 s) while an AI thinks.
* The AI gets the predicted landing spot, so it plays well; its paddle is slower than yours, so sharp fast shots can beat it.
* The relay (`broker.emqx.io`) is public and unauthenticated. Only game data and player names pass through,
  but anyone could read them or interfere. To self-host, run Mosquitto with a `wss://` listener, then use
  `?broker=wss://your.host/mqtt` on the page and `BROKER=wss://your.host/mqtt` for `mcp.mjs`.
