const http = require("http");
const { WebSocketServer } = require("ws");

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("CITY DRIVER TAXI Multiplayer Server is running!");
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;

  do {
    code = "";
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));

  return code;
}

function send(ws, data) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(data));
  }
}

wss.on("connection", (ws) => {
  ws.roomCode = null;

  ws.on("message", (raw) => {
    let msg;

    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(ws, { type: "error", message: "Invalid message" });
    }

    if (msg.type === "create_room") {
      if (ws.roomCode) {
        return send(ws, { type: "error", message: "Already in a room" });
      }

      const code = makeCode();
      rooms.set(code, { host: ws, players: new Set([ws]) });
      ws.roomCode = code;

      return send(ws, {
        type: "room_created",
        code: code
      });
    }

    if (msg.type === "join_room") {
      if (ws.roomCode) {
        return send(ws, { type: "error", message: "Already in a room" });
      }

      const code = String(msg.code || "").trim().toUpperCase();
      const room = rooms.get(code);

      if (!room) {
        return send(ws, { type: "error", message: "Room not found" });
      }

      if (room.players.size >= 8) {
        return send(ws, { type: "error", message: "Room is full" });
      }

      room.players.add(ws);
      ws.roomCode = code;

      send(ws, { type: "room_joined", code: code });

      for (const player of room.players) {
        if (player !== ws) {
          send(player, { type: "peer_joined" });
        }
      }

      return;
    }

    if (msg.type === "leave_room") {
      leaveRoom(ws);
    }
  });

  ws.on("close", () => leaveRoom(ws));
});

function leaveRoom(ws) {
  const code = ws.roomCode;
  if (!code) return;

  const room = rooms.get(code);
  ws.roomCode = null;

  if (!room) return;

  room.players.delete(ws);

  for (const player of room.players) {
    send(player, { type: "peer_left" });
  }

  if (room.players.size === 0) {
    rooms.delete(code);
  }
}

server.listen(process.env.PORT || 3000, "0.0.0.0", () => {
  console.log("Multiplayer server started");
});
