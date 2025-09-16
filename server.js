const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(express.static(path.join(__dirname)));

class GameRoom {
    constructor(id) {
        this.id = id;
        this.players = [];
        this.gameState = {
            players: {},
            key: { x: 0, y: 0, found: false },
            exit: { x: 0, y: 0 },
            monster: { 
                x: 0, 
                y: 0, 
                visible: false, 
                speed: 6, // Увеличена скорость монстра
                chaseMode: false,
                lastSeen: 0
            },
            rooms: [],
            walls: [] // Добавлены стены для коллизий
        };
        this.initializeGame();
        this.startMonsterBehavior();
    }

    initializeGame() {
        // Генерация комнат
        const rooms = [];
        const walls = []; // Массив для стен

        for (let x = 0; x < 2000; x += 250) {
            for (let y = 0; y < 2000; y += 250) {
                if (Math.random() > 0.3) {
                    const room = {
                        x, y, width: 250, height: 250,
                        doors: []
                    };
                    
                    // Добавляем двери
                    if (Math.random() > 0.5) {
                        room.doors.push('top');
                        // Проход сверху
                        walls.push({ x: x + 100, y: y, width: 50, height: 5 });
                    } else {
                        // Стена сверху
                        walls.push({ x: x, y: y, width: 250, height: 5 });
                    }

                    if (Math.random() > 0.5) {
                        room.doors.push('right');
                        // Проход справа
                        walls.push({ x: x + 245, y: y + 100, width: 5, height: 50 });
                    } else {
                        // Стена справа
                        walls.push({ x: x + 245, y: y, width: 5, height: 250 });
                    }

                    if (Math.random() > 0.5) {
                        room.doors.push('bottom');
                        // Проход снизу
                        walls.push({ x: x + 100, y: y + 245, width: 50, height: 5 });
                    } else {
                        // Стена снизу
                        walls.push({ x: x, y: y + 245, width: 250, height: 5 });
                    }

                    if (Math.random() > 0.5) {
                        room.doors.push('left');
                        // Проход слева
                        walls.push({ x: x, y: y + 100, width: 5, height: 50 });
                    } else {
                        // Стена слева
                        walls.push({ x: x, y: y, width: 5, height: 250 });
                    }
                    
                    rooms.push(room);
                }
            }
        }
        
        this.gameState.rooms = rooms;
        this.gameState.walls = walls;

        // Позиция ключа
        const keyRoom = rooms[Math.floor(Math.random() * rooms.length)];
        this.gameState.key = {
            x: keyRoom.x + 125,
            y: keyRoom.y + 125,
            found: false
        };

        // Позиция выхода
        const exitRoom = rooms[Math.floor(Math.random() * rooms.length)];
        this.gameState.exit = {
            x: exitRoom.x + 125,
            y: exitRoom.y + 125
        };

        // Позиция монстра
        const monsterRoom = rooms[Math.floor(Math.random() * rooms.length)];
        this.gameState.monster = {
            x: monsterRoom.x + 125,
            y: monsterRoom.y + 125,
            visible: false,
            speed: 6, // Быстрее монстр
            chaseMode: false,
            lastSeen: Date.now()
        };
    }

