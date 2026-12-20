```javascript
const http = require("http");
const { WebSocketServer } = require("ws");

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("CITY DRIVER TAXI Multiplayer Server is running!");
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
let nextPlayerId = 1;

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

function broadcast(room, data, except = null) {
  for (const player of room.players) {
    if (player !== except) send(player, data);
  }
}

function makeCarState(ws, msg) {
  return {
    type: "car_state",
    player_id: ws.playerId,
    x: Number(msg.x) || 0,
    y: Number(msg.y) || 0,
    z: Number(msg.z) || 0,
    rot_y: Number(msg.rot_y) || 0,
    speed: Number(msg.speed) || 0,
    car_id: Number.isInteger(Number(msg.car_id))
      ? Number(msg.car_id) : 0,
    car_model: typeof msg.car_model === "string"
      ? msg.car_model : "",
    car_type: typeof msg.car_type === "string"
      ? msg.car_type : "",
    car_color: typeof msg.car_color === "string"
      ? msg.car_color : ""
  };
}

wss.on("connection", (ws) => {
  ws.roomCode = null;
  ws.playerId = String(nextPlayerId++);
  ws.lastCarState = null;

  ws.on("message", (raw) => {
    let msg;

    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(ws, {
        type: "error",
        message: "Invalid message"
      });
    }

    if (msg.type === "create_room") {
      if (ws.roomCode) {
        return send(ws, {
          type: "error",
          message: "Already in a room"
        });
      }

      const code = makeCode();
      const room = { players: new Set([ws]) };

      rooms.set(code, room);
      ws.roomCode = code;

      return send(ws, {
        type: "room_created",
        code,
        player_id: ws.playerId
      });
    }

    if (msg.type === "join_room") {
      if (ws.roomCode) {
        return send(ws, {
          type: "error",
          message: "Already in a room"
        });
      }

      const code = String(msg.code || "").trim().toUpperCase();
      const room = rooms.get(code);

      if (!room) {
        return send(ws, {
          type: "error",
          message: "Room not found"
        });
      }

      if (room.players.size >= 8) {
        return send(ws, {
          type: "error",
          message: "Room is full"
        });
      }

      const existingPlayers = [...room.players].map(
        p => p.playerId
      );

      room.players.add(ws);
      ws.roomCode = code;

      send(ws, {
        type: "room_joined",
        code,
        player_id: ws.playerId,
        existing_players: existingPlayers
      });

      // Yangi kirgan o'yinchiga mavjud mashinalarni yuborish.
      for (const player of room.players) {
        if (player !== ws && player.lastCarState) {
          send(ws, player.lastCarState);
        }
      }

      broadcast(room, {
        type: "peer_joined",
        player_id: ws.playerId
      }, ws);

      return;
    }

    if (msg.type === "leave_room") {
      return leaveRoom(ws);
    }

    // Mashina holatini boshqa o'yinchilarga uzatish.
    if (msg.type === "car_state" ||
        msg.type === "player_update") {

      const room = rooms.get(ws.roomCode);
      if (!room) return;

      const state = makeCarState(ws, msg);
      ws.lastCarState = state;

      broadcast(room, state, ws);
      return;
    }

    // Poygani boshlash.
    if (msg.type === "race_start") {
      const room = rooms.get(ws.roomCode);
      if (!room) return;

      broadcast(room, {
        type: "race_start",
        player_id: ws.playerId,
        x: Number(msg.x) || 0,
        y: Number(msg.y) || 0,
        z: Number(msg.z) || 0,
        rot_y: Number(msg.rot_y) || 0
      }, ws);

      return;
    }

    // Poyga natijasi.
    if (msg.type === "race_finish") {
      const room = rooms.get(ws.roomCode);
      if (!room) return;

      broadcast(room, {
        type: "race_finish",
        player_id: ws.playerId,
        finish_time: Number(
          msg.time ?? msg.finish_time
        ) || 0
      }, ws);

      return;
    }

    // Ovozli chat.
    if (msg.type === "voice_data") {
      const room = rooms.get(ws.roomCode);
      if (!room) return;

      broadcast(room, {
        ...msg,
        player_id: ws.playerId
      }, ws);

      return;
    }
  });

  ws.on("close", () => leaveRoom(ws));
  ws.on("error", () => leaveRoom(ws));
});

function leaveRoom(ws) {
  const code = ws.roomCode;
  if (!code) return;

  ws.roomCode = null;
  ws.lastCarState = null;

  const room = rooms.get(code);
  if (!room) return;

  room.players.delete(ws);

  broadcast(room, {
    type: "peer_left",
    player_id: ws.playerId
  });

  if (room.players.size === 0) {
    rooms.delete(code);
  }
}

const PORT = Number(process.env.PORT || 8080);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Multiplayer server listening on ${PORT}`);
});
```
