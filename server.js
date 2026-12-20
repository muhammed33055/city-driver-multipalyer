
const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8080;
const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("CITY DRIVER TAXI Multiplayer Server is running!");
});

const wss = new WebSocketServer({
    server,
    perMessageDeflate: false
});

const rooms = new Map();
const playerRooms = new Map();

function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
}

function send(ws, data) {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 512 * 1024) return;
    ws.send(JSON.stringify(data));
}

function broadcast(room, data, except = null) {
    for (const player of room.players.values()) {
        if (player !== except) send(player, data);
    }
}

function removePlayer(ws) {
    const id = ws.playerId;
    const code = playerRooms.get(id);
    if (!code) return;

    const room = rooms.get(code);
    if (room) {
        room.players.delete(id);
        room.states.delete(id);

        broadcast(room, {
            type: "player_left",
            player_id: id
        });

        if (room.players.size === 0) rooms.delete(code);
    }

    playerRooms.delete(id);
}

wss.on("connection", (ws) => {
    ws.playerId = Math.random().toString(36).slice(2, 12);

    ws.on("message", (raw) => {
        let msg;

        try {
            msg = JSON.parse(raw.toString());
        } catch {
            return;
        }

        if (!msg || typeof msg.type !== "string") return;

        if (msg.type === "create_room") {
            let code = makeCode();
            while (rooms.has(code)) code = makeCode();

            const room = {
                players: new Map(),
                states: new Map()
            };

            room.players.set(ws.playerId, ws);
            rooms.set(code, room);
            playerRooms.set(ws.playerId, code);

            send(ws, {
                type: "room_created",
                room_code: code,
                player_id: ws.playerId
            });
            return;
        }

        if (msg.type === "join_room") {
            const code = String(msg.room_code || "").toUpperCase();
            const room = rooms.get(code);

            if (!room) {
                send(ws, { type: "error", message: "Room not found" });
                return;
            }

            room.players.set(ws.playerId, ws);
            playerRooms.set(ws.playerId, code);

            send(ws, {
                type: "room_joined",
                room_code: code,
                player_id: ws.playerId
            });

            for (const [id, state] of room.states) {
                if (id !== ws.playerId) {
                    send(ws, {
                        type: "player_state",
                        player_id: id,
                        ...state
                    });
                }
            }

            broadcast(room, {
                type: "player_joined",
                player_id: ws.playerId
            }, ws);
            return;
        }

        const code = playerRooms.get(ws.playerId);
        const room = rooms.get(code);
        if (!room) return;

        if (msg.type === "player_state" || msg.type === "car_state") {
            const state = {
                x: Number(msg.x) || 0,
                y: Number(msg.y) || 0,
                z: Number(msg.z) || 0,
                rot_y: Number(msg.rot_y) || 0,
                car_id: Number(msg.car_id) || 0,
                car_model: String(msg.car_model || ""),
                car_color: String(msg.car_color || "")
            };

            room.states.set(ws.playerId, state);

            broadcast(room, {
                type: "player_state",
                player_id: ws.playerId,
                ...state
            }, ws);
            return;
        }

        if (msg.type === "voice_data") {
            if (typeof msg.data !== "string") return;
            if (msg.data.length > 20000) return;

            broadcast(room, {
                type: "voice_data",
                player_id: ws.playerId,
                data: msg.data
            }, ws);
            return;
        }

        if (msg.type === "race_start" || msg.type === "race_finish") {
            broadcast(room, {
                ...msg,
                player_id: ws.playerId
            });
            return;
        }

        if (msg.type === "leave_room") {
            removePlayer(ws);
        }
    });

    ws.on("close", () => removePlayer(ws));
    ws.on("error", () => removePlayer(ws));
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("Multiplayer server listening on " + PORT);
});
