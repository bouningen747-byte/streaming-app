const express = require('express');
const http = require('http');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
// CORSを完全に許可
const io = socketIo(server, { 
  cors: { origin: "*" },
  pingTimeout: 60000,
  pingInterval: 25000
});

app.use(express.static('public'));

// サーバー起動確認用
app.get('/ping', (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': '*' });
  res.status(200).send('ok');
});

// ルームデータ保存用
const rooms = {};

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // 1. 部屋に参加
  socket.on('join-room', ({ roomId, name, mode, avatar }, callback) => {
    if (!roomId) return;
    
    // Socket.IOの部屋機能に参加
    socket.join(roomId);
    socket.roomId = roomId; // ソケットにルームIDを記憶させる

    if (!rooms[roomId]) {
      rooms[roomId] = { users: {}, chats: [], overlays: [], nicoMode: false };
    }
    
    const room = rooms[roomId];
    room.users[socket.id] = { id: socket.id, name, mode, avatar, isMuted: false };
    
    // 既存ユーザーリストを送信 (WebRTC接続用 & 人数表示用)
    io.to(roomId).emit('all-users', Object.values(room.users));
    
    // チャット履歴送信
    socket.emit('chat-history', room.chats.slice(-50));
    
    // オーバーレイ状態送信
    socket.emit('overlay-sync', room.overlays);
    
    // ニコニコモード状態送信
    socket.emit('nico-mode-update', { isNico: room.nicoMode });
    
    if (callback) callback({ success: true });
    console.log(`User ${name} joined room ${roomId}`);
  });

  // 2. チャット送信
  socket.on('send-chat', ({ roomId, message, name }) => {
    if (!roomId) return;
    if (!rooms[roomId]) rooms[roomId] = { users: {}, chats: [], overlays: [], nicoMode: false };
    
    const isHost = rooms[roomId].users[socket.id]?.mode === 'create';
    const chatMsg = { id: Date.now(), name, message, isHost, timestamp: new Date() };
    
    rooms[roomId].chats.push(chatMsg);
    if (rooms[roomId].chats.length > 200) rooms[roomId].chats.shift();
    
    // 同じ部屋の全員に送信
    io.to(roomId).emit('new-chat', chatMsg);
  });

  // 3. テキストオーバーレイ同期
  socket.on('sync-overlays', ({ roomId, overlays }) => {
    if (!roomId || !rooms[roomId]) return;
    rooms[roomId].overlays = overlays;
    // 自分以外の同じ部屋の全員に送信
    socket.to(roomId).emit('overlay-sync', overlays);
  });

  // 4. ニコニコモード同期
  socket.on('nico-mode', ({ roomId, isNico }) => {
    if (!roomId || !rooms[roomId]) return;
    rooms[roomId].nicoMode = isNico;
    io.to(roomId).emit('nico-mode-update', { isNico });
  });

  // 5. WebRTC シグナリング中継
  socket.on('signal', ({ to, signal }) => {
    // 特定の相手(to)にだけ送る
    io.to(to).emit('signal', { from: socket.id, signal });
  });

  // 6. ステータス更新
  socket.on('update-status', ({ isMuted, isDeafened }) => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId] && rooms[roomId].users[socket.id]) {
      rooms[roomId].users[socket.id].isMuted = isMuted;
      rooms[roomId].users[socket.id].isDeafened = isDeafened;
      io.to(roomId).emit('room-users', Object.values(rooms[roomId].users));
    }
  });

  // 7. 切断処理 (★ 修正点: 人数更新 & 主催者退出通知)
  socket.on('disconnect', () => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      const user = rooms[roomId].users[socket.id];
      if (user) {
        delete rooms[roomId].users[socket.id];
        
        // ★ 主催者が退出した場合の特別処理 ★
        if (user.mode === 'create') {
          io.to(roomId).emit('host-left', { message: '主催者が退出しました。ルームを閉じます。' });
        }
        
        // ★ 退出後のユーザーリストを全員に送信（人数更新のため）★
        io.to(roomId).emit('all-users', Object.values(rooms[roomId].users));
        io.to(roomId).emit('user-left', { id: socket.id });
      }
      
      // 部屋が空になったら削除
      if (Object.keys(rooms[roomId].users).length === 0) {
        delete rooms[roomId];
      }
    }
    console.log('User disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
