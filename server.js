const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("CITY DRIVER TAXI Multiplayer Server is running!");
});

const wss = new WebSocketServer({ server });

const rooms = new Map();

function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";

    for (let i = 0; i < 6; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
    }

    return code;
}

function send(ws, data) {
    if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify(data));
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

wss.on("connection", (ws) => {
    ws.roomCode = null;
    ws.playerId = null;

    ws.on("message", (raw) => {
        let msg;

        try {
            msg = JSON.parse(raw.toString());
        } catch (e) {
            send(ws, { type: "error", message: "Noto'g'ri xabar" });
            return;
        }

        // XONA YARATISH
        if (msg.type === "create_room") {
            let code = makeCode();

            while (rooms.has(code)) {
                code = makeCode();
            }

            const room = {
                code: code,
                players: [ws]
            };

            rooms.set(code, room);

            ws.roomCode = code;
            ws.playerId = msg.player_id || "player_1";

            send(ws, {
                type: "room_created",
                code: code,
                player_id: ws.playerId,
                players_count: 1
            });

            return;
        }

        // XONAGA QO'SHILISH
        if (msg.type === "join_room") {
            const code = String(msg.code || "").toUpperCase();
            const room = rooms.get(code);

            if (!room) {
                send(ws, {
                    type: "error",
                    message: "Xona topilmadi"
                });
                return;
            }

            if (room.players.length >= 8) {
                send(ws, {
                    type: "error",
                    message: "Xona to'la"
                });
                return;
            }

            if (!room.players.includes(ws)) {
                room.players.push(ws);
            }

            ws.roomCode = code;
            ws.playerId = msg.player_id || "player_" + room.players.length;

            send(ws, {
                type: "room_joined",
                code: code,
                player_id: ws.playerId,
                players_count: room.players.length
            });

            broadcast(room, {
                type: "player_joined",
                player_id: ws.playerId,
                players_count: room.players.length
            }, ws);

            return;
        }

        const room = rooms.get(ws.roomCode);

        if (!room) return;

        // POZITSIYA VA MASHINA MA'LUMOTLARI
        if (msg.type === "player_update") {
            broadcast(room, {
                type: "player_update",
                player_id: ws.playerId,
                position: msg.position,
                rotation: msg.rotation,
                car_model: msg.car_model,
                car_type: msg.car_type,
                speed: msg.speed
            }, ws);

            return;
        }

        // POYGANI BOSHLASH
        if (msg.type === "race_start") {
            broadcast(room, {
                type: "race_start",
                player_id: ws.playerId,
                start_position: msg.start_position,
                start_rotation: msg.start_rotation
            }, ws);

            return;
        }

        // POYGA NATIJASI
        if (msg.type === "race_finish") {
            broadcast(room, {
                type: "race_finish",
                player_id: ws.playerId,
                finish_time: msg.finish_time
            }, ws);

            return;
        }

        // OVOZLI CHAT MA'LUMOTLARI
        if (msg.type === "voice") {
            broadcast(room, {
                type: "voice",
                player_id: ws.playerId,
                data: msg.data
            }, ws);

            return;
        }

        // O'YIN ICHIDAGI BOSHQA XABARLAR
        if (msg.type === "game_message") {
            broadcast(room, {
                type: "game_message",
                player_id: ws.playerId,
                data: msg.data
            }, ws);

            return;
        }
    });

    ws.on("close", () => {
        const code = ws.roomCode;
        const room = rooms.get(code);

        if (!room) return;

        room.players = room.players.filter(
            (player) => player !== ws
        );

        broadcast(room, {
            type: "player_left",
            player_id: ws.playerId,
            players_count: room.players.length
        });

        if (room.players.length === 0) {
            rooms.delete(code);
        }
    });

    ws.on("error", (err) => {
        console.log("WebSocket error:", err.message);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("CITY DRIVER TAXI server running on port " + PORT);
});
