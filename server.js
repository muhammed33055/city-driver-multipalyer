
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
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 512 * 1024) return;

    ws.send(JSON.stringify(data));
}

function broadcast(room, data, except = null) {
    for (const player of room.players) {
        if (player !== except) {
            send(player, data);
        }
    }
}

function leaveRoom(ws) {
    const code = ws.roomCode;
    if (!code) return;

    const room = rooms.get(code);

    if (room) {
        room.players.delete(ws);

        if (room.states) {
            room.states.delete(ws.playerId);
        }

        broadcast(room, {
            type: "peer_left",
            player_id: ws.playerId
        });

        if (room.players.size === 0) {
            rooms.delete(code);
        }
    }

    ws.roomCode = null;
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
        car_id: Number.isFinite(Number(msg.car_id))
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

    ws.on("message", (raw) => {
        let msg;

        try {
            msg = JSON.parse(raw.toString());
        } catch (error) {
            send(ws, {
                type: "error",
                message: "Invalid message"
            });
            return;
        }

        if (!msg || typeof msg.type !== "string") return;

        // XONA YARATISH
        if (msg.type === "create_room") {
            if (ws.roomCode) {
                send(ws, {
                    type: "error",
                    message: "Already in a room"
                });
                return;
            }

            const code = makeCode();

            const room = {
                players: new Set([ws]),
                states: new Map()
            };

            rooms.set(code, room);
            ws.roomCode = code;

            send(ws, {
                type: "room_created",
                code: code,
                player_id: ws.playerId
            });

            return;
        }

        // XONAGA QO'SHILISH
        if (msg.type === "join_room") {
            if (ws.roomCode) {
                send(ws, {
                    type: "error",
                    message: "Already in a room"
                });
                return;
            }

            const code = String(msg.code || "")
                .trim()
                .toUpperCase();

            const room = rooms.get(code);

            if (!room) {
                send(ws, {
                    type: "error",
                    message: "Room not found"
                });
                return;
            }

            if (room.players.size >= 8) {
                send(ws, {
                    type: "error",
                    message: "Room is full"
                });
                return;
            }

            const existingPlayers = [];

            for (const player of room.players) {
                existingPlayers.push(player.playerId);
            }

            room.players.add(ws);
            ws.roomCode = code;

            send(ws, {
                type: "room_joined",
                code: code,
                player_id: ws.playerId,
                existing_players: existingPlayers
            });

            broadcast(room, {
                type: "peer_joined",
                player_id: ws.playerId
            }, ws);

            // Yangi o'yinchiga avvalgi mashinalar holatini yuborish
            for (const [id, state] of room.states) {
                if (id !== ws.playerId) {
                    send(ws, {
                        ...state
                    });
                }
            }

            return;
        }

        // XONADAN CHIQISH
        if (msg.type === "leave_room") {
            leaveRoom(ws);
            return;
        }

        const room = rooms.get(ws.roomCode);

        if (!room) return;

        // MASHINA HOLATI
        if (msg.type === "car_state" || msg.type === "player_state") {
            const state = makeCarState(ws, msg);

            room.states.set(ws.playerId, state);

            broadcast(room, state, ws);
            return;
        }

        // OVOZLI CHAT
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

        // POYGA BOSHLANISHI
        if (msg.type === "race_start") {
            broadcast(room, {
                ...msg,
                player_id: ws.playerId
            }, ws);
            return;
        }

        // POYGA TUGASHI
        if (msg.type === "race_finish") {
            broadcast(room, {
                ...msg,
                player_id: ws.playerId
            }, ws);
            return;
        }
    });

    ws.on("close", () => {
        leaveRoom(ws);
    });

    ws.on("error", () => {
        leaveRoom(ws);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("Multiplayer server listening on " + PORT);
});
