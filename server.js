const express = require('express');
const http = require('http');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { 
  cors: { origin: "*" },
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: 1e8 // ★ 追加: 画像・動画などの大容量データ(100MB)を許可
});

app.use(express.static('public'));

app.get('/ping', (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': '*' });
  res.status(200).send('ok');
});

const rooms = {};

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('join-room', ({ roomId, name, mode, avatar }, callback) => {
    if (!roomId) return;
    socket.join(roomId);
    socket.roomId = roomId;

    if (!rooms[roomId]) {
      rooms[roomId] = { users: {}, chats: [], overlays: [], medias: [], nicoMode: false };
    }
    
    const room = rooms[roomId];
    room.users[socket.id] = { id: socket.id, name, mode, avatar, isMuted: false };
    
    io.to(roomId).emit('all-users', Object.values(room.users));
    socket.emit('chat-history', room.chats.slice(-50));
    socket.emit('overlay-sync', room.overlays);
    socket.emit('media-sync', room.medias); // ★ 追加: メディア状態を送信
    socket.emit('nico-mode-update', { isNico: room.nicoMode });
    
    if (callback) callback({ success: true });
    console.log(`User ${name} joined room ${roomId}`);
  });

  socket.on('send-chat', ({ roomId, message, name }) => {
    if (!roomId) return;
    if (!rooms[roomId]) rooms[roomId] = { users: {}, chats: [], overlays: [], medias: [], nicoMode: false };
    const isHost = rooms[roomId].users[socket.id]?.mode === 'create';
    const chatMsg = { id: Date.now(), name, message, isHost, timestamp: new Date() };
    rooms[roomId].chats.push(chatMsg);
    if (rooms[roomId].chats.length > 200) rooms[roomId].chats.shift();
    io.to(roomId).emit('new-chat', chatMsg);
  });

  socket.on('sync-overlays', ({ roomId, overlays }) => {
    if (!roomId || !rooms[roomId]) return;
    rooms[roomId].overlays = overlays;
    socket.to(roomId).emit('overlay-sync', overlays);
  });

  // ★ 追加: メディアボックス同期
  socket.on('media-sync', ({ roomId, medias }) => {
    if (!roomId || !rooms[roomId]) return;
    rooms[roomId].medias = medias;
    socket.to(roomId).emit('media-sync', medias);
  });

  socket.on('nico-mode', ({ roomId, isNico }) => {
    if (!roomId || !rooms[roomId]) return;
    rooms[roomId].nicoMode = isNico;
    io.to(roomId).emit('nico-mode-update', { isNico });
  });

  socket.on('signal', ({ to, signal }) => {
    io.to(to).emit('signal', { from: socket.id, signal });
  });

  socket.on('disconnect', () => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      const user = rooms[roomId].users[socket.id];
      if (user) {
        delete rooms[roomId].users[socket.id];
        if (user.mode === 'create') {
          io.to(roomId).emit('host-left', { message: '主催者が退出しました。ルームを閉じます。' });
        }
        io.to(roomId).emit('all-users', Object.values(rooms[roomId].users));
        io.to(roomId).emit('user-left', { id: socket.id });
      }
      if (Object.keys(rooms[roomId].users).length === 0) {
        delete rooms[roomId];
      }
    }
    console.log('User disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
