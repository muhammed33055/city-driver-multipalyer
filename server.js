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
    if (player !== except) {
      send(player, data);
    }
  }
}

wss.on("connection", (ws) => {
  ws.roomCode = null;
  ws.playerId = String(nextPlayerId++);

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
      rooms.set(code, { players: new Set([ws]) });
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

      broadcast(
        room,
        {
          type: "peer_joined",
          player_id: ws.playerId
        },
        ws
      );

      return;
    }

    if (msg.type === "leave_room") {
      return leaveRoom(ws);
    }

    // Ovozli chat paketlari
    if (msg.type === "voice_data") {
      const room = rooms.get(ws.roomCode);

      if (
        !room ||
        typeof msg.audio !== "string" ||
        msg.audio.length > 1400
      ) {
        return;
      }

      broadcast(
        room,
        {
          type: "voice_data",
          player_id: ws.playerId,
          audio: msg.audio
        },
        ws
      );

      return;
    }

    // Mashina holati va modeli
    if (msg.type === "car_state") {
      const room = rooms.get(ws.roomCode);

      if (!room) return;

      broadcast(
        room,
        {
          type: "car_state",
          player_id: ws.playerId,
          x: Number(msg.x) || 0,
          y: Number(msg.y) || 0,
          z: Number(msg.z) || 0,
          rot_y: Number(msg.rot_y) || 0,
          speed: Number(msg.speed) || 0,
          car_id: Number.isInteger(Number(msg.car_id))
            ? Number(msg.car_id)
            : 17,
          car_model:
            typeof msg.car_model === "string"
              ? msg.car_model.slice(0, 80)
              : "",
          car_type:
            typeof msg.car_type === "string"
              ? msg.car_type.slice(0, 40)
              : "",
          car_color:
            typeof msg.car_color === "string"
              ? msg.car_color
              : ""
        },
        ws
      );
    }
  });

  ws.on("close", () => leaveRoom(ws));
  ws.on("error", () => leaveRoom(ws));
});

function leaveRoom(ws) {
  const code = ws.roomCode;

  if (!code) return;

  ws.roomCode = null;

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