    startMonsterBehavior() {
        // Монстр появляется и исчезает
        setInterval(() => {
            this.gameState.monster.visible = !this.gameState.monster.visible;
            if (this.gameState.monster.visible) {
                this.gameState.monster.chaseMode = Math.random() > 0.5;
                this.gameState.monster.speed = this.gameState.monster.chaseMode ? 8 : 6;
            }
            this.broadcastGameState();
        }, 7000); // Чаще появляется

        // Движение монстра
        setInterval(() => {
            if (this.gameState.monster.visible && this.players.length > 0) {
                let targetPlayerId = null;
                let minDistance = Infinity;

                // Находим ближайшего игрока
                this.players.forEach(playerId => {
                    const player = this.gameState.players[playerId];
                    if (player) {
                        const dx = player.x - this.gameState.monster.x;
                        const dy = player.y - this.gameState.monster.y;
                        const distance = Math.sqrt(dx * dx + dy * dy);
                        
                        if (distance < minDistance) {
                            minDistance = distance;
                            targetPlayerId = playerId;
                        }
                    }
                });

                if (targetPlayerId) {
                    const target = this.gameState.players[targetPlayerId];
                    const dx = target.x - this.gameState.monster.x;
                    const dy = target.y - this.gameState.monster.y;
                    const distance = Math.sqrt(dx * dx + dy * dy);
                    
                    if (distance > 50) {
                        // Преследование с учетом стен
                        let moveX = (dx / distance) * this.gameState.monster.speed;
                        let moveY = (dy / distance) * this.gameState.monster.speed;

                        // Проверка коллизии со стенами для монстра
                        const newMonsterX = this.gameState.monster.x + moveX;
                        const newMonsterY = this.gameState.monster.y + moveY;

                        let canMoveX = true;
                        let canMoveY = true;

                        for (const wall of this.gameState.walls) {
                            // Проверка по X
                            if (newMonsterX - 25 < wall.x + wall.width &&
                                newMonsterX + 25 > wall.x &&
                                this.gameState.monster.y - 25 < wall.y + wall.height &&
                                this.gameState.monster.y + 25 > wall.y) {
                                canMoveX = false;
                            }

                            // Проверка по Y
                            if (this.gameState.monster.x - 25 < wall.x + wall.width &&
                                this.gameState.monster.x + 25 > wall.x &&
                                newMonsterY - 25 < wall.y + wall.height &&
                                newMonsterY + 25 > wall.y) {
                                canMoveY = false;
                            }
                        }

                        if (canMoveX) this.gameState.monster.x += moveX;
                        if (canMoveY) this.gameState.monster.y += moveY;
                    }
                }
            }
            this.broadcastGameState();
        }, 50); // Более плавное движение
    }

    checkWallCollision(x, y, size) {
        for (const wall of this.gameState.walls) {
            if (x - size/2 < wall.x + wall.width &&
                x + size/2 > wall.x &&
                y - size/2 < wall.y + wall.height &&
                y + size/2 > wall.y) {
                return true;
            }
        }
        return false;
    }

    addPlayer(playerId) {
        this.players.push(playerId);
        
        // Позиция игрока (в центре случайной комнаты)
        const spawnRoom = this.gameState.rooms[Math.floor(Math.random() * this.gameState.rooms.length)];
        this.gameState.players[playerId] = {
            x: spawnRoom.x + 125,
            y: spawnRoom.y + 125,
            hasKey: false
        };

        return this.players.length;
    }

    removePlayer(playerId) {
        this.players = this.players.filter(id => id !== playerId);
        delete this.gameState.players[playerId];
        return this.players.length;
    }

