const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: "*" } }); // CORS許可

app.use(express.static('public'));

// ルームデータ保存用
const rooms = {};

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // 部屋に参加
  socket.on('join-room', ({ roomId, name, avatar }, callback) => {
    if (!rooms[roomId]) {
      rooms[roomId] = { users: {}, chats: [], overlays: [] };
    }
    
    const room = rooms[roomId];
    room.users[socket.id] = { id: socket.id, name, avatar, isMuted: false };
    
    // 既存ユーザーリストを送信
    io.to(roomId).emit('room-users', Object.values(room.users));
    
    // チャット履歴送信
    socket.emit('chat-history', room.chats.slice(-50));
    // オーバーレイ状態送信
    socket.emit('overlay-sync', room.overlays);
    
    callback({ success: true });
  });

  // シグナリング中継
  socket.on('signal', ({ to, signal }) => {
    io.to(to).emit('signal', { from: socket.id, signal });
  });

  // チャット送信
  socket.on('send-chat', ({ roomId, message, name }) => {
    if (!rooms[roomId]) return;
    const chatMsg = { id: Date.now(), name, message, timestamp: new Date() };
    rooms[roomId].chats.push(chatMsg);
    if (rooms[roomId].chats.length > 200) rooms[roomId].chats.shift();
    io.to(roomId).emit('new-chat', chatMsg);
  });

  // テキストオーバーレイ同期
  socket.on('sync-overlays', ({ roomId, overlays }) => {
    if (!rooms[roomId]) return;
    rooms[roomId].overlays = overlays;
    socket.to(roomId).emit('overlay-sync', overlays);
  });

  // ステータス更新（ミュートなど）
  socket.on('update-status', ({ roomId, isMuted }) => {
    if (rooms[roomId] && rooms[roomId].users[socket.id]) {
      rooms[roomId].users[socket.id].isMuted = isMuted;
      io.to(roomId).emit('room-users', Object.values(rooms[roomId].users));
    }
  });

  // 退出処理
  socket.on('disconnect', () => {
    for (const roomId in rooms) {
      if (rooms[roomId].users[socket.id]) {
        delete rooms[roomId].users[socket.id];
        io.to(roomId).emit('user-left', { id: socket.id });
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));