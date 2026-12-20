
const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 8;
const MAX_BUFFER = 256 * 1024;
const MAX_MESSAGE = 64 * 1024;

const server = http.createServer((req, res) => {
    res.writeHead(200, {
        "Content-Type": "text/plain"
    });
    res.end("CITY DRIVER TAXI Multiplayer Server is running!");
});

const wss = new WebSocketServer({
    server,
    perMessageDeflate: false,
    maxPayload: MAX_MESSAGE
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
    if (!ws || ws.readyState !== 1) return false;

    // Sekin ulanishlarda navbat haddan tashqari o'sib ketmasin.
    if (ws.bufferedAmount > MAX_BUFFER) return false;

    try {
        ws.send(JSON.stringify(data));
        return true;
    } catch (error) {
        return false;
    }
}

function broadcast(room, data, except = null) {
    if (!room) return;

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
        room.states.delete(ws.playerId);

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
    const number = (value, fallback = 0) => {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    };

    return {
        type: "car_state",
        player_id: ws.playerId,

        x: number(msg.x),
        y: number(msg.y),
        z: number(msg.z),
        rot_y: number(msg.rot_y),
        speed: number(msg.speed),

        car_id: number(msg.car_id, 0),
        car_model: typeof msg.car_model === "string"
            ? msg.car_model.slice(0, 200)
            : "",
        car_type: typeof msg.car_type === "string"
            ? msg.car_type.slice(0, 100)
            : "",
        car_color: typeof msg.car_color === "string"
            ? msg.car_color.slice(0, 50)
            : ""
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

            console.log("Room created:", code);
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

            if (room.players.size >= MAX_PLAYERS) {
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

            // Yangi o'yinchiga oldingi mashinalar holatini yuborish.
            for (const state of room.states.values()) {
                send(ws, state);
            }

            console.log("Player joined:", ws.playerId, "Room:", code);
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
            const audio = typeof msg.audio === "string"
                ? msg.audio
                : typeof msg.data === "string"
                    ? msg.data
                    : "";

            if (!audio || audio.length > 20000) return;

            broadcast(room, {
                type: "voice_data",
                player_id: ws.playerId,
                audio: audio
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

    ws.on("error", (error) => {
        console.log("Socket error:", error.message);
        leaveRoom(ws);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("CITY DRIVER TAXI server listening on port " + PORT);
});