    movePlayer(playerId, dx, dy) {
        const player = this.gameState.players[playerId];
        if (player) {
            const newX = player.x + dx;
            const newY = player.y + dy;

            // Проверка коллизии со стенами
            if (!this.checkWallCollision(newX, newY, 35)) {
                player.x = newX;
                player.y = newY;
            }

            // Проверка коллизии с ключом
            if (!this.gameState.key.found) {
                const keyDist = Math.sqrt(
                    Math.pow(player.x - this.gameState.key.x, 2) +
                    Math.pow(player.y - this.gameState.key.y, 2)
                );
                
                if (keyDist < 40) {
                    this.gameState.key.found = true;
                    player.hasKey = true;
                    io.to(this.id).emit('keyFound');
                }
            }

            // Проверка коллизии с выходом
            if (player.hasKey) {
                const exitDist = Math.sqrt(
                    Math.pow(player.x - this.gameState.exit.x, 2) +
                    Math.pow(player.y - this.gameState.exit.y, 2)
                );
                
                if (exitDist < 50) {
                    io.to(this.id).emit('gameOver', { winner: playerId });
                }
            }

            // Проверка коллизии с монстром
            if (this.gameState.monster.visible) {
                const monsterDist = Math.sqrt(
                    Math.pow(player.x - this.gameState.monster.x, 2) +
                    Math.pow(player.y - this.gameState.monster.y, 2)
                );
                
                if (monsterDist < 60) {
                    // Сброс позиции игрока при caught монстром
                    const spawnRoom = this.gameState.rooms[Math.floor(Math.random() * this.gameState.rooms.length)];
                    player.x = spawnRoom.x + 125;
                    player.y = spawnRoom.y + 125;
                    
                    if (player.hasKey) {
                        player.hasKey = false;
                        this.gameState.key.found = false;
                        // Ключ возвращается на случайную позицию
                        const keyRoom = this.gameState.rooms[Math.floor(Math.random() * this.gameState.rooms.length)];
                        this.gameState.key.x = keyRoom.x + 125;
                        this.gameState.key.y = keyRoom.y + 125;
                    }
                }
            }
        }
    }

    broadcastGameState() {
        io.to(this.id).emit('gameUpdate', this.gameState);
    }
}

const rooms = new Map();
const players = new Map();

io.on('connection', (socket) => {
    console.log('Player connected:', socket.id);
    players.set(socket.id, { room: null });

    socket.on('createServer', () => {
        const roomId = Math.random().toString(36).substr(2, 9);
        const room = new GameRoom(roomId);
        rooms.set(roomId, room);
        
        const playerCount = room.addPlayer(socket.id);
        players.get(socket.id).room = roomId;
        socket.join(roomId);

        socket.emit('playerJoined', { count: playerCount });
        broadcastServerList();
    });

    socket.on('getServers', () => {
        broadcastServerList(socket);
    });

    socket.on('joinServer', (roomId) => {
        if (rooms.has(roomId)) {
            const room = rooms.get(roomId);
            if (room.players.length < 2) {
                const playerCount = room.addPlayer(socket.id);
                players.get(socket.id).room = roomId;
                socket.join(roomId);

                socket.emit('playerJoined', { count: playerCount });
                io.to(roomId).emit('playerJoined', { count: playerCount });

                if (playerCount === 2) {
                    io.to(roomId).emit('gameStart', room.gameState);
                }

                broadcastServerList();
            } else {
                socket.emit('error', 'Комната заполнена');
            }
        } else {
            socket.emit('error', 'Комната не найдена');
        }
    });

    socket.on('move', (data) => {
        const playerData = players.get(socket.id);
        if (playerData && playerData.room) {
            const room = rooms.get(playerData.room);
            if (room) {
                room.movePlayer(socket.id, data.dx, data.dy);
                room.broadcastGameState();
            }
        }
    });

    socket.on('disconnect', () => {
        const playerData = players.get(socket.id);
        if (playerData && playerData.room) {
            const room = rooms.get(playerData.room);
            if (room) {
                const remainingPlayers = room.removePlayer(socket.id);
                
                if (remainingPlayers === 0) {
                    rooms.delete(playerData.room);
                } else {
                    io.to(playerData.room).emit('playerJoined', { count: remainingPlayers });
                }
            }
        }
        
        players.delete(socket.id);
        broadcastServerList();
        console.log('Player disconnected:', socket.id);
    });

    function broadcastServerList(targetSocket = null) {
        const serverList = Array.from(rooms.entries()).map(([id, room]) => ({
            id,
            players: room.players.length
        }));

        if (targetSocket) {
            targetSocket.emit('serverList', serverList);
        } else {
            io.emit('serverList', serverList);
        }
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Сервер запущен на порту ${PORT}`);
    console.log(`📍 Локальный доступ: http://localhost:${PORT}`);
    console.log(`🌐 Сетевой доступ: http://ваш-ip-адрес:${PORT}`);
});